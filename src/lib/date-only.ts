const dateOnlyPattern = /^\d{4}-\d{2}-\d{2}$/

export const parseDateOnly = (value: unknown): Date | null => {
  if (typeof value !== 'string' || !dateOnlyPattern.test(value)) return null

  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? null
    : date
}

export const serializeDateOnly = (value: Date | null | undefined): string | null => (
  value ? value.toISOString().slice(0, 10) : null
)

export const addDaysToDateOnly = (value: string, days: number): string | null => {
  const date = parseDateOnly(value)
  if (!date || !Number.isInteger(days)) return null

  date.setUTCDate(date.getUTCDate() + days)
  return serializeDateOnly(date)
}

export const todayInMalaysia = (): string => {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const part = (type: 'year' | 'month' | 'day') => parts.find((item) => item.type === type)?.value ?? ''

  return `${part('year')}-${part('month')}-${part('day')}`
}
