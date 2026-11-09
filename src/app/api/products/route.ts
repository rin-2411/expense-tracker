import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

export async function GET(request: Request) {
  const supplierId = new URL(request.url).searchParams.get('supplierId')
  try {
    const products = await prisma.product.findMany({
      where: supplierId ? { supplierId } : undefined,
      include: { supplier: true },
      orderBy: { name: 'asc' },
    })
    return NextResponse.json(products)
  } catch (error) {
    console.error('Unable to load products from the database.', error)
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
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Product data is required.' }, { status: 400 })
  const data = body as Record<string, unknown>
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  const supplierId = typeof data.supplierId === 'string' ? data.supplierId : ''
  if (!name || !supplierId) return NextResponse.json({ error: 'Product name and supplier are required.' }, { status: 400 })

  try {
    const product = await prisma.product.create({ data: { name, supplierId }, include: { supplier: true } })
    await prisma.auditLog.create({
      data: { action: 'CREATE', entity: 'Product', entityId: product.id, afterJson: product },
    })
    return NextResponse.json(product, { status: 201 })
  } catch (error) {
    console.error('Unable to create product in the database.', error)
    return NextResponse.json({ error: 'Unable to create product. The supplier may not exist or the product may already exist.' }, { status: 409 })
  }
}
