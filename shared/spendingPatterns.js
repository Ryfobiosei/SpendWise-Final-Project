// Explainable local checks for recorded spending. These checks do not establish
// fraud, intent, or whether a purchase was necessary. Feedback ranks suggestions.
import { amountToCents, isValidExpenseDate, localDate } from './expenseCapture.js'

const normalize = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
const sum = (rows) => rows.reduce((total, row) => total + row.cents, 0)
const money = (value) => Math.round(value) / 100
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length
    ? sorted.length % 2
      ? sorted[middle]
      : (sorted[middle - 1] + sorted[middle]) / 2
    : 0
}
function days(date, delta) {
  const value = new Date(`${date}T12:00:00Z`)
  value.setUTCDate(value.getUTCDate() + delta)
  return value.toISOString().slice(0, 10)
}
function dayDistance(a, b) {
  return Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86_400_000)
}
function group(rows, key) {
  const groups = new Map()
  for (const row of rows) {
    const value = key(row)
    if (!groups.has(value)) groups.set(value, [])
    groups.get(value).push(row)
  }
  return groups
}
function history(transactions, referenceDate) {
  return transactions
    .flatMap((row) => {
      const date = row.transaction_date || row.transactionDate
      const cents = amountToCents(row.amount)
      return row.type === 'expense' &&
        row.id &&
        isValidExpenseDate(date) &&
        date <= referenceDate &&
        date >= days(referenceDate, -180) &&
        cents !== null
        ? [
            {
              ...row,
              date,
              cents,
              categoryId: row.category_id || row.categoryId || '',
              description: row.description || '',
            },
          ]
        : []
    })
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)))
}
function dismissed(id, feedback) {
  return feedback.some(
    (item) =>
      (item.pattern_id || item.patternId || item.id) === id &&
      (item.dismissed === true || ['expected', 'dismissed'].includes(item.response || item.rating)),
  )
}
function categoryName(id, categories, rows) {
  return (
    categories.find((category) => category.id === id)?.name ||
    rows.find((row) => row.categoryId === id)?.category?.name ||
    'this category'
  )
}
function evidence(rows) {
  return rows.slice(-100).map((row) => row.id)
}

export function analyzeSpendingPatterns({
  transactions = [],
  categories = [],
  budgets = [],
  goals = [],
  feedback = [],
  referenceDate = localDate(),
} = {}) {
  if (!isValidExpenseDate(referenceDate))
    throw new Error('Choose a valid date for spending insights.')
  const rows = history(transactions, referenceDate)
  const recentStart = days(referenceDate, -6)
  const recent = rows.filter((row) => row.date >= recentStart)
  const prior = rows.filter((row) => row.date < recentStart)
  const patterns = []
  const add = (pattern) => {
    if (!dismissed(pattern.id, feedback)) patterns.push(pattern)
  }

  for (const matches of group(
    recent,
    (row) => `${row.date}|${row.categoryId}|${row.cents}|${normalize(row.description)}`,
  ).values()) {
    if (matches.length < 2) continue
    add({
      id: `duplicate:${matches[0].id}`,
      kind: 'possible-duplicate',
      title: 'Check a possible duplicate',
      description: `${matches.length} entries have the same date, amount, category, and description. Check whether they represent separate purchases.`,
      transactionIds: evidence(matches),
      amount: money(sum(matches)),
      method: 'rule',
      severity: 'review',
    })
  }

  for (const [categoryId, current] of group(recent, (row) => row.categoryId)) {
    const previous = prior.filter((row) => row.categoryId === categoryId)
    const category = categoryName(categoryId, categories, rows)
    if (previous.length >= 8 && new Set(previous.map((row) => row.date)).size >= 4) {
      const typical = median(previous.map((row) => row.cents))
      const deviation = median(previous.map((row) => Math.abs(row.cents - typical)))
      for (const row of current) {
        if (row.cents <= typical * 3 || row.cents <= typical + 3 * 1.4826 * deviation) continue
        add({
          id: `unusual:${row.id}`,
          kind: 'unusual-expense',
          title: `A larger ${category} expense`,
          description: `This recorded expense is ${money(row.cents).toFixed(2)}, compared with a prior median of ${money(typical).toFixed(2)} across ${previous.length} earlier entries. It may be expected.`,
          transactionIds: [row.id, ...evidence(previous)],
          amount: money(row.cents),
          method: 'robust-history',
          severity: 'review',
        })
      }
    }
    const baselineStart = days(recentStart, -28)
    const baseline = previous.filter((row) => row.date >= baselineStart)
    if (rows[0]?.date <= baselineStart && new Set(baseline.map((row) => row.date)).size >= 4) {
      const weeklyAverage = sum(baseline) / 4
      const currentTotal = sum(current)
      if (weeklyAverage > 0 && currentTotal > weeklyAverage * 1.75) {
        add({
          id: `category-rise:${categoryId}:${recentStart}`,
          kind: 'category-increase',
          title: `${category} spending has increased`,
          description: `Recorded spending over the last 7 days is ${money(currentTotal).toFixed(2)}, compared with a weekly average of ${money(weeklyAverage).toFixed(2)} over the preceding 28 days. Missing entries can affect this comparison.`,
          transactionIds: evidence([...baseline, ...current]),
          amount: money(currentTotal),
          method: 'recent-average',
          severity: 'review',
        })
      }
    }
  }

  for (const matching of group(
    rows.filter((row) => normalize(row.description)),
    (row) => `${row.categoryId}|${normalize(row.description)}`,
  ).values()) {
    const last = matching.at(-1)
    if (matching.length < 3 || last.date < days(referenceDate, -13)) continue
    const tail = matching.slice(-4)
    const gaps = tail.slice(1).map((row, index) => dayDistance(tail[index].date, row.date))
    const repeated =
      gaps.every((gap) => gap >= 5 && gap <= 9) || gaps.every((gap) => gap >= 25 && gap <= 35)
    if (!repeated) continue
    const previous = median(tail.slice(0, -1).map((row) => row.cents))
    if (last.cents <= previous * 1.15) continue
    add({
      id: `recurring-rise:${last.id}`,
      kind: 'recurring-increase',
      title: 'A repeated payment has increased',
      description: `“${last.description.slice(0, 80)}” was last recorded at ${money(last.cents).toFixed(2)}, versus a median of ${money(previous).toFixed(2)} for the preceding similar payments. Confirm whether the amount or service changed.`,
      transactionIds: evidence(tail),
      amount: money(last.cents - previous),
      method: 'rule',
      severity: 'review',
    })
  }

  const last30 = rows.filter((row) => row.date >= days(referenceDate, -29))
  const typicalExpense = median(rows.map((row) => row.cents))
  for (const matching of group(
    last30.filter((row) => normalize(row.description)),
    (row) => `${row.categoryId}|${normalize(row.description)}`,
  ).values()) {
    if (
      matching.length < 4 ||
      new Set(matching.map((row) => row.date)).size < 3 ||
      median(matching.map((row) => row.cents)) > typicalExpense * 0.75
    )
      continue
    add({
      id: `small-repeat:${matching[0].id}`,
      kind: 'small-repeat',
      title: 'Small purchases are adding up',
      description: `${matching.length} recorded “${matching[0].description.slice(0, 80)}” purchases total ${money(sum(matching)).toFixed(2)} over the last 30 days. Decide whether that spending fits your priorities.`,
      transactionIds: evidence(matching),
      amount: money(sum(matching)),
      method: 'rule',
      severity: 'information',
    })
  }
  const capped = patterns.slice(0, 20)
  return {
    patterns: capped,
    coaching: rankCoachingActions({
      transactions,
      categories,
      budgets,
      goals,
      feedback,
      referenceDate,
      patterns: capped,
    }),
    source: 'local-checks',
    asOf: referenceDate,
    historyCount: rows.length,
  }
}

/** A beta(2,2) prior smooths usefulness feedback. Ranking is not a claim that
 * following an action changes a financial outcome. New users start with rules. */
export function rankCoachingActions({
  transactions = [],
  categories = [],
  budgets = [],
  goals = [],
  feedback = [],
  referenceDate = localDate(),
  patterns,
} = {}) {
  if (!isValidExpenseDate(referenceDate)) throw new Error('Choose a valid date for coaching.')
  const rows = history(transactions, referenceDate)
  const candidates = []
  const add = (item) => {
    if (!candidates.some((candidate) => candidate.kind === item.kind)) candidates.push(item)
  }
  for (const pattern of patterns || []) {
    if (pattern.kind === 'possible-duplicate')
      add({
        id: 'coach:review-duplicates',
        kind: 'review-duplicates',
        title: 'Review matching entries',
        description:
          'Check the highlighted entries against your receipts or payment history before changing them.',
        reason: 'Matching records can affect budgets and forecasts.',
        transactionIds: pattern.transactionIds,
        relevance: 1,
      })
    if (pattern.kind === 'recurring-increase')
      add({
        id: 'coach:review-recurring',
        kind: 'review-recurring',
        title: 'Check a repeated payment',
        description:
          'Review the latest charge and decide whether to update its reminder or spending plan.',
        reason: 'A repeated payment is higher than earlier similar entries.',
        transactionIds: pattern.transactionIds,
        relevance: 0.95,
      })
    if (['category-increase', 'unusual-expense'].includes(pattern.kind))
      add({
        id: 'coach:review-category',
        kind: 'review-category',
        title: 'Review one spending category',
        description:
          'Check whether the highlighted spending was expected, then adjust the remaining budget if needed.',
        reason: 'Your recent recorded spending differs from earlier entries.',
        transactionIds: pattern.transactionIds,
        relevance: 0.9,
      })
    if (pattern.kind === 'small-repeat')
      add({
        id: 'coach:review-small-purchases',
        kind: 'review-small-purchases',
        title: 'Choose a plan for repeated purchases',
        description:
          'Review this repeated purchase and choose a weekly amount that fits your own priorities.',
        reason: 'Several individually small entries make up a larger total.',
        transactionIds: pattern.transactionIds,
        relevance: 0.85,
      })
  }
  const month = referenceDate.slice(0, 7)
  for (const budget of budgets.filter(
    (item) => !item.budget_month || item.budget_month.slice(0, 7) === month,
  )) {
    const categoryId = budget.category_id || budget.categoryId
    const spent = sum(
      rows.filter((row) => row.date.slice(0, 7) === month && row.categoryId === categoryId),
    )
    const limit = amountToCents(budget.amount)
    if (limit && spent >= limit * 0.8)
      add({
        id: 'coach:review-budget',
        kind: 'review-budget',
        title: 'Plan the rest of this month',
        description: `Review the ${categoryName(categoryId, categories, rows)} budget and upcoming commitments before your next purchase.`,
        reason: 'Recorded spending has reached at least 80% of this category budget.',
        transactionIds: evidence(
          rows.filter((row) => row.date.slice(0, 7) === month && row.categoryId === categoryId),
        ),
        relevance: 0.95,
      })
  }
  const activeGoal = goals.find(
    (goal) =>
      Number(goal.target_amount ?? goal.targetAmount ?? 0) >
      Number(goal.saved_amount ?? goal.savedAmount ?? 0),
  )
  if (activeGoal)
    add({
      id: 'coach:review-goal',
      kind: 'review-goal',
      title: `Review your ${String(activeGoal.name || 'savings').slice(0, 60)} plan`,
      description:
        'Use the purchase planner to compare contributions after bills, debts, and your chosen buffer.',
      reason: 'You have a savings goal with a remaining target.',
      transactionIds: [],
      relevance: 0.8,
    })
  if (rows.length < 5)
    add({
      id: 'coach:capture-spending',
      kind: 'capture-spending',
      title: 'Complete a short spending review',
      description:
        'Add any purchases you remember or import a receipt, then check their dates and categories.',
      reason: 'More complete records make your spending outlook more useful.',
      transactionIds: [],
      relevance: 0.9,
    })
  if (!candidates.length)
    add({
      id: 'coach:weekly-review',
      kind: 'weekly-review',
      title: 'Take a short weekly review',
      description: 'Check recent expenses and upcoming bills against your current plan.',
      reason: 'A regular review helps keep recorded plans current.',
      transactionIds: evidence(rows.slice(-5)),
      relevance: 0.7,
    })
  return candidates
    .map(({ relevance, ...item }) => {
      const ratings = feedback.filter(
        (rating) => (rating.action_kind || rating.actionKind || rating.kind) === item.kind,
      )
      let helpful = 0
      let notUseful = 0
      for (const rating of ratings) {
        if (rating.helpful === true || (rating.response || rating.rating) === 'helpful')
          helpful += 1
        if (
          rating.helpful === false ||
          ['not_useful', 'not-useful', 'not_helpful'].includes(rating.response || rating.rating)
        )
          notUseful += 1
      }
      const learned = helpful + notUseful > 0
      const posterior = (helpful + 2) / (helpful + notUseful + 4)
      return {
        ...item,
        score: Math.round(relevance * (0.5 + posterior) * 1000) / 1000,
        method: learned ? 'feedback-ranked' : 'rules',
        feedbackCount: helpful + notUseful,
        ...(learned
          ? {
              reason: `${item.reason} Its position also reflects your usefulness ratings for this type of suggestion.`,
            }
          : {}),
      }
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, 3)
}
