const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { test } = require('node:test')

const mobileRoot = path.resolve(__dirname, '..')
const mobileRequire = createRequire(path.join(mobileRoot, 'package.json'))
const babel = mobileRequire('@babel/core')
const filename = path.join(mobileRoot, 'src/App.js')
const source = fs.readFileSync(filename, 'utf8')
const ast = babel.parseSync(source, {
  configFile: false,
  babelrc: false,
  sourceType: 'module',
  parserOpts: { plugins: ['jsx'] },
})
const app = ast.program.body.find(
  (node) => node.type === 'FunctionDeclaration' && node.id.name === 'SpendWiseApp',
)
const refresh = app.body.body
  .flatMap((node) => (node.type === 'VariableDeclaration' ? node.declarations : []))
  .find((node) => node.id.name === 'refresh').init.arguments[0]
// Execute the actual callback; only network timing and React state setters are fixtures.
const callback = new vm.Script(`(${source.slice(refresh.start, refresh.end)})`, { filename })

function createHarness() {
  const state = { data: { loadedMonth: 'initial' }, profile: null, busy: false, error: '' }
  const writes = []
  const pending = []
  const activeUserId = { current: 'user-a' }
  const refreshRequestId = { current: 0 }
  const set = (key) => (value) => {
    state[key] = typeof value === 'function' ? value(state[key]) : value
    writes.push(key)
  }
  const services = {
    listCategories: async () => [],
    listTransactions: async () => ({ transactions: [], count: 0 }),
    listBudgets(userId, month) {
      return new Promise((resolve, reject) =>
        pending.push({
          userId,
          month,
          resolve: () => resolve([{ id: `${userId}:${month}` }]),
          reject,
        }),
      )
    },
    getBudgetSpending: async () => ({}),
    getFinancialTotals: async (userId, month) => ({ marker: `${userId}:${month}` }),
    getMonthlyCashflow: async () => [],
    getLargestExpenses: async () => [],
    listRecentTransactions: async () => [],
    listSavingsGoals: async () => [],
    listRecurringItems: async () => [],
    loadMoneyData: async () => ({ wallets: [], debts: [], plans: [], epoch: 0 }),
    cacheOfflineSnapshot: () => {},
    supabase: {
      from: () => ({
        select: () => ({
          eq: (_field, userId) => ({ maybeSingle: async () => ({ data: { full_name: userId } }) }),
        }),
      }),
    },
  }
  return {
    state,
    writes,
    activeUserId,
    refreshRequestId,
    start(month, userId = 'user-a') {
      const run = callback.runInNewContext({
        ...services,
        user: { id: userId },
        selectedMonth: month,
        activeUserId,
        refreshRequestId,
        setData: set('data'),
        setProfile: set('profile'),
        setBusy: set('busy'),
        setError: set('error'),
        setCachedData: set('cachedData'),
        setMoneyData: set('moneyData'),
        friendlyError: (error) => error.message,
      })
      const finished = run()
      return { ...pending.at(-1), finished }
    },
  }
}

test('a late old-month result cannot replace the selected month or its profile', async () => {
  const harness = createHarness()
  const old = harness.start('2026-09')
  const latest = harness.start('2026-10')
  latest.resolve()
  await latest.finished
  assert.equal(harness.state.data.loadedMonth, '2026-10')
  assert.equal(harness.state.data.totals.marker, 'user-a:2026-10')
  assert.equal(harness.state.busy, false)
  const writes = harness.writes.length
  old.resolve()
  await old.finished
  assert.equal(harness.state.data.loadedMonth, '2026-10')
  assert.equal(
    harness.writes.length,
    writes,
    'An obsolete request must not write data, profile, error, or loading state',
  )
})

test('an old-month failure cannot end a newer month’s loading state or display its error', async () => {
  const harness = createHarness()
  const old = harness.start('2026-09')
  const latest = harness.start('2026-10')
  old.reject(new Error('Old request failed'))
  await old.finished
  assert.equal(harness.state.busy, true)
  assert.equal(harness.state.error, '')
  assert.equal(harness.state.data.loadedMonth, 'initial')
  latest.resolve()
  await latest.finished
  assert.equal(harness.state.busy, false)
  assert.equal(harness.state.data.loadedMonth, '2026-10')
})

test('a late obsolete failure cannot overwrite the current month’s error', async () => {
  const harness = createHarness()
  const old = harness.start('2026-09')
  const latest = harness.start('2026-10')
  latest.reject(new Error('Current month unavailable'))
  await latest.finished
  const writes = harness.writes.length
  old.reject(new Error('Old month unavailable'))
  await old.finished
  assert.equal(harness.state.error, 'Current month unavailable')
  assert.equal(harness.state.busy, false)
  assert.equal(harness.writes.length, writes)
})

test('an account switch invalidates an outstanding result before another refresh starts', async () => {
  const harness = createHarness()
  const oldAccount = harness.start('2026-10')
  harness.activeUserId.current = 'user-b'
  const writes = harness.writes.length
  oldAccount.resolve()
  await oldAccount.finished
  assert.equal(harness.state.data.loadedMonth, 'initial')
  assert.equal(harness.state.profile, null)
  assert.equal(harness.writes.length, writes)
  const newAccount = harness.start('2026-10', 'user-b')
  newAccount.resolve()
  await newAccount.finished
  assert.equal(harness.state.data.totals.marker, 'user-b:2026-10')
  assert.equal(harness.state.profile.full_name, 'user-b')
})
