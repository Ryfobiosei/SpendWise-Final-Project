import { localDate } from '../../../shared/expenseCapture'

export const today = () => localDate()
export const monthNow = () => today().slice(0, 7)

export const weekStartNow = () => {
  const date = new Date(`${today()}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
  return date.toISOString().slice(0, 10)
}

export const moveWeek = (week, amount) => {
  const date = new Date(`${week}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + amount * 7)
  return date.toISOString().slice(0, 10)
}

export const humanDate = (value) => {
  const date = new Date(`${value}T12:00:00Z`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('en', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
}

export const weekRangeLabel = (week) => {
  const date = new Date(`${week}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 6)
  return `${humanDate(week)} – ${humanDate(date.toISOString().slice(0, 10))}`
}

export const shiftMonth = (month, delta) => {
  const [year, number] = month.split('-').map(Number)
  return new Date(Date.UTC(year, number - 1 + delta, 1)).toISOString().slice(0, 7)
}

export const monthLabel = (month) =>
  new Date(`${month}-01T12:00:00Z`).toLocaleDateString('en', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

export const welcomeLabel = () => {
  const hour = new Date().getHours()
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

export const money = (value, currency = 'GHS') => {
  try {
    return new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(Number(value) || 0)
  } catch {
    return `${currency} ${(Number(value) || 0).toFixed(2)}`
  }
}

export const friendlyError = (error) => error?.message || 'Something went wrong. Please try again.'

export const categoryIcon = (name = '') => {
  const value = name.toLowerCase()
  const categories = [
    [/food|grocer|dining|restaurant|meal/, 'food'],
    [/transport|fuel|car|taxi|travel/, 'transport'],
    [/rent|home|housing/, 'overview'],
    [/shop|cloth|personal/, 'shopping'],
    [/health|medical|fitness/, 'health'],
    [/education|school|book/, 'education'],
    [/entertain|leisure|subscription/, 'entertainment'],
    [/gift|donat/, 'gift'],
    [/salary|work|business|freelance/, 'work'],
    [/saving|invest/, 'goals'],
    [/bill|utilit|data|internet/, 'reports'],
  ]
  return categories.find(([pattern]) => pattern.test(value))?.[1] || 'tag'
}
