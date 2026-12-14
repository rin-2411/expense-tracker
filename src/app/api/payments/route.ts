import { NextResponse } from 'next/server'
import { Prisma, type PaymentType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { parseDateOnly, serializeDateOnly } from '@/lib/date-only'
import { isPaymentWithinBalance } from '@/lib/finance'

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
  const paymentDate = parseDateOnly(data.paymentDate)
  const account = typeof data.account === 'string' ? data.account.trim() : ''
  const accountId = typeof data.accountId === 'string' ? data.accountId : ''
  if (!invoiceId || !type || !Number.isFinite(amount) || amount <= 0 || !paymentDate || !account) {
    return NextResponse.json({ error: 'Invoice, payment type, positive amount, date, and account are required.' }, { status: 400 })
  }

  try {
    const result = await prisma.$transaction(async (transactionClient) => {
      const invoice = await transactionClient.invoice.findUnique({ where: { id: invoiceId }, include: { payments: true } })
      if (!invoice) return { error: 'Invoice not found.', status: 404 as const }

      const expectedType = invoice.type === 'CUSTOMER_INVOICE' ? 'CUSTOMER_PAYMENT' : 'SUPPLIER_PAYMENT'
      if (type !== expectedType) return { error: 'Payment type does not match the invoice type.', status: 400 as const }

      const accountRecord = await transactionClient.account.findFirst({
        where: accountId ? { id: accountId, archived: false } : { name: account, archived: false },
      })
      if (!accountRecord) return { error: 'Select an active cash or bank account before recording a payment.', status: 400 as const }

      const paymentAmount = new Prisma.Decimal(amount.toFixed(2))
      if (!paymentAmount.greaterThan(0)) return { error: 'Payment amount must be at least 0.01.', status: 400 as const }
      const paid = invoice.payments.reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal(0))
      if (!isPaymentWithinBalance(invoice.totalAmount.toNumber(), paid.toNumber(), paymentAmount.toNumber())) {
        return { error: 'Payment exceeds the remaining balance.', status: 400 as const }
      }

      const payment = await transactionClient.payment.create({
        data: {
          invoiceId,
          type,
          amount: paymentAmount,
          paymentDate,
          account: accountRecord.name,
          reference: typeof data.reference === 'string' ? data.reference.trim() || null : null,
          notes: typeof data.notes === 'string' ? data.notes.trim() || null : null,
        },
      })
      const transactionType = type === 'CUSTOMER_PAYMENT' ? 'INCOME' : 'EXPENSE'
      const categoryName = type === 'CUSTOMER_PAYMENT' ? 'Customer Payments' : 'Supplier Payments'
      const category = await transactionClient.category.upsert({
        where: { name: categoryName },
        create: { name: categoryName },
        update: {},
      })
      const cashTransaction = await transactionClient.transaction.create({
        data: {
          description: `${type === 'CUSTOMER_PAYMENT' ? 'Payment received for' : 'Payment made for'} ${invoice.documentNumber}`,
          type: transactionType,
          amount: paymentAmount,
          date: paymentDate,
          account: accountRecord.name,
          reference: payment.reference,
          categoryId: category.id,
          contactId: invoice.contactId,
          accountId: accountRecord.id,
        },
        include: { category: true, contact: true },
      })
      const newPaid = paid.plus(paymentAmount)
      await transactionClient.invoice.update({
        where: { id: invoiceId },
        data: { status: newPaid.equals(invoice.totalAmount) ? 'PAID' : 'PARTIALLY_PAID' },
      })
      await transactionClient.auditLog.create({
        data: {
          action: 'CREATE',
          entity: 'Payment',
          entityId: payment.id,
          afterJson: {
            id: payment.id,
            invoiceId: payment.invoiceId,
            type: payment.type,
            amount: payment.amount.toNumber(),
            paymentDate: serializeDateOnly(payment.paymentDate),
            account: payment.account,
            reference: payment.reference,
            notes: payment.notes,
          },
        },
      })
      await transactionClient.auditLog.create({
        data: {
          action: 'CREATE',
          entity: 'Transaction',
          entityId: cashTransaction.id,
          afterJson: {
            id: cashTransaction.id,
            description: cashTransaction.description,
            type: cashTransaction.type,
            amount: cashTransaction.amount.toNumber(),
            date: serializeDateOnly(cashTransaction.date),
            account: cashTransaction.account,
            accountId: cashTransaction.accountId,
            category: cashTransaction.category.name,
            customerOrSupplier: cashTransaction.contact?.name ?? '',
          },
        },
      })

      return { payment, cashTransaction }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })

    if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status })

    return NextResponse.json({
      ...result.payment,
      amount: result.payment.amount.toNumber(),
      paymentDate: serializeDateOnly(result.payment.paymentDate),
      transaction: {
        ...result.cashTransaction,
        amount: result.cashTransaction.amount.toNumber(),
        date: serializeDateOnly(result.cashTransaction.date),
        category: result.cashTransaction.category.name,
        customerOrSupplier: result.cashTransaction.contact?.name ?? '',
      },
    }, { status: 201 })
  } catch (error) {
    console.error('Unable to create payment in the database.', error)
    return NextResponse.json({ error: 'Unable to create payment.' }, { status: 500 })
  }
}
