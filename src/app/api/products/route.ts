import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

export async function GET(request: Request) {
  const supplierId = new URL(request.url).searchParams.get('supplierId')
  try {
    const products = await prisma.product.findMany({
      where: supplierId ? { supplierId } : undefined,
      include: { supplier: true },
      orderBy: { name: 'asc' },
    })
    const balances = products.length
      ? await prisma.stockMovement.groupBy({
        by: ['productId', 'type'],
        where: { productId: { in: products.map((product) => product.id) } },
        _sum: { quantity: true },
      })
      : []
    const stockByProduct = new Map<string, number>()
    for (const balance of balances) {
      const quantity = balance._sum.quantity?.toNumber() ?? 0
      stockByProduct.set(
        balance.productId,
        (stockByProduct.get(balance.productId) ?? 0) + (balance.type === 'IN' ? 1 : -1) * Math.round(quantity * 1000),
      )
    }
    return NextResponse.json(products.map((product) => ({
      ...product,
      stockOnHand: (stockByProduct.get(product.id) ?? 0) / 1000,
    })))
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
  const unit = typeof data.unit === 'string' ? data.unit.trim() : ''
  const supplierId = typeof data.supplierId === 'string' ? data.supplierId : ''
  if (!name || !unit || !supplierId || unit.length > 32) {
    return NextResponse.json({ error: 'Product name, unit (up to 32 characters), and supplier are required.' }, { status: 400 })
  }

  try {
    const product = await prisma.product.create({ data: { name, unit, supplierId }, include: { supplier: true } })
    await prisma.auditLog.create({
      data: { action: 'CREATE', entity: 'Product', entityId: product.id, afterJson: product },
    })
    return NextResponse.json({ ...product, stockOnHand: 0 }, { status: 201 })
  } catch (error) {
    console.error('Unable to create product in the database.', error)
    return NextResponse.json({ error: 'Unable to create product. The supplier may not exist or the product may already exist.' }, { status: 409 })
  }
}

export async function PATCH(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 })
  }
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Product data is required.' }, { status: 400 })

  const data = body as Record<string, unknown>
  const id = typeof data.id === 'string' ? data.id.trim() : ''
  const supplierId = typeof data.supplierId === 'string' ? data.supplierId : ''
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  const unit = typeof data.unit === 'string' ? data.unit.trim() : ''
  if (!id || !supplierId || !name || !unit || unit.length > 32) {
    return NextResponse.json({ error: 'Product, supplier, name, and unit (up to 32 characters) are required.' }, { status: 400 })
  }

  try {
    const result = await prisma.$transaction(async (transactionClient) => {
      const lockedProducts = await transactionClient.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Product"
        WHERE "id" = ${id} AND "supplierId" = ${supplierId}
        FOR UPDATE
      `
      if (!lockedProducts.length) return { error: 'Product not found.', status: 404 as const }

      const existing = await transactionClient.product.findUnique({ where: { id }, include: { supplier: true } })
      if (!existing) return { error: 'Product not found.', status: 404 as const }

      if (existing.unit !== unit) {
        const movementCount = await transactionClient.stockMovement.count({ where: { productId: id } })
        if (movementCount > 0) {
          return {
            error: 'The stock unit cannot be changed after stock movements are recorded.',
            status: 409 as const,
          }
        }
      }

      const product = await transactionClient.product.update({
        where: { id },
        data: { name, unit },
        include: { supplier: true },
      })
      const balances = await transactionClient.stockMovement.groupBy({
        by: ['type'],
        where: { productId: id },
        _sum: { quantity: true },
      })
      const stockOnHand = balances.reduce((balance, movement) => {
        const quantity = Math.round((movement._sum.quantity?.toNumber() ?? 0) * 1000)
        return balance + (movement.type === 'IN' ? quantity : -quantity)
      }, 0) / 1000

      await transactionClient.auditLog.create({
        data: {
          action: 'UPDATE',
          entity: 'Product',
          entityId: product.id,
          beforeJson: existing,
          afterJson: product,
        },
      })
      return { product: { ...product, stockOnHand } }
    })

    if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json(result.product)
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: 'A product with this name already exists for the supplier.' }, { status: 409 })
    }
    console.error('Unable to update product in the database.', error)
    return NextResponse.json({ error: 'Unable to update product.' }, { status: 500 })
  }
}
