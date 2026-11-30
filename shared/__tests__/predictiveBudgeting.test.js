import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildLocalBudgetForecast,
  getBudgetForecastForClient,
  validateForecastResponse,
} from '../predictiveBudgeting.js'

const budget = { id: 'budget-food', category_id: 'food', amount: 1000, category: { name: 'Food' } }
const asOf = '2026-10-20'
const transaction = (date, amount = 10, category = 'food') => ({
  id: `${date}-${category}`,
  category_id: category,
  transaction_date: date,
  amount,
})

function regularHistory() {
  return Array.from({ length: 70 }, (_, i) => {
    const date = new Date(Date.parse('2026-08-11T00:00:00Z') + i * 86_400_000)
      .toISOString()
      .slice(0, 10)
    return transaction(date)
  })
}

function local(transactions, overrides = {}) {
  return buildLocalBudgetForecast({
    budgets: [budget],
    transactions,
    month: '2026-10',
    asOf,
    ...overrides,
  })
}

test('a new account gets an allocation, without an invented prediction or reassuring risk label', () => {
  const row = local([]).categories[0]
  assert.equal(row.forecast, null)
  assert.equal(row.risk, 'learning')
  assert.equal(row.method, 'budget-only')
  assert.equal(row.weeklyTarget, 583.33)
  assert.equal(row.remaining, 1000)
})

test('future entries and income cannot influence an expense outlook', () => {
  const history = regularHistory()
  const before = local(history)
  const after = local([
    ...history,
    transaction('2026-10-21', 9000),
    { ...transaction(asOf, 8000), type: 'income' },
  ])
  assert.deepEqual(after, before)
})

test('partial-day actuals use the unspent part of a typical day without entering training', () => {
  const before = local(regularHistory()).categories[0]
  const after = local([...regularHistory(), transaction(asOf, 333)]).categories[0]
  assert.equal(after.spent - before.spent, 333)
  assert.equal(after.forecast - before.forecast, 323)
  assert.equal(after.forecast - after.spent, before.forecast - before.spent - 10)
  const partialDay = local([...regularHistory(), transaction(asOf, 3)]).categories[0]
  assert.equal(partialDay.forecast, before.forecast)
})

test('zero-spend days are included instead of inflating the average per spending day', () => {
  const rows = ['2026-09-20', '2026-09-25', '2026-10-01', '2026-10-10'].map((day) =>
    transaction(day, 28),
  )
  const row = local(rows).categories[0]
  assert.equal(row.method, 'recent-average')
  assert.equal(row.spent, 56)
  // Three expenses in the last 28 completed days => 3/day, today + 11 future days.
  assert.equal(row.forecast, 92)
  assert.equal(row.lower, null)
  assert.equal(row.upper, null)
})

test('one old transaction does not masquerade as sufficient learning history', () => {
  assert.equal(local([transaction('2026-08-01', 500)]).categories[0].forecast, null)
})

test('warnings can precede the existing 80% threshold', () => {
  const row = local(regularHistory(), { budgets: [{ ...budget, amount: 250 }] }).categories[0]
  assert.equal(row.spent, 190)
  assert.ok(row.spent / row.limit < 0.8)
  assert.equal(row.forecast, 310)
  assert.equal(row.risk, 'at-risk')
})

test('a category never borrows spending or labels from another category', () => {
  const result = local([...regularHistory(), transaction(asOf, 900, 'transport')], {
    budgets: [budget, { ...budget, id: 'budget-transport', category_id: 'transport', amount: 500 }],
  })
  assert.equal(result.categories[0].spent, 190)
  assert.equal(result.categories[1].risk, 'over-budget')
  assert.equal(result.categories[1].remaining, 0)
  assert.equal(result.categories[1].weeklyTarget, 0)
})

test('targets handle leap days, the final day, and cents without allocating more than remains', () => {
  const feb = local([], {
    month: '2028-02',
    asOf: '2028-02-28',
    budgets: [{ ...budget, amount: 0.03 }],
  }).categories[0]
  assert.equal(feb.daysRemaining, 2)
  assert.equal(feb.weeklyTarget, 0.03)
  const last = local([transaction('2026-10-31', 999.99)], { asOf: '2026-10-31' }).categories[0]
  assert.equal(last.daysRemaining, 1)
  assert.equal(last.weeklyTarget, 0.01)
})

test('past and future months never get actionable weekly targets or forecasts', () => {
  for (const month of ['2026-09', '2026-11']) {
    const result = local(regularHistory(), { month })
    assert.notEqual(result.status, 'ready')
    assert.equal(result.categories[0].weeklyTarget, null)
    assert.equal(result.categories[0].forecast, null)
  }
})

test('the final morning of a month still warns about expected remaining-day spending', () => {
  const rows = Array.from({ length: 70 }, (_, i) =>
    transaction(
      new Date(Date.parse('2026-08-22T00:00:00Z') + i * 86_400_000).toISOString().slice(0, 10),
    ),
  )
  const row = local(rows, { asOf: '2026-10-31', budgets: [{ ...budget, amount: 305 }] })
    .categories[0]
  assert.equal(row.spent, 300)
  assert.equal(row.forecast, 310)
  assert.equal(row.risk, 'at-risk')
})

test('invalid dates and negative financial records fail instead of producing guidance', () => {
  assert.throws(() => local([], { asOf: '2026-02-30' }))
  assert.throws(() => local([], { month: '2026-13' }))
  assert.throws(() => local([transaction(asOf, -1)]))
})

function fakeClient({
  rows = [],
  budgets = [budget],
  token = 'test-token',
  userId = 'owner',
  serverPageSize = 1000,
  countOverride,
} = {}) {
  const queries = []
  return {
    queries,
    auth: {
      getSession: async () => ({
        data: { session: { access_token: token, user: { id: userId } } },
      }),
    },
    from(table) {
      const query = { table, filters: [], offset: 0, end: rows.length }
      queries.push(query)
      const builder = {
        select() {
          return this
        },
        eq(key, value) {
          query.filters.push([key, value])
          return this
        },
        gte() {
          return this
        },
        lte() {
          return this
        },
        order() {
          return this
        },
        range(offset, end) {
          query.offset = offset
          query.end = end
          return this
        },
        abortSignal() {
          return this
        },
        then(resolve, reject) {
          const source = table === 'budgets' ? budgets : rows
          return Promise.resolve({
            data: source.slice(
              query.offset,
              Math.min(query.end + 1, query.offset + serverPageSize),
            ),
            count: countOverride === undefined ? source.length : countOverride,
            error: null,
          }).then(resolve, reject)
        },
      }
      return builder
    },
  }
}

test('local fallback fetches full pages and scopes both budgets and spending to the account', async () => {
  const rows = Array.from({ length: 1100 }, (_, i) => ({
    ...transaction(asOf, 0.01),
    id: String(i),
  }))
  const client = fakeClient({ rows })
  const result = await getBudgetForecastForClient({
    client,
    userId: 'owner',
    month: '2026-10',
    asOf,
  })
  assert.equal(result.categories[0].spent, 11)
  assert.equal(client.queries.filter((query) => query.table === 'transactions').length, 2)
  for (const query of client.queries)
    assert.ok(query.filters.some(([key, value]) => key === 'user_id' && value === 'owner'))
})

test('large histories fail visibly instead of silently undercounting spending', async () => {
  const rows = Array.from({ length: 10_001 }, (_, i) => ({ ...transaction(asOf), id: String(i) }))
  await assert.rejects(
    getBudgetForecastForClient({
      client: fakeClient({ rows }),
      userId: 'owner',
      month: '2026-10',
      asOf,
    }),
    /complete outlook/,
  )
})

test('a smaller Supabase page limit cannot silently undercount recorded spending', async () => {
  const rows = Array.from({ length: 255 }, (_, i) => ({ ...transaction(asOf, 1), id: String(i) }))
  const client = fakeClient({ rows, serverPageSize: 100 })
  const result = await getBudgetForecastForClient({
    client,
    userId: 'owner',
    month: '2026-10',
    asOf,
  })
  assert.equal(result.categories[0].spent, 255)
  assert.equal(client.queries.filter((query) => query.table === 'transactions').length, 3)
})

test('unverifiable pagination never produces financial guidance', async () => {
  await assert.rejects(
    getBudgetForecastForClient({
      client: fakeClient({ countOverride: null }),
      userId: 'owner',
      month: '2026-10',
      asOf,
    }),
    /could not be verified/,
  )
})

test('service outages keep budget guidance available and accurately labeled', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => {
    throw new Error('offline')
  }
  try {
    const result = await getBudgetForecastForClient({
      client: fakeClient({ rows: regularHistory() }),
      userId: 'owner',
      month: '2026-10',
      asOf,
      apiUrl: 'http://localhost:8000',
    })
    assert.equal(result.source, 'local-estimate')
    assert.equal(result.reason, 'service-unavailable')
    assert.equal(result.categories[0].method, 'recent-average')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('cancelled requests do not fall through to another account data fetch', async () => {
  const controller = new AbortController()
  controller.abort()
  const client = fakeClient()
  await assert.rejects(
    getBudgetForecastForClient({
      client,
      userId: 'owner',
      month: '2026-10',
      asOf,
      signal: controller.signal,
    }),
    { name: 'AbortError' },
  )
  assert.equal(client.queries.length, 0)
})

test('a prediction is rejected if its evaluation does not beat the baseline or it contains impossible amounts', () => {
  const value = { ...local(regularHistory()), source: 'prediction-service' }
  assert.equal(validateForecastResponse(value, '2026-10', asOf), true)
  const learned = {
    ...value,
    categories: [
      {
        ...value.categories[0],
        method: 'gradient-boosting',
        validation: { modelMae: 20, baselineMae: 10 },
      },
    ],
  }
  assert.equal(validateForecastResponse(learned, '2026-10', asOf), false)
  const invalid = { ...value, categories: [{ ...value.categories[0], forecast: -10 }] }
  assert.equal(validateForecastResponse(invalid, '2026-10', asOf), false)
  assert.equal(validateForecastResponse(value, '2026-11', asOf), false)
  for (const change of [
    { risk: 'within-budget', spent: 1200, remaining: 0, forecast: null, method: 'budget-only' },
    { risk: 'within-budget', forecast: null, method: 'budget-only' },
    { daysRemaining: 31 },
    { weeklyTarget: 999 },
  ]) {
    assert.equal(
      validateForecastResponse(
        { ...value, categories: [{ ...value.categories[0], ...change }] },
        '2026-10',
        asOf,
      ),
      false,
    )
  }
})

test('only the signed-in user token is sent to the configured service', async () => {
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = async (url, options) => {
    calls += 1
    assert.equal(url, 'http://localhost:8000/v1/budget-forecast')
    assert.equal(options.headers.Authorization, 'Bearer test-token')
    assert.equal(options.redirect, 'error')
    return {
      ok: true,
      json: async () => ({ ...local(regularHistory()), source: 'prediction-service' }),
    }
  }
  try {
    const result = await getBudgetForecastForClient({
      client: fakeClient(),
      userId: 'owner',
      month: '2026-10',
      asOf,
      apiUrl: 'http://localhost:8000/',
    })
    assert.equal(result.source, 'prediction-service')
    await getBudgetForecastForClient({
      client: fakeClient({ userId: 'someone-else' }),
      userId: 'owner',
      month: '2026-10',
      asOf,
      apiUrl: 'http://localhost:8000',
    })
    assert.equal(calls, 1)
  } finally {
    globalThis.fetch = originalFetch
  }
})
