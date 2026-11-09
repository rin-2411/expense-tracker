import { NextResponse } from 'next/server'
import { Prisma, type PaymentType } from '@prisma/client'
import { prisma } from '@/lib/prisma'

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 })
  }
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Payment data is required.' }, { status: 400 })
  const data = body as Record<string, unknown>
  const invoiceId = typeof data.invoiceId === 'string' ? data.invoiceId : ''
  const type: PaymentType | null = data.type === 'CUSTOMER_PAYMENT'
    ? 'CUSTOMER_PAYMENT'
    : data.type === 'SUPPLIER_PAYMENT'
      ? 'SUPPLIER_PAYMENT'
      : null
  const amount = Number(data.amount)
  const paymentDate = typeof data.paymentDate === 'string' ? new Date(`${data.paymentDate}T00:00:00`) : new Date('invalid')
  const account = typeof data.account === 'string' ? data.account.trim() : ''
  if (!invoiceId || !type || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(paymentDate.getTime()) || !account) {
    return NextResponse.json({ error: 'Invoice, payment type, positive amount, date, and account are required.' }, { status: 400 })
  }

  try {
    const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId }, include: { payments: true } })
    if (!invoice) return NextResponse.json({ error: 'Invoice not found.' }, { status: 404 })
    const expectedType = invoice.type === 'CUSTOMER_INVOICE' ? 'CUSTOMER_PAYMENT' : 'SUPPLIER_PAYMENT'
    if (type !== expectedType) return NextResponse.json({ error: 'Payment type does not match the invoice type.' }, { status: 400 })
    const paid = invoice.payments.reduce((sum, payment) => sum + payment.amount.toNumber(), 0)
    if (paid + amount > invoice.totalAmount.toNumber()) return NextResponse.json({ error: 'Payment exceeds the remaining balance.' }, { status: 400 })

    const payment = await prisma.payment.create({
      data: {
        invoiceId,
        type,
        amount: new Prisma.Decimal(amount.toFixed(2)),
        paymentDate,
        account,
        reference: typeof data.reference === 'string' ? data.reference.trim() || null : null,
        notes: typeof data.notes === 'string' ? data.notes.trim() || null : null,
      },
    })
    const newPaid = paid + amount
    await prisma.invoice.update({
      where: { id: invoiceId },
      data: { status: newPaid === invoice.totalAmount.toNumber() ? 'PAID' : 'PARTIALLY_PAID' },
    })
    await prisma.auditLog.create({
      data: { action: 'CREATE', entity: 'Payment', entityId: payment.id, afterJson: payment },
    })
    return NextResponse.json({ ...payment, amount: payment.amount.toNumber(), paymentDate: payment.paymentDate.toISOString().slice(0, 10) }, { status: 201 })
  } catch (error) {
    console.error('Unable to create payment in the database.', error)
    return NextResponse.json({ error: 'Unable to create payment.' }, { status: 500 })
  }
}
