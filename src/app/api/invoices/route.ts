import { NextResponse } from 'next/server'
import { Prisma, type DocumentStatus, type DocumentType } from '@prisma/client'
import { prisma } from '@/lib/prisma'

const invoiceInclude = {
  contact: true,
  lines: { include: { product: true } },
  payments: true,
} as const

const serializeInvoice = (invoice: Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>) => {
  const paid = invoice.payments.reduce((sum, payment) => sum + payment.amount.toNumber(), 0)
  const total = invoice.totalAmount.toNumber()
  const remaining = Math.max(total - paid, 0)
  const overdue = invoice.dueDate && invoice.dueDate < new Date() && remaining > 0
  const status: DocumentStatus = invoice.status === 'DRAFT'
    ? 'DRAFT'
    : remaining === 0
      ? 'PAID'
      : paid > 0
        ? 'PARTIALLY_PAID'
        : overdue
          ? 'OVERDUE'
          : 'UNPAID'

  return {
    ...invoice,
    subtotal: invoice.subtotal.toNumber(),
    totalAmount: total,
    paidAmount: paid,
    remainingAmount: remaining,
    status,
    issueDate: invoice.issueDate.toISOString().slice(0, 10),
    dueDate: invoice.dueDate?.toISOString().slice(0, 10) ?? null,
    lines: invoice.lines.map((line) => ({
      ...line,
      quantity: line.quantity.toNumber(),
      unitPrice: line.unitPrice.toNumber(),
      lineTotal: line.lineTotal.toNumber(),
    })),
    payments: invoice.payments.map((payment) => ({
      ...payment,
      amount: payment.amount.toNumber(),
      paymentDate: payment.paymentDate.toISOString().slice(0, 10),
    })),
  }
}

export async function GET(request: Request) {
  const type = new URL(request.url).searchParams.get('type')
  if (type && type !== 'CUSTOMER_INVOICE' && type !== 'SUPPLIER_BILL') {
    return NextResponse.json({ error: 'Invalid invoice type.' }, { status: 400 })
  }
  try {
    const invoices = await prisma.invoice.findMany({
      where: type ? { type: type as DocumentType } : undefined,
      include: invoiceInclude,
      orderBy: { issueDate: 'desc' },
    })
    return NextResponse.json(invoices.map(serializeInvoice))
  } catch (error) {
    console.error('Unable to load invoices from the database.', error)
    return NextResponse.json({ error: 'Database is not configured or unavailable.' }, { status: 503 })
  }
}

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 })
  }
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invoice data is required.' }, { status: 400 })
  const data = body as Record<string, unknown>
  const documentNumber = typeof data.documentNumber === 'string' ? data.documentNumber.trim() : ''
  const type = data.type === 'CUSTOMER_INVOICE' || data.type === 'SUPPLIER_BILL' ? data.type : null
  const contactId = typeof data.contactId === 'string' ? data.contactId : ''
  const issueDate = typeof data.issueDate === 'string' ? new Date(`${data.issueDate}T00:00:00`) : new Date('invalid')
  const dueDate = typeof data.dueDate === 'string' && data.dueDate ? new Date(`${data.dueDate}T00:00:00`) : null
  const lines = Array.isArray(data.lines) ? data.lines : []
  const parsedLines = lines.map((line) => {
    const item = line as Record<string, unknown>
    const quantity = Number(item.quantity)
    const unitPrice = Number(item.unitPrice)
    return {
      productId: typeof item.productId === 'string' ? item.productId : null,
      description: typeof item.description === 'string' ? item.description.trim() : '',
      quantity,
      unitPrice,
      lineTotal: quantity * unitPrice,
    }
  })
  const subtotal = parsedLines.reduce((sum, line) => sum + line.lineTotal, 0)
  const totalAmount = Number(data.totalAmount ?? subtotal)
  if (!documentNumber || !type || !contactId || !Number.isFinite(issueDate.getTime()) || (dueDate && (!Number.isFinite(dueDate.getTime()) || dueDate < issueDate)) || !parsedLines.length || parsedLines.some((line) => !line.description || line.quantity <= 0 || line.unitPrice < 0) || !Number.isFinite(totalAmount) || totalAmount <= 0) {
    return NextResponse.json({ error: 'Document number, type, contact, date, valid line items, and positive total are required.' }, { status: 400 })
  }

  try {
    const invoice = await prisma.invoice.create({
      data: {
        documentNumber,
        type,
        contactId,
        issueDate,
        dueDate,
        subtotal: new Prisma.Decimal(subtotal.toFixed(2)),
        totalAmount: new Prisma.Decimal(totalAmount.toFixed(2)),
        status: 'UNPAID',
        lines: {
          create: parsedLines.map((line) => ({
            productId: line.productId,
            description: line.description,
            quantity: new Prisma.Decimal(line.quantity),
            unitPrice: new Prisma.Decimal(line.unitPrice.toFixed(2)),
            lineTotal: new Prisma.Decimal(line.lineTotal.toFixed(2)),
          })),
        },
      },
      include: invoiceInclude,
    })
    await prisma.auditLog.create({
      data: { action: 'CREATE', entity: 'Invoice', entityId: invoice.id, afterJson: serializeInvoice(invoice) },
    })
    return NextResponse.json(serializeInvoice(invoice), { status: 201 })
  } catch (error) {
    console.error('Unable to create invoice in the database.', error)
    return NextResponse.json({ error: 'Unable to create invoice. Check the contact, products, and document number.' }, { status: 409 })
  }
}
