import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calculateAccountBalance,
  calculateForecastBalance,
  calculateInvoiceAmounts,
  calculateInvoiceStatus,
  calculateStockOnHand,
  isStockOutAllowed,
  isValidStockQuantity,
  isPaymentWithinBalance,
} from './finance.ts'
import { addDaysToDateOnly, parseDateOnly, serializeDateOnly } from './date-only.ts'

test('account balance adds income and subtracts expenses in cents', () => {
  assert.equal(calculateAccountBalance(1000, -25.55, [
    { type: 'INCOME', amount: 100.1 },
    { type: 'EXPENSE', amount: 10.02 },
  ]), 1064.53)
})

test('invoice amount summary totals partial payments and caps remaining at zero', () => {
  assert.deepEqual(calculateInvoiceAmounts(100, [25.1, 14.9]), {
    paidAmount: 40,
    remainingAmount: 60,
  })
  assert.deepEqual(calculateInvoiceAmounts(100, [110]), {
    paidAmount: 110,
    remainingAmount: 0,
  })
})

test('invoice status reflects draft, unpaid, partial, paid, and overdue states', () => {
  const status = (storedStatus, paidAmount, dueDate = null) => calculateInvoiceStatus({
    storedStatus,
    totalAmount: 100,
    paidAmount,
    dueDate,
    today: '2026-12-06',
  })

  assert.equal(status('DRAFT', 0, '2026-12-01'), 'DRAFT')
  assert.equal(status('UNPAID', 0), 'UNPAID')
  assert.equal(status('UNPAID', 0, '2026-12-05'), 'OVERDUE')
  assert.equal(status('UNPAID', 25), 'PARTIALLY_PAID')
  assert.equal(status('UNPAID', 100), 'PAID')
})

test('payment limit accepts the exact balance but rejects excess or sub-cent values', () => {
  assert.equal(isPaymentWithinBalance(100, 75.5, 24.5), true)
  assert.equal(isPaymentWithinBalance(100, 75.5, 24.51), false)
  assert.equal(isPaymentWithinBalance(100, 0, 0.001), false)
})

test('stock balance uses thousandths and prevents issuing more than is available', () => {
  const available = calculateStockOnHand([
    { type: 'IN', quantity: 10.125 },
    { type: 'OUT', quantity: 2.025 },
  ])
  assert.equal(available, 8.1)
  assert.equal(isStockOutAllowed(available, 8.1), true)
  assert.equal(isStockOutAllowed(available, 8.101), false)
  assert.equal(isStockOutAllowed(available, 0), false)
  assert.equal(isValidStockQuantity(0.001), true)
  assert.equal(isValidStockQuantity(0.0009), false)
  assert.equal(isValidStockQuantity(1.0001), false)
})

test('forecast calculation rounds each input to cents', () => {
  assert.equal(calculateForecastBalance({
    startingBalance: 500,
    receivables: 100,
    recurringIncome: 20.25,
    manualIncome: 10,
    payables: 30,
    recurringExpenses: 25,
    manualExpenses: 5,
  }), 570.25)
})

test('date-only values remain the same calendar day and reject invalid dates', () => {
  const date = parseDateOnly('2026-12-01')
  assert.ok(date)
  assert.equal(serializeDateOnly(date), '2026-12-01')
  assert.equal(parseDateOnly('2026-02-30'), null)
  assert.equal(parseDateOnly('2026-12-1'), null)
  assert.equal(addDaysToDateOnly('2026-12-01', 7), '2026-12-08')
  assert.equal(addDaysToDateOnly('2026-12-01', 0.5), null)
})
