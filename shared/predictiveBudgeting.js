// Shared by the web and Expo clients. Estimates stay in the signed-in account.
const DAY_MS = 86_400_000
const HISTORY_DAYS = 180
const PAGE_SIZE = 1000
const MAX_TRANSACTIONS = 10_000

export function localDate(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function dateNumber(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) throw new Error('Choose a valid outlook date.')
  const result = Date.parse(`${value}T00:00:00Z`)
  if (!Number.isFinite(result) || new Date(result).toISOString().slice(0, 10) !== value) {
    throw new Error('Choose a valid outlook date.')
  }
  return result
}

function monthDates(month) {
  if (!/^(19|[2-9]\d)\d{2}-(0[1-9]|1[0-2])$/.test(month ?? ''))
    throw new Error('Choose a valid outlook month.')
  const start = dateNumber(`${month}-01`)
  const next = new Date(start)
  next.setUTCMonth(next.getUTCMonth() + 1)
  return { start, end: next.getTime() - DAY_MS }
}

function cents(value) {
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0)
    throw new Error('Some spending records could not be read. Reload to try again.')
  return Math.round(number * 100)
}

export function buildLocalBudgetForecast({
  budgets,
  transactions,
  month,
  asOf = localDate(),
  reason = null,
}) {
  const today = dateNumber(asOf)
  const { start, end } = monthDates(month)
  const status = today < start ? 'future' : today > end ? 'historical' : 'ready'
  const daysRemaining = status === 'ready' ? Math.round((end - today) / DAY_MS) + 1 : 0
  const historyStart = today - HISTORY_DAYS * DAY_MS
  const currentRows = transactions.filter((row) => {
    const day = dateNumber(row.transaction_date)
    return (!row.type || row.type === 'expense') && day >= historyStart && day <= today
  })

  const categories = budgets.map((budget) => {
    const limitCents = cents(budget.amount)
    const rows = currentRows.filter((row) => row.category_id === budget.category_id)
    const spentCents = rows.reduce((sum, row) => {
      const day = dateNumber(row.transaction_date)
      return sum + (day >= start && day <= end ? cents(row.amount) : 0)
    }, 0)
    const remainingCents = Math.max(0, limitCents - spentCents)
    const completed = rows.filter((row) => dateNumber(row.transaction_date) < today)
    const spendingDays = new Set(completed.map((row) => row.transaction_date)).size
    const firstDay = completed.length
      ? Math.min(...completed.map((row) => dateNumber(row.transaction_date)))
      : today
    const historyLength = Math.round((today - firstDay) / DAY_MS)
    const eligible = status === 'ready' && historyLength >= 28 && spendingDays >= 4
    const recentCents = completed.reduce(
      (sum, row) =>
        sum + (dateNumber(row.transaction_date) >= today - 28 * DAY_MS ? cents(row.amount) : 0),
      0,
    )
    const todayCents = rows.reduce(
      (sum, row) => sum + (row.transaction_date === asOf ? cents(row.amount) : 0),
      0,
    )
    const dailyAverage = recentCents / 28
    // Today's entries may be partial. Reserve the unrecorded part of a typical
    // day as well as the full future days, including on the month's final day.
    const forecastCents = eligible
      ? spentCents +
        Math.round(Math.max(0, dailyAverage - todayCents) + dailyAverage * (daysRemaining - 1))
      : null
    return {
      budgetId: budget.id,
      categoryId: budget.category_id,
      categoryName: budget.category?.name || 'Expense category',
      limit: limitCents / 100,
      spent: spentCents / 100,
      remaining: remainingCents / 100,
      forecast: forecastCents === null ? null : forecastCents / 100,
      lower: null,
      upper: null,
      weeklyTarget: daysRemaining
        ? Math.floor((remainingCents * Math.min(7, daysRemaining)) / daysRemaining) / 100
        : null,
      daysRemaining,
      risk:
        spentCents > limitCents
          ? 'over-budget'
          : forecastCents === null
            ? 'learning'
            : forecastCents > limitCents
              ? 'at-risk'
              : 'within-budget',
      method: eligible ? 'recent-average' : 'budget-only',
      validation: null,
    }
  })

  return { month, asOf, status, source: 'local-estimate', reason, categories }
}

function checkAborted(signal) {
  if (signal?.aborted) {
    const error = new Error('The spending outlook request was cancelled.')
    error.name = 'AbortError'
    throw error
  }
}

async function loadPages(createQuery, maximum, signal, fallback) {
  const rows = []
  let expectedCount = null
  while (true) {
    checkAborted(signal)
    const query = createQuery().range(
      rows.length,
      rows.length + Math.min(PAGE_SIZE, maximum + 1 - rows.length) - 1,
    )
    const { data, error, count } = await (signal ? query.abortSignal(signal) : query)
    checkAborted(signal)
    if (error) throw new Error(fallback)
    if (!Array.isArray(data) || !Number.isInteger(count) || count < 0) {
      throw new Error('Your complete spending records could not be verified. Reload to try again.')
    }
    if (count > maximum) {
      throw new Error(
        'There are too many spending records to build a complete outlook. Your regular budget totals are still available.',
      )
    }
    if (expectedCount !== null && count !== expectedCount) {
      throw new Error(
        'Your records changed while the outlook was loading. Reload to see the latest spending.',
      )
    }
    expectedCount = count
    rows.push(...data)
    if (rows.length > count || (data.length === 0 && rows.length < count)) {
      throw new Error('Your complete spending records could not be loaded. Reload to try again.')
    }
    if (rows.length === count) return rows
    // A server may return fewer rows than requested. Exact counts determine
    // completion; a short page is never assumed to be the end of the history.
  }
}

async function loadLocalForecast({ client, userId, month, asOf, signal, reason }) {
  const today = dateNumber(asOf)
  const { start, end } = monthDates(month)
  const status = today < start ? 'future' : today > end ? 'historical' : 'ready'
  const budgets = await loadPages(
    () =>
      client
        .from('budgets')
        .select(
          'id,category_id,amount,category:categories!budgets_category_matches_owner_and_type(name)',
          { count: 'exact' },
        )
        .eq('user_id', userId)
        .eq('budget_month', `${month}-01`)
        .order('id'),
    1000,
    signal,
    'Could not load budgets for your spending outlook.',
  )
  // Historical and future plans do not need transaction history or forecasts.
  if (status !== 'ready' || budgets.length === 0) {
    return buildLocalBudgetForecast({ budgets, transactions: [], month, asOf, reason })
  }
  const startDate = new Date(today - HISTORY_DAYS * DAY_MS).toISOString().slice(0, 10)
  const transactions = await loadPages(
    () =>
      client
        .from('transactions')
        .select('id,category_id,amount,transaction_date', { count: 'exact' })
        .eq('user_id', userId)
        .eq('type', 'expense')
        .gte('transaction_date', startDate)
        .lte('transaction_date', asOf)
        .order('transaction_date')
        .order('id'),
    MAX_TRANSACTIONS,
    signal,
    'Could not load spending history. Your regular budget totals are still available.',
  )
  return buildLocalBudgetForecast({ budgets, transactions, month, asOf, reason })
}

function predictionEndpoint(apiUrl) {
  const url = new URL(apiUrl)
  if (url.username || url.password || url.search || url.hash)
    throw new Error('Invalid prediction service address.')
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  // Explicit HTTP addresses support local device development; production uses HTTPS.
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    (!loopback && url.protocol === 'http:' && !isPrivateHost(url.hostname))
  ) {
    throw new Error('The prediction service must use HTTPS.')
  }
  return `${url.href.replace(/\/$/, '')}/v1/budget-forecast`
}

function isPrivateHost(hostname) {
  return (
    /^10\.\d+\.\d+\.\d+$/.test(hostname) ||
    /^192\.168\.\d+\.\d+$/.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(hostname)
  )
}

export function validateForecastResponse(value, month, asOf) {
  if (
    !value ||
    value.month !== month ||
    value.asOf !== asOf ||
    value.status !== 'ready' ||
    value.source !== 'prediction-service' ||
    !Array.isArray(value.categories)
  )
    return false
  let expectedDays
  try {
    const today = dateNumber(asOf)
    const { start, end } = monthDates(month)
    if (today < start || today > end) return false
    expectedDays = Math.round((end - today) / DAY_MS) + 1
  } catch {
    return false
  }
  const seen = new Set()
  const nullableAmount = (amount) => amount === null || (Number.isFinite(amount) && amount >= 0)
  for (const row of value.categories) {
    if (
      !row ||
      typeof row.budgetId !== 'string' ||
      typeof row.categoryId !== 'string' ||
      typeof row.categoryName !== 'string' ||
      seen.has(row.categoryId) ||
      !['over-budget', 'at-risk', 'within-budget', 'learning'].includes(row.risk) ||
      !['budget-only', 'recent-average', 'gradient-boosting'].includes(row.method) ||
      ![row.limit, row.spent, row.remaining].every((n) => Number.isFinite(n) && n >= 0) ||
      row.limit === 0 ||
      ![row.forecast, row.lower, row.upper, row.weeklyTarget].every(nullableAmount) ||
      row.daysRemaining !== expectedDays ||
      (row.forecast !== null && row.forecast < row.spent) ||
      (row.lower !== null &&
        (row.forecast === null || row.lower < row.spent || row.lower > row.forecast)) ||
      (row.upper !== null && (row.forecast === null || row.upper < row.forecast)) ||
      (row.lower === null) !== (row.upper === null) ||
      Math.abs(row.remaining - Math.max(0, row.limit - row.spent)) > 0.011 ||
      (row.weeklyTarget !== null && row.weeklyTarget > row.remaining + 0.001) ||
      (row.method === 'budget-only' && row.forecast !== null) ||
      (row.method !== 'budget-only' && row.forecast === null) ||
      (row.risk === 'over-budget' && row.spent <= row.limit) ||
      (row.risk === 'at-risk' && (row.forecast === null || row.forecast <= row.limit))
    )
      return false
    const expectedRisk =
      row.spent > row.limit
        ? 'over-budget'
        : row.forecast === null
          ? 'learning'
          : row.forecast > row.limit
            ? 'at-risk'
            : 'within-budget'
    const remainingCents = Math.max(0, cents(row.limit) - cents(row.spent))
    const expectedTarget =
      Math.floor((remainingCents * Math.min(7, expectedDays)) / expectedDays) / 100
    if (
      row.risk !== expectedRisk ||
      row.weeklyTarget === null ||
      Math.abs(row.weeklyTarget - expectedTarget) > 0.001
    )
      return false
    if (
      row.method === 'gradient-boosting' &&
      (!row.validation ||
        !Number.isFinite(row.validation.modelMae) ||
        row.validation.modelMae < 0 ||
        !Number.isFinite(row.validation.baselineMae) ||
        row.validation.modelMae >= row.validation.baselineMae * 0.95)
    )
      return false
    seen.add(row.categoryId)
  }
  return true
}

export async function getBudgetForecastForClient({
  client,
  userId,
  month,
  apiUrl = '',
  signal,
  asOf = localDate(),
}) {
  if (!client || !userId) throw new Error('Sign in to view your spending outlook.')
  dateNumber(asOf)
  const { start, end } = monthDates(month)
  const today = dateNumber(asOf)
  checkAborted(signal)
  let reason = apiUrl ? 'service-unavailable' : 'not-configured'
  if (apiUrl && today >= start && today <= end) {
    const controller = new AbortController()
    const abort = () => controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    const timeout = setTimeout(abort, 20_000)
    try {
      const { data, error } = await client.auth.getSession()
      checkAborted(signal)
      if (error || !data?.session?.access_token || data.session.user?.id !== userId) {
        throw new Error('Your session could not be verified.')
      }
      const response = await fetch(predictionEndpoint(apiUrl), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${data.session.access_token}`,
        },
        body: JSON.stringify({ month, asOf }),
        signal: controller.signal,
        credentials: 'omit',
        redirect: 'error',
      })
      if (!response.ok) throw new Error('The prediction service is unavailable.')
      const result = await response.json()
      if (!validateForecastResponse(result, month, asOf))
        throw new Error('The prediction could not be verified.')
      checkAborted(signal)
      return result
    } catch {
      checkAborted(signal)
      reason = 'service-unavailable'
    } finally {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', abort)
    }
  }
  return loadLocalForecast({ client, userId, month, asOf, signal, reason })
}
