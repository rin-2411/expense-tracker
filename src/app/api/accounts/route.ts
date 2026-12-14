import { NextResponse } from 'next/server'
import { Prisma, type AccountType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { calculateAccountBalance } from '@/lib/finance'

const serialize = (account: Prisma.AccountGetPayload<{ include: { transactions: true } }>) => ({
  ...account,
  openingBalance: account.openingBalance.toNumber(),
  manualAdjustment: account.manualAdjustment.toNumber(),
  currentBalance: calculateAccountBalance(
    account.openingBalance.toNumber(),
    account.manualAdjustment.toNumber(),
    account.transactions.map((transaction) => ({ type: transaction.type, amount: transaction.amount.toNumber() })),
  ),
})

const parse = (body: unknown) => {
  if (!body || typeof body !== 'object') return null
  const value = body as Record<string, unknown>
  const name = typeof value.name === 'string' ? value.name.trim() : ''
  const type: AccountType | null = value.type === 'CASH' || value.type === 'BANK' ? value.type : null
  const openingBalance = Number(value.openingBalance)
  if (!name || !type || !Number.isFinite(openingBalance) || openingBalance < 0) return null
  return {
    name,
    type,
    bankName: typeof value.bankName === 'string' ? value.bankName.trim() || null : null,
    openingBalance: new Prisma.Decimal(openingBalance.toFixed(2)),
    manualAdjustment: new Prisma.Decimal(Number(value.manualAdjustment || 0).toFixed(2)),
    currency: 'MYR',
    notes: typeof value.notes === 'string' ? value.notes.trim() || null : null,
  }
}

export async function GET() {
  try {
    const accounts = await prisma.account.findMany({ where: { archived: false }, include: { transactions: true }, orderBy: { name: 'asc' } })
    return NextResponse.json(accounts.map(serialize))
  } catch (error) {
    console.error('Unable to load accounts.', error)
    return NextResponse.json({ error: 'Database is not configured or unavailable.' }, { status: 503 })
  }
}

export async function POST(request: Request) {
  let body: unknown
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 }) }
  const data = parse(body)
  if (!data) return NextResponse.json({ error: 'Account name, type, and a valid opening balance are required.' }, { status: 400 })
  try {
    const account = await prisma.account.create({ data, include: { transactions: true } })
    await prisma.auditLog.create({ data: { action: 'CREATE', entity: 'Account', entityId: account.id, afterJson: serialize(account) } })
    return NextResponse.json(serialize(account), { status: 201 })
  } catch (error) {
    console.error('Unable to create account.', error)
    return NextResponse.json({ error: 'Unable to create account.' }, { status: 500 })
  }
}

export async function PATCH(request: Request) {
  let body: unknown
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 }) }
  if (!body || typeof body !== 'object' || typeof (body as Record<string, unknown>).id !== 'string') return NextResponse.json({ error: 'Account id is required.' }, { status: 400 })
  const id = (body as Record<string, unknown>).id as string
  const data = parse(body)
  if (!data) return NextResponse.json({ error: 'Account name, type, and a valid opening balance are required.' }, { status: 400 })
  try {
    const existing = await prisma.account.findUnique({ where: { id }, include: { transactions: true } })
    if (!existing) return NextResponse.json({ error: 'Account not found.' }, { status: 404 })
    const account = await prisma.account.update({ where: { id }, data, include: { transactions: true } })
    await prisma.auditLog.create({ data: { action: 'UPDATE', entity: 'Account', entityId: id, beforeJson: serialize(existing), afterJson: serialize(account) } })
    return NextResponse.json(serialize(account))
  } catch (error) {
    console.error('Unable to update account.', error)
    return NextResponse.json({ error: 'Unable to update account.' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'Account id is required.' }, { status: 400 })
  try {
    const existing = await prisma.account.findUnique({ where: { id }, include: { transactions: true } })
    if (!existing) return NextResponse.json({ error: 'Account not found.' }, { status: 404 })
    if (existing.transactions.length) return NextResponse.json({ error: 'Account cannot be deleted while it has linked transactions.' }, { status: 409 })
    await prisma.account.delete({ where: { id } })
    await prisma.auditLog.create({ data: { action: 'DELETE', entity: 'Account', entityId: id, beforeJson: serialize(existing) } })
    return new NextResponse(null, { status: 204 })
  } catch (error) {
    console.error('Unable to delete account.', error)
    return NextResponse.json({ error: 'Unable to delete account.' }, { status: 409 })
  }
}
