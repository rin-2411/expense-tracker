import { NextResponse } from 'next/server'
import { Prisma, type StockMovementType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { parseDateOnly, serializeDateOnly } from '@/lib/date-only'
import { isStockOutAllowed, isValidStockQuantity } from '@/lib/finance'

const serializeMovement = (movement: {
  id: string
  productId: string
  type: StockMovementType
  quantity: Prisma.Decimal
  movementDate: Date
  reason: string
  reference: string | null
  product?: { id: string; name: string; unit: string }
}) => ({
  ...movement,
  quantity: movement.quantity.toNumber(),
  movementDate: serializeDateOnly(movement.movementDate),
})

export async function GET(request: Request) {
  const productId = new URL(request.url).searchParams.get('productId')
  try {
    const movements = await prisma.stockMovement.findMany({
      where: productId ? { productId } : undefined,
      include: { product: { select: { id: true, name: true, unit: true } } },
      orderBy: [{ movementDate: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    })
    return NextResponse.json(movements.map(serializeMovement))
  } catch (error) {
    console.error('Unable to load stock movements from the database.', error)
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
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Stock movement data is required.' }, { status: 400 })

  const data = body as Record<string, unknown>
  const productId = typeof data.productId === 'string' ? data.productId : ''
  const type: StockMovementType | null = data.type === 'IN' || data.type === 'OUT' ? data.type : null
  const quantity = typeof data.quantity === 'number' ? data.quantity : Number(data.quantity)
  const movementDate = parseDateOnly(data.movementDate)
  const reason = typeof data.reason === 'string' ? data.reason.trim() : ''
  const reference = typeof data.reference === 'string' ? data.reference.trim() : ''
  if (
    !productId
    || !type
    || !isValidStockQuantity(quantity)
    || !movementDate
    || !reason
    || reason.length > 200
    || reference.length > 100
  ) {
    return NextResponse.json({
      error: 'Product, movement type, positive quantity (up to 3 decimal places), date, and reason are required. Reason and reference must be 200 and 100 characters or fewer.',
    }, { status: 400 })
  }

  try {
    const result = await prisma.$transaction(async (transactionClient) => {
      const lockedProducts = await transactionClient.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Product" WHERE "id" = ${productId} FOR UPDATE
      `
      if (!lockedProducts.length) return { error: 'Product not found.', status: 404 as const }

      const totals = await transactionClient.stockMovement.groupBy({
        by: ['type'],
        where: { productId },
        _sum: { quantity: true },
      })
      const available = totals.reduce((balance, total) => {
        const quantityTotal = total._sum.quantity ?? new Prisma.Decimal(0)
        return balance.plus(total.type === 'IN' ? quantityTotal : quantityTotal.negated())
      }, new Prisma.Decimal(0))

      if (type === 'OUT' && !isStockOutAllowed(available.toNumber(), quantity)) {
        return { error: `Insufficient stock. Available quantity: ${available.toString()}.`, status: 409 as const }
      }

      const movement = await transactionClient.stockMovement.create({
        data: {
          productId,
          type,
          quantity: new Prisma.Decimal(quantity.toFixed(3)),
          movementDate,
          reason,
          reference: reference || null,
        },
        include: { product: { select: { id: true, name: true, unit: true } } },
      })
      const stockOnHand = available.plus(type === 'IN' ? movement.quantity : movement.quantity.negated())
      await transactionClient.auditLog.create({
        data: {
          action: 'CREATE',
          entity: 'StockMovement',
          entityId: movement.id,
          afterJson: {
            id: movement.id,
            productId: movement.productId,
            type: movement.type,
            quantity: movement.quantity.toNumber(),
            movementDate: serializeDateOnly(movement.movementDate),
            reason: movement.reason,
            reference: movement.reference,
          },
        },
      })

      return { movement: serializeMovement(movement), stockOnHand: stockOnHand.toNumber() }
    })

    if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json(result, { status: 201 })
  } catch (error) {
    console.error('Unable to create stock movement in the database.', error)
    return NextResponse.json({ error: 'Unable to record stock movement.' }, { status: 500 })
  }
}
