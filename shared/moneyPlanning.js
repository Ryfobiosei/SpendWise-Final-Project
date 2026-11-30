// Planning uses integer cents and user inputs. Plans do not move actual money.
import { isValidExpenseDate, localDate } from './expenseCapture.js'

function cents(value, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback
  const text = String(value).trim()
  if (!/^\d+(?:\.\d{1,2})?$/.test(text))
    throw new Error('Use non-negative amounts with up to two decimal places.')
  const [whole, decimal = ''] = text.split('.')
  const result = Number(whole) * 100 + Number(decimal.padEnd(2, '0'))
  if (!Number.isSafeInteger(result) || result >= 1_000_000_000_000)
    throw new Error('Use amounts below 10,000,000,000.')
  return result
}
const money = (value) => value / 100
const dateSort = (a, b) =>
  (a.dueDate || a.due_date || '9999-12-31').localeCompare(b.dueDate || b.due_date || '9999-12-31')

/** available includes newly recorded income; incomeAmount is only a fallback. */
export function buildPaydayPlan({
  available,
  incomeAmount = 0,
  bills = [],
  debts = [],
  goals = [],
  buffer = 0,
  existingAllocations = 0,
  priorities = [],
  nextIncomeDate,
} = {}) {
  const cash = cents(available === undefined ? incomeAmount : available)
  const reserve = Array.isArray(existingAllocations)
    ? existingAllocations.reduce((sum, item) => sum + cents(item.amount), 0)
    : cents(existingAllocations)
  const desiredBuffer = cents(buffer)
  const warnings = []
  if (nextIncomeDate && !isValidExpenseDate(nextIncomeDate))
    throw new Error('Choose a valid next-income date.')
  const afterReservations = Math.max(0, cash - reserve)
  const bufferReserved = Math.min(afterReservations, desiredBuffer)
  let remaining = Math.max(0, afterReservations - bufferReserved)
  const obligations = []
  const include = (item) =>
    !nextIncomeDate ||
    !(item.dueDate || item.due_date) ||
    (item.dueDate || item.due_date) <= nextIncomeDate
  for (const bill of [...bills].sort(dateSort).filter(include)) {
    const amount = cents(bill.amount)
    if (amount)
      obligations.push({
        id: bill.id,
        kind: bill.kind === 'spending' ? 'spending' : 'bill',
        label: bill.label || bill.description || bill.name || 'Upcoming bill',
        dueDate: bill.dueDate || bill.due_date || '',
        desired: amount,
      })
  }
  for (const debt of [...debts].sort(dateSort).filter(include)) {
    if (debt.direction === 'receivable') continue
    const outstanding = cents(debt.outstanding ?? debt.principal ?? debt.amount)
    const amount = Math.min(
      outstanding,
      cents(debt.paymentAmount ?? debt.payment_amount ?? debt.amount, outstanding),
    )
    if (amount)
      obligations.push({
        id: debt.id,
        debtId: debt.id,
        kind: 'debt',
        label: debt.label || `Repay ${debt.person || 'debt'}`,
        dueDate: debt.dueDate || debt.due_date || '',
        desired: amount,
      })
  }
  const priority = (item) => {
    const index = priorities.findIndex(
      (value) => value === item.id || value === item.kind || value === `${item.kind}s`,
    )
    return index < 0 ? priorities.length : index
  }
  obligations.sort((a, b) => priority(a) - priority(b) || dateSort(a, b))
  const allocations = []
  for (const item of obligations) {
    const amount = Math.min(remaining, item.desired)
    remaining -= amount
    allocations.push({
      ...item,
      amount: money(amount),
      requested: money(item.desired),
      shortfall: money(item.desired - amount),
      reason: item.dueDate
        ? `Due ${item.dueDate}; funded before optional savings.`
        : 'An existing commitment, funded before optional savings.',
    })
  }
  const required = obligations.reduce((sum, item) => sum + item.desired, 0)
  const shortfall = Math.max(0, reserve + desiredBuffer + required - cash)
  if (shortfall)
    warnings.push(
      'Available cash cannot cover every commitment and the chosen buffer. Review priorities or amounts.',
    )
  // Share optional savings fairly, respecting each remaining goal target. A
  // named savings contribution can cap a goal below its full target.
  const activeGoals = goals
    .map((goal) => {
      const remainingTarget = cents(
        goal.remaining ??
          Math.max(0, Number(goal.target_amount || 0) - Number(goal.saved_amount || 0)).toFixed(2),
      )
      const desired = Math.min(
        remainingTarget,
        cents(goal.contribution ?? goal.amount, remainingTarget),
      )
      return { goal, desired, assigned: 0 }
    })
    .filter((item) => item.desired > 0)
  let eligible = activeGoals
  while (remaining > 0 && eligible.length) {
    const share = Math.max(1, Math.floor(remaining / eligible.length))
    for (const item of eligible) {
      const amount = Math.min(remaining, share, item.desired - item.assigned)
      item.assigned += amount
      remaining -= amount
    }
    eligible = eligible.filter((item) => item.assigned < item.desired)
  }
  for (const { goal, desired, assigned } of activeGoals) {
    allocations.push({
      id: goal.id,
      goalId: goal.id,
      kind: 'savings',
      label: goal.name || goal.label || 'Savings goal',
      amount: money(assigned),
      requested: money(desired),
      shortfall: 0,
      reason: 'Shares the cash left after commitments, prior reservations, and your buffer.',
    })
  }
  const totalAllocated = allocations.reduce((sum, item) => sum + Math.round(item.amount * 100), 0)
  return {
    allocations: allocations.map(({ desired: _desired, ...item }) => item),
    available: money(cash),
    totalAllocated: money(totalAllocated),
    remaining: money(remaining),
    shortfall: money(shortfall),
    bufferReserved: money(bufferReserved),
    existingReserved: money(reserve),
    warnings,
    assumptions: [
      'Available cash already includes any recorded income.',
      'Allocations are plans; actual payments and savings contributions are recorded separately.',
    ],
  }
}

function addDays(date, amount) {
  const value = new Date(`${date}T12:00:00Z`)
  value.setUTCDate(value.getUTCDate() + amount)
  return value.toISOString().slice(0, 10)
}
function addMonths(date, amount) {
  const [year, month, day] = date.split('-').map(Number)
  const target = new Date(Date.UTC(year, month - 1 + amount, 1, 12))
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0, 12),
  ).getUTCDate()
  target.setUTCDate(Math.min(day, last))
  return target.toISOString().slice(0, 10)
}

/**
 * startDate is the first intended contribution date. A chosen contribution is
 * capped by an entered monthly surplus when estimates are supplied. Without
 * those estimates the result is explicitly a contribution-based scenario.
 */
export function estimatePurchasePlan({
  cost,
  saved = 0,
  contribution,
  frequency = 'weekly',
  startDate = localDate(),
  income,
  expenses,
  monthlyIncome,
  monthlyExpenses,
  buffer = 0,
  reserved = 0,
  otherGoalAllocations = 0,
  paydayDates = [],
  paydayIntervalDays,
  maxScheduleEntries = 120,
} = {}) {
  if (!isValidExpenseDate(startDate)) throw new Error('Choose a valid first-contribution date.')
  if (!['daily', 'weekly', 'monthly', 'payday'].includes(frequency))
    throw new Error('Choose daily, weekly, monthly, or payday contributions.')
  const target = cents(cost)
  const alreadySaved = cents(saved)
  const remaining = Math.max(0, target - alreadySaved)
  const hasEstimates =
    monthlyIncome !== undefined ||
    income !== undefined ||
    monthlyExpenses !== undefined ||
    expenses !== undefined
  const inflow = cents(monthlyIncome ?? income)
  const outflow = cents(monthlyExpenses ?? expenses)
  const obligations = cents(reserved) + cents(otherGoalAllocations)
  const monthlySurplusCents = Math.max(0, inflow - outflow - cents(buffer) - obligations)
  let perPeriodCapacity
  if (frequency === 'monthly') perPeriodCapacity = monthlySurplusCents
  if (frequency === 'weekly') perPeriodCapacity = Math.floor((monthlySurplusCents * 12) / 52)
  if (frequency === 'daily') perPeriodCapacity = Math.floor((monthlySurplusCents * 12) / 365)
  if (
    frequency === 'payday' &&
    Number.isInteger(Number(paydayIntervalDays)) &&
    Number(paydayIntervalDays) > 0
  )
    perPeriodCapacity = Math.floor((monthlySurplusCents * 12 * Number(paydayIntervalDays)) / 365)
  // Irregular payday dates can support an assumed contribution scenario, but
  // monthly figures alone do not establish a safe amount per irregular payday.
  const requested =
    contribution === undefined || contribution === ''
      ? hasEstimates
        ? perPeriodCapacity || 0
        : 0
      : cents(contribution)
  const actual =
    hasEstimates && perPeriodCapacity !== undefined
      ? Math.min(requested, perPeriodCapacity)
      : requested
  const warnings = []
  if (!hasEstimates)
    warnings.push(
      'This scenario assumes you can make the chosen contributions. Enter income and expense estimates to check affordability.',
    )
  if (hasEstimates && frequency !== 'monthly')
    warnings.push(
      'Contribution capacity spreads the entered monthly surplus over the selected frequency; income timing may change what is available on a particular day.',
    )
  if (hasEstimates && actual < requested)
    warnings.push(
      'The chosen contribution exceeds the entered surplus and has been reduced for this estimate.',
    )
  const base = {
    cost: money(target),
    saved: money(alreadySaved),
    remaining: money(remaining),
    frequency,
    requestedContribution: money(requested),
    contribution: money(actual),
    affordableContribution:
      hasEstimates && perPeriodCapacity !== undefined ? money(perPeriodCapacity) : null,
    affordabilityKnown: hasEstimates && perPeriodCapacity !== undefined,
    monthlySurplus: hasEstimates ? money(monthlySurplusCents) : null,
    startDate,
    schedule: [],
    warnings,
    estimatedCompletionDate: null,
    contributionsRequired: 0,
  }
  if (target <= 0)
    return { ...base, status: 'target_required', explanation: 'Enter the purchase cost.' }
  if (remaining === 0)
    return {
      ...base,
      status: 'ready',
      estimatedCompletionDate: startDate,
      explanation: 'The recorded savings already meet this target.',
    }
  if (hasEstimates && monthlySurplusCents === 0)
    return {
      ...base,
      contribution: 0,
      status: 'insufficient_surplus',
      explanation:
        'The entered income does not leave money after expenses, your buffer, and other allocations.',
    }
  if (actual <= 0)
    return {
      ...base,
      status: 'contribution_required',
      explanation: 'Enter a positive contribution to estimate a completion date.',
    }
  const contributionsRequired = Math.ceil(remaining / actual)
  const dates = [
    ...new Set(paydayDates.filter(isValidExpenseDate).filter((date) => date >= startDate)),
  ].sort()
  const interval = Number(paydayIntervalDays)
  const scheduleKnown =
    frequency !== 'payday' ||
    (Number.isInteger(interval) && interval > 0) ||
    dates.length >= contributionsRequired
  if (!scheduleKnown)
    return {
      ...base,
      contributionsRequired,
      status: 'schedule_required',
      explanation:
        'Enter enough future payday dates or a payday interval to estimate the completion date.',
    }
  const nthDate = (index) =>
    frequency === 'monthly'
      ? addMonths(startDate, index)
      : frequency === 'weekly'
        ? addDays(startDate, index * 7)
        : frequency === 'daily'
          ? addDays(startDate, index)
          : Number.isInteger(interval) && interval > 0
            ? addDays(startDate, index * interval)
            : dates[index]
  // Bound large schedules while still calculating the completion date directly.
  if (contributionsRequired > 36_500)
    return {
      ...base,
      contributionsRequired,
      status: 'timeline_too_long',
      explanation:
        'This contribution produces a timeline longer than 100 years. Compare a larger contribution or a lower target.',
    }
  const schedule = []
  let pending = remaining
  const limit = Math.min(
    contributionsRequired,
    Math.max(1, Math.min(365, Number(maxScheduleEntries) || 120)),
  )
  for (let index = 0; index < limit; index += 1) {
    const amount = Math.min(actual, pending)
    pending -= amount
    schedule.push({
      date: nthDate(index),
      amount: money(amount),
      savedAfter: money(alreadySaved + remaining - pending),
    })
  }
  return {
    ...base,
    schedule,
    contributionsRequired,
    estimatedCompletionDate: nthDate(contributionsRequired - 1),
    status: 'planned',
    scheduleTruncated: contributionsRequired > limit,
    explanation:
      'Estimated from the selected contribution schedule; actual income and expenses can change this date.',
  }
}
