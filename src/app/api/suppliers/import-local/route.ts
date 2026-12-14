import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { Prisma, type StockMovementType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { parseDateOnly, serializeDateOnly } from '@/lib/date-only'
import { calculateStockOnHand, isValidStockQuantity } from '@/lib/finance'

type ImportMovement = {
  type: StockMovementType
  quantity: number
  movementDate: Date
  reason: string
  reference: string | null
}

type ImportProduct = {
  sourceId: string
  name: string
  unit: string
  stockOnHand: number
  movements: ImportMovement[]
}

type SupplierDetails = {
  name: string
  contactPerson: string
  phone: string
  address: string
  notes: string
}

const payloadFingerprint = (supplier: SupplierDetails, products: ImportProduct[]) => {
  const normalizedProducts = products
    .map((product) => ({
      sourceId: product.sourceId,
      name: product.name,
      unit: product.unit,
      stockOnHand: product.stockOnHand,
      movements: product.movements
        .map((movement) => ({
          type: movement.type,
          quantity: movement.quantity,
          movementDate: serializeDateOnly(movement.movementDate),
          reason: movement.reason,
          reference: movement.reference,
        }))
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    }))
    .sort((a, b) => a.sourceId.localeCompare(b.sourceId))

  return createHash('sha256')
    .update(JSON.stringify({ supplier, products: normalizedProducts }))
    .digest('hex')
}

const matchesImportedSupplier = async (
  transactionClient: Prisma.TransactionClient,
  supplierId: string,
  details: SupplierDetails,
  products: ImportProduct[],
) => {
  const supplier = await transactionClient.contact.findUnique({
    where: { id: supplierId },
    include: { products: { include: { stockMovements: true } } },
  })
  if (
    !supplier
    || supplier.kind !== 'SUPPLIER'
    || supplier.name !== details.name
    || (supplier.contactPerson ?? '') !== details.contactPerson
    || (supplier.phone ?? '') !== details.phone
    || (supplier.address ?? '') !== details.address
    || (supplier.notes ?? '') !== details.notes
    || supplier.products.length !== products.length
  ) {
    return false
  }

  const savedProducts = new Map(supplier.products.map((product) => [product.name, product]))
  return products.every((product) => {
    const savedProduct = savedProducts.get(product.name)
    if (!savedProduct || savedProduct.unit !== product.unit) return false

    const savedMovements = savedProduct.stockMovements
      .map((movement) => ({
        type: movement.type,
        quantity: movement.quantity.toNumber(),
        movementDate: serializeDateOnly(movement.movementDate),
        reason: movement.reason,
        reference: movement.reference,
      }))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    const importedMovements = product.movements
      .map((movement) => ({
        type: movement.type,
        quantity: movement.quantity,
        movementDate: serializeDateOnly(movement.movementDate),
        reason: movement.reason,
        reference: movement.reference,
      }))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))

    return (
      Math.round(calculateStockOnHand(savedMovements) * 1000)
        === Math.round(product.stockOnHand * 1000)
      && JSON.stringify(savedMovements) === JSON.stringify(importedMovements)
    )
  })
}

const serializeSupplier = async (
  transactionClient: Prisma.TransactionClient,
  supplierId: string,
) => {
  const supplier = await transactionClient.contact.findUnique({
    where: { id: supplierId },
    include: { products: { include: { stockMovements: true } } },
  })
  if (!supplier) return null

  return {
    id: supplier.id,
    name: supplier.name,
    kind: supplier.kind,
    contactPerson: supplier.contactPerson,
    phone: supplier.phone,
    address: supplier.address,
    notes: supplier.notes,
    products: supplier.products.map((product) => ({
      id: product.id,
      name: product.name,
      supplierId: product.supplierId,
      unit: product.unit,
      stockOnHand: calculateStockOnHand(
        product.stockMovements.map((movement) => ({
          type: movement.type,
          quantity: movement.quantity.toNumber(),
        })),
      ),
    })),
  }
}

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 })
  }
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Supplier import data is required.' }, { status: 400 })
  }

  const data = body as Record<string, unknown>
  const sourceId = typeof data.sourceId === 'string' ? data.sourceId.trim() : ''
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  const contactPerson = typeof data.contactPerson === 'string' ? data.contactPerson.trim() : ''
  const phone = typeof data.phone === 'string' ? data.phone.trim() : ''
  const address = typeof data.address === 'string' ? data.address.trim() : ''
  const notes = typeof data.notes === 'string' ? data.notes.trim() : ''

  if (!sourceId.startsWith('local-') || !name || !Array.isArray(data.products) || data.products.length > 1000) {
    return NextResponse.json({ error: 'A local supplier, supplier name, and a valid product list are required.' }, { status: 400 })
  }
  if ([name, contactPerson, phone, address, notes].some((value) => value.length > 2000)) {
    return NextResponse.json({ error: 'Supplier details must be 2000 characters or fewer.' }, { status: 400 })
  }

  const products: ImportProduct[] = []
  const productSourceIds = new Set<string>()
  const productNames = new Set<string>()
  let movementCount = 0

  for (const productValue of data.products) {
    if (!productValue || typeof productValue !== 'object') {
      return NextResponse.json({ error: 'Each product must have valid product data.' }, { status: 400 })
    }
    const productData = productValue as Record<string, unknown>
    const productSourceId = typeof productData.sourceId === 'string' ? productData.sourceId.trim() : ''
    const productName = typeof productData.name === 'string' ? productData.name.trim() : ''
    const unit = typeof productData.unit === 'string' ? productData.unit.trim() : ''
    const stockOnHand = typeof productData.stockOnHand === 'number' ? productData.stockOnHand : Number.NaN
    const movementsData = Array.isArray(productData.movements) ? productData.movements : null

    if (
      !productSourceId.startsWith('local-')
      || !productName
      || !unit
      || unit.length > 32
      || !Number.isFinite(stockOnHand)
      || stockOnHand < 0
      || !movementsData
      || productSourceIds.has(productSourceId)
      || productNames.has(productName.toLocaleLowerCase())
    ) {
      return NextResponse.json({ error: 'Products require unique local ids and names, a unit, a valid balance, and a movement list.' }, { status: 400 })
    }
    if (productName.length > 200) {
      return NextResponse.json({ error: 'Product names must be 200 characters or fewer.' }, { status: 400 })
    }

    productSourceIds.add(productSourceId)
    productNames.add(productName.toLocaleLowerCase())
    const movements: ImportMovement[] = []
    for (const movementValue of movementsData) {
      if (!movementValue || typeof movementValue !== 'object') {
        return NextResponse.json({ error: 'Each stock movement must have valid movement data.' }, { status: 400 })
      }
      const movementData = movementValue as Record<string, unknown>
      const type: StockMovementType | null = movementData.type === 'IN' || movementData.type === 'OUT'
        ? movementData.type
        : null
      const quantity = typeof movementData.quantity === 'number' ? movementData.quantity : Number.NaN
      const movementDate = parseDateOnly(movementData.movementDate)
      const reason = typeof movementData.reason === 'string' ? movementData.reason.trim() : ''
      const reference = typeof movementData.reference === 'string' ? movementData.reference.trim() : ''
      if (
        !type
        || !isValidStockQuantity(quantity)
        || !movementDate
        || !reason
        || reason.length > 200
        || reference.length > 100
      ) {
        return NextResponse.json({ error: 'Stock movements require a valid type, positive quantity, date, and reason.' }, { status: 400 })
      }
      movements.push({ type, quantity, movementDate, reason, reference: reference || null })
    }

    const movementBalance = calculateStockOnHand(movements)
    if (Math.round(movementBalance * 1000) !== Math.round(stockOnHand * 1000)) {
      return NextResponse.json({ error: `The saved stock balance for "${productName}" does not match its movement history.` }, { status: 409 })
    }
    movementCount += movements.length
    if (movementCount > 5000) {
      return NextResponse.json({ error: 'A single import cannot contain more than 5000 stock movements.' }, { status: 400 })
    }

    products.push({ sourceId: productSourceId, name: productName, unit, stockOnHand, movements })
  }

  const supplierDetails = { name, contactPerson, phone, address, notes }
  const fingerprint = payloadFingerprint(supplierDetails, products)
  const changedLocalDataError = 'This local supplier was already imported, but its local details have changed since that import. No local data was overwritten. Reload the page to use the database version, or copy your local changes before reconciling them.'

  try {
    const imported = await prisma.$transaction(async (transactionClient) => {
      const existingImport = await transactionClient.localSupplierImport.findUnique({
        where: { sourceId },
      })
      if (existingImport) {
        if (existingImport.payloadHash && existingImport.payloadHash !== fingerprint) {
          return { error: changedLocalDataError, status: 409 as const }
        }
        if (!existingImport.payloadHash) {
          const matches = await matchesImportedSupplier(
            transactionClient,
            existingImport.supplierId,
            supplierDetails,
            products,
          )
          if (!matches) return { error: changedLocalDataError, status: 409 as const }
          await transactionClient.localSupplierImport.update({
            where: { sourceId },
            data: { payloadHash: fingerprint },
          })
        }
        const supplier = await serializeSupplier(transactionClient, existingImport.supplierId)
        return supplier
          ? { supplier, alreadyImported: true }
          : { error: 'The previously imported supplier no longer exists.', status: 409 as const }
      }

      const existingSupplier = await transactionClient.contact.findUnique({
        where: { name_kind: { name, kind: 'SUPPLIER' } },
        select: { id: true },
      })
      if (existingSupplier) {
        return {
          error: 'A supplier with this name already exists in the database. Rename the local supplier or reconcile it with the existing supplier first.',
          status: 409 as const,
        }
      }

      const supplier = await transactionClient.contact.create({
        data: {
          name,
          kind: 'SUPPLIER',
          contactPerson: contactPerson || null,
          phone: phone || null,
          address: address || null,
          notes: notes || null,
        },
      })

      await transactionClient.auditLog.create({
        data: {
          action: 'CREATE',
          entity: 'Contact',
          entityId: supplier.id,
          afterJson: supplier,
        },
      })

      for (const product of products) {
        const createdProduct = await transactionClient.product.create({
          data: { name: product.name, unit: product.unit, supplierId: supplier.id },
        })
        await transactionClient.auditLog.create({
          data: {
            action: 'CREATE',
            entity: 'Product',
            entityId: createdProduct.id,
            afterJson: createdProduct,
          },
        })

        for (const movement of product.movements) {
          const createdMovement = await transactionClient.stockMovement.create({
            data: {
              productId: createdProduct.id,
              type: movement.type,
              quantity: new Prisma.Decimal(movement.quantity.toFixed(3)),
              movementDate: movement.movementDate,
              reason: movement.reason,
              reference: movement.reference,
            },
          })
          await transactionClient.auditLog.create({
            data: {
              action: 'CREATE',
              entity: 'StockMovement',
              entityId: createdMovement.id,
              afterJson: {
                id: createdMovement.id,
                productId: createdMovement.productId,
                type: createdMovement.type,
                quantity: createdMovement.quantity.toNumber(),
                movementDate: serializeDateOnly(createdMovement.movementDate),
                reason: createdMovement.reason,
                reference: createdMovement.reference,
              },
            },
          })
        }
      }

      await transactionClient.localSupplierImport.create({
        data: { sourceId, supplierId: supplier.id, payloadHash: fingerprint },
      })

      const serializedSupplier = await serializeSupplier(transactionClient, supplier.id)
      if (!serializedSupplier) {
        throw new Error('Supplier was not available after the local data import.')
      }
      return { supplier: serializedSupplier, alreadyImported: false }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })

    if ('error' in imported) {
      return NextResponse.json({ error: imported.error }, { status: imported.status })
    }
    return NextResponse.json(imported, { status: imported.alreadyImported ? 200 : 201 })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const previousImport = await prisma.$transaction(async (transactionClient) => {
        const mapping = await transactionClient.localSupplierImport.findUnique({
          where: { sourceId },
        })
        if (!mapping) return null
        if (mapping.payloadHash && mapping.payloadHash !== fingerprint) {
          return { error: changedLocalDataError }
        }
        if (!mapping.payloadHash) {
          const matches = await matchesImportedSupplier(
            transactionClient,
            mapping.supplierId,
            supplierDetails,
            products,
          )
          if (!matches) return { error: changedLocalDataError }
          await transactionClient.localSupplierImport.update({
            where: { sourceId },
            data: { payloadHash: fingerprint },
          })
        }
        return serializeSupplier(transactionClient, mapping.supplierId)
      })
      if (previousImport && 'error' in previousImport) {
        return NextResponse.json({ error: previousImport.error }, { status: 409 })
      }
      if (previousImport) {
        return NextResponse.json({ supplier: previousImport, alreadyImported: true })
      }
      return NextResponse.json({ error: 'A supplier or product with these details already exists in the database.' }, { status: 409 })
    }
    console.error('Unable to import local supplier data into the database.', error)
    return NextResponse.json({ error: 'Unable to import local supplier data.' }, { status: 500 })
  }
}
