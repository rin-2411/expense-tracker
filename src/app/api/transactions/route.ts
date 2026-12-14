import { NextResponse } from 'next/server'
import { Prisma, type TransactionType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { parseDateOnly, serializeDateOnly } from '@/lib/date-only'

const transactionInclude = { category: true, contact: true } as const
type TransactionWithRelations = Prisma.TransactionGetPayload<{ include: typeof transactionInclude }>

type TransactionPayload = {
  id?: string
  description?: unknown
  type?: unknown
  amount?: unknown
  date?: unknown
  account?: unknown
  accountId?: unknown
  reference?: unknown
  category?: unknown
  customerOrSupplier?: unknown
}

const serializeTransaction = (transaction: TransactionWithRelations) => ({
  ...transaction,
  amount: transaction.amount.toNumber(),
  date: serializeDateOnly(transaction.date),
  category: transaction.category.name,
  customerOrSupplier: transaction.contact?.name ?? '',
})

const parsePayload = (payload: TransactionPayload) => {
  const description = typeof payload.description === 'string' ? payload.description.trim() : ''
  const type: TransactionType | null = payload.type === 'Income'
    ? 'INCOME'
    : payload.type === 'Expense'
      ? 'EXPENSE'
      : null
  const amount = typeof payload.amount === 'number' ? payload.amount : Number(payload.amount)
  const date = parseDateOnly(payload.date)
  const account = typeof payload.account === 'string' ? payload.account.trim() : ''
  const accountId = typeof payload.accountId === 'string' ? payload.accountId : ''
  const category = typeof payload.category === 'string' ? payload.category.trim() : ''

  if (!description || !type || !Number.isFinite(amount) || amount <= 0 || !date || !account || !category) {
    return { error: 'Description, type, positive amount, date, account, and category are required.' as const }
  }

  return {
    value: {
      description,
      type,
      amount: new Prisma.Decimal(amount.toFixed(2)),
      date,
      account,
      accountId,
      category,
      reference: typeof payload.reference === 'string' ? payload.reference.trim() || null : null,
      customerOrSupplier: typeof payload.customerOrSupplier === 'string' ? payload.customerOrSupplier.trim() : '',
    },
  }
}

const getCategory = (name: string) => prisma.category.upsert({
  where: { name },
  create: { name },
  update: {},
})

const getAccount = (id: string, name: string) => prisma.account.findFirst({
  where: id ? { id, archived: false } : { name, archived: false },
})

const getContact = async (name: string, type: string) => {
  if (!name) return null
  return prisma.contact.findFirst({
    where: { name, kind: type === 'INCOME' ? 'CUSTOMER' : 'SUPPLIER' },
  }).then((contact) => contact ?? prisma.contact.create({
    data: { name, kind: type === 'INCOME' ? 'CUSTOMER' : 'SUPPLIER' },
  }))
}

export async function GET() {
  try {
    const transactions = await prisma.transaction.findMany({
      include: transactionInclude,
      orderBy: { date: 'desc' },
    })
    return NextResponse.json(transactions.map(serializeTransaction))
  } catch (error) {
    console.error('Unable to load transactions from the database.', error)
    return NextResponse.json({ error: 'Database is not configured or unavailable.' }, { status: 503 })
  }
}

export async function POST(request: Request) {
  let payload: TransactionPayload
  try {
    payload = await request.json() as TransactionPayload
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 })
  }

  const parsed = parsePayload(payload)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

  try {
    const account = await getAccount(parsed.value.accountId, parsed.value.account)
    if (!account) return NextResponse.json({ error: 'Select an active cash or bank account before saving a transaction.' }, { status: 400 })
    const category = await getCategory(parsed.value.category)
    const contact = await getContact(parsed.value.customerOrSupplier, parsed.value.type)
    const transaction = await prisma.transaction.create({
      data: {
        description: parsed.value.description,
        type: parsed.value.type,
        amount: parsed.value.amount,
        date: parsed.value.date,
        account: parsed.value.account,
        accountId: account.id,
        reference: parsed.value.reference,
        categoryId: category.id,
        contactId: contact?.id,
      },
      include: transactionInclude,
    })
    await prisma.auditLog.create({
      data: { action: 'CREATE', entity: 'Transaction', entityId: transaction.id, afterJson: serializeTransaction(transaction) },
    })
    return NextResponse.json(serializeTransaction(transaction), { status: 201 })
  } catch (error) {
    console.error('Unable to create transaction in the database.', error)
    return NextResponse.json({ error: 'Unable to create transaction.' }, { status: 500 })
  }
}

export async function PATCH(request: Request) {
  let payload: TransactionPayload
  try {
    payload = await request.json() as TransactionPayload
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 })
  }

  if (typeof payload.id !== 'string' || !payload.id) {
    return NextResponse.json({ error: 'Transaction id is required.' }, { status: 400 })
  }
  const parsed = parsePayload(payload)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

  try {
    const existing = await prisma.transaction.findUnique({ where: { id: payload.id }, include: transactionInclude })
    if (!existing) return NextResponse.json({ error: 'Transaction not found.' }, { status: 404 })
    const account = await getAccount(parsed.value.accountId, parsed.value.account)
    if (!account) return NextResponse.json({ error: 'Select an active cash or bank account before saving a transaction.' }, { status: 400 })
    const category = await getCategory(parsed.value.category)
    const contact = await getContact(parsed.value.customerOrSupplier, parsed.value.type)
    const transaction = await prisma.transaction.update({
      where: { id: payload.id },
      data: {
        description: parsed.value.description,
        type: parsed.value.type,
        amount: parsed.value.amount,
        date: parsed.value.date,
        account: parsed.value.account,
        accountId: account.id,
        reference: parsed.value.reference,
        categoryId: category.id,
        contactId: contact?.id,
      },
      include: transactionInclude,
    })
    await prisma.auditLog.create({
      data: { action: 'UPDATE', entity: 'Transaction', entityId: transaction.id, beforeJson: serializeTransaction(existing), afterJson: serializeTransaction(transaction) },
    })
    return NextResponse.json(serializeTransaction(transaction))
  } catch (error) {
    console.error('Unable to update transaction in the database.', error)
    return NextResponse.json({ error: 'Unable to update transaction.' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'Transaction id is required.' }, { status: 400 })

  try {
    const existing = await prisma.transaction.findUnique({ where: { id }, include: transactionInclude })
    if (!existing) return NextResponse.json({ error: 'Transaction not found.' }, { status: 404 })
    await prisma.transaction.delete({ where: { id } })
    await prisma.auditLog.create({
      data: { action: 'DELETE', entity: 'Transaction', entityId: id, beforeJson: serializeTransaction(existing) },
    })
    return new NextResponse(null, { status: 204 })
  } catch (error) {
    console.error('Unable to delete transaction from the database.', error)
    return NextResponse.json({ error: 'Unable to delete transaction.' }, { status: 500 })
  }
}
