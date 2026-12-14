export type AccountMovement = {
  type: 'INCOME' | 'EXPENSE'
  amount: number
}

export type StockMovementInput = {
  type: 'IN' | 'OUT'
  quantity: number
}

export type InvoiceStatus = 'DRAFT' | 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE'

export type ForecastInputs = {
  startingBalance: number
  receivables: number
  recurringIncome: number
  manualIncome: number
  payables: number
  recurringExpenses: number
  manualExpenses: number
}

const toCents = (amount: number) => Math.round(amount * 100)
const toThousandths = (quantity: number) => Math.round(quantity * 1000)

export const isValidStockQuantity = (quantity: number) => (
  Number.isFinite(quantity)
  && quantity >= 0.001
  && quantity <= 999999999.999
  && Math.abs(quantity * 1000 - toThousandths(quantity)) <= 1e-7
)

export const calculateStockOnHand = (movements: StockMovementInput[]) => (
  movements.reduce((balance, movement) => (
    balance + (movement.type === 'IN' ? toThousandths(movement.quantity) : -toThousandths(movement.quantity))
  ), 0) / 1000
)

export const isStockOutAllowed = (available: number, quantity: number) => (
  Number.isFinite(available)
  && isValidStockQuantity(quantity)
  && toThousandths(available) >= toThousandths(quantity)
)

export const calculateAccountBalance = (
  openingBalance: number,
  manualAdjustment: number,
  transactions: AccountMovement[],
): number => (
  (
    toCents(openingBalance)
    + toCents(manualAdjustment)
    + transactions.reduce((balance, transaction) => (
      balance + (transaction.type === 'INCOME' ? toCents(transaction.amount) : -toCents(transaction.amount))
    ), 0)
  ) / 100
)

export const calculateInvoiceAmounts = (totalAmount: number, payments: number[]) => {
  const paidCents = payments.reduce((sum, amount) => sum + toCents(amount), 0)
  const totalCents = toCents(totalAmount)

  return {
    paidAmount: paidCents / 100,
    remainingAmount: Math.max(totalCents - paidCents, 0) / 100,
  }
}

export const calculateInvoiceStatus = ({
  storedStatus,
  totalAmount,
  paidAmount,
  dueDate,
  today,
}: {
  storedStatus: InvoiceStatus
  totalAmount: number
  paidAmount: number
  dueDate: string | null
  today: string
}): InvoiceStatus => {
  if (storedStatus === 'DRAFT') return 'DRAFT'
  if (toCents(paidAmount) >= toCents(totalAmount)) return 'PAID'
  if (toCents(paidAmount) > 0) return 'PARTIALLY_PAID'
  return dueDate && dueDate < today ? 'OVERDUE' : 'UNPAID'
}

export const isPaymentWithinBalance = (totalAmount: number, paidAmount: number, paymentAmount: number) => {
  const paymentCents = toCents(paymentAmount)
  return paymentCents > 0 && toCents(paidAmount) + paymentCents <= toCents(totalAmount)
}

export const calculateForecastBalance = ({
  startingBalance,
  receivables,
  recurringIncome,
  manualIncome,
  payables,
  recurringExpenses,
  manualExpenses,
}: ForecastInputs) => (
  (
    toCents(startingBalance)
    + toCents(receivables)
    + toCents(recurringIncome)
    + toCents(manualIncome)
    - toCents(payables)
    - toCents(recurringExpenses)
    - toCents(manualExpenses)
  ) / 100
)
