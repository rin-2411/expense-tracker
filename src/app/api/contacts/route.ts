import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

const contactKinds = ['CUSTOMER', 'SUPPLIER'] as const
type ContactKind = typeof contactKinds[number]

const parseContact = (value: unknown) => {
  if (!value || typeof value !== 'object') return null
  const body = value as Record<string, unknown>
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const kind = typeof body.kind === 'string' && contactKinds.includes(body.kind as ContactKind)
    ? body.kind as ContactKind
    : null
  if (!name || !kind) return null

  return {
    name,
    kind,
    contactPerson: typeof body.contactPerson === 'string' ? body.contactPerson.trim() || null : null,
    phone: typeof body.phone === 'string' ? body.phone.trim() || null : null,
    address: typeof body.address === 'string' ? body.address.trim() || null : null,
    notes: typeof body.notes === 'string' ? body.notes.trim() || null : null,
  }
}

export async function GET(request: Request) {
  const kind = new URL(request.url).searchParams.get('kind')
  if (kind && !contactKinds.includes(kind as ContactKind)) {
    return NextResponse.json({ error: 'Contact kind must be CUSTOMER or SUPPLIER.' }, { status: 400 })
  }

  try {
    const contacts = await prisma.contact.findMany({
      where: kind ? { kind } : undefined,
      include: { products: true },
      orderBy: { name: 'asc' },
    })
    return NextResponse.json(contacts)
  } catch (error) {
    console.error('Unable to load contacts from the database.', error)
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

  const data = parseContact(body)
  if (!data) return NextResponse.json({ error: 'A business name and valid contact type are required.' }, { status: 400 })

  try {
    const contact = await prisma.contact.create({ data, include: { products: true } })
    await prisma.auditLog.create({
      data: { action: 'CREATE', entity: 'Contact', entityId: contact.id, afterJson: contact },
    })
    return NextResponse.json(contact, { status: 201 })
  } catch (error) {
    console.error('Unable to create contact in the database.', error)
    return NextResponse.json({ error: 'Unable to create contact.' }, { status: 500 })
  }
}

export async function PATCH(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 })
  }
  if (!body || typeof body !== 'object' || typeof (body as Record<string, unknown>).id !== 'string') {
    return NextResponse.json({ error: 'Contact id is required.' }, { status: 400 })
  }
  const id = (body as Record<string, unknown>).id as string
  const data = parseContact(body)
  if (!data) return NextResponse.json({ error: 'A business name and valid contact type are required.' }, { status: 400 })

  try {
    const existing = await prisma.contact.findUnique({ where: { id } })
    if (!existing) return NextResponse.json({ error: 'Contact not found.' }, { status: 404 })
    const contact = await prisma.contact.update({ where: { id }, data, include: { products: true } })
    await prisma.auditLog.create({
      data: { action: 'UPDATE', entity: 'Contact', entityId: id, beforeJson: existing, afterJson: contact },
    })
    return NextResponse.json(contact)
  } catch (error) {
    console.error('Unable to update contact in the database.', error)
    return NextResponse.json({ error: 'Unable to update contact.' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'Contact id is required.' }, { status: 400 })

  try {
    const existing = await prisma.contact.findUnique({ where: { id } })
    if (!existing) return NextResponse.json({ error: 'Contact not found.' }, { status: 404 })
    await prisma.contact.delete({ where: { id } })
    await prisma.auditLog.create({
      data: { action: 'DELETE', entity: 'Contact', entityId: id, beforeJson: existing },
    })
    return new NextResponse(null, { status: 204 })
  } catch (error) {
    console.error('Unable to delete contact. It may still be referenced by transactions, invoices, or products.', error)
    return NextResponse.json({ error: 'Contact cannot be deleted while it is referenced by business records.' }, { status: 409 })
  }
}
