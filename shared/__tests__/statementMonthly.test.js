import test from 'node:test'
import assert from 'node:assert/strict'
import {
  monthlyStatementPlan,
  recordedFunds,
  loadStatementImportKeys,
} from '../statementMonthly.js'

const wallet = { id: 'momo', opening_balance: '500.00', balance: '550.00' }
const history = [
  { wallet_id: 'momo', type: 'income', amount: '100.00', transaction_date: '2026-10-01' },
  { wallet_id: 'momo', type: 'expense', amount: '50.00', transaction_date: '2026-10-02' },
  { wallet_id: 'other', type: 'expense', amount: '700.00', transaction_date: '2026-10-02' },
]
const rows = [
  { importKey: 'salary', type: 'income', amount: '1000.00', date: '2026-11-01', include: true },
  { importKey: 'purchase', type: 'expense', amount: '100.00', date: '2026-11-02', include: true },
  { importKey: 'fee', type: 'expense', amount: '2.00', date: '2026-11-02', include: true },
  {
    importKey: 'own-transfer',
    type: 'transfer_out',
    amount: '200.00',
    date: '2026-11-03',
    include: true,
  },
]
const overview = {
  periodStart: '2026-11-01',
  periodEnd: '2026-11-03',
  closingBalance: 1248,
  closingPrecision: 0.01,
}

test('monthly update carries opening funds, includes transfer movements and counts fees once', () => {
  const plan = monthlyStatementPlan({ rows, wallet, history, overview })
  assert.equal(plan.opening, 550)
  assert.equal(plan.moneyReceived, 1000)
  assert.equal(plan.moneySent, 302)
  assert.equal(plan.net, 698)
  assert.equal(plan.projectedClosing, 1248)
  assert.equal(plan.balanceMismatch, false)
})

test('a repeated or overlapping statement does not add prior imports to projected funds', () => {
  const partialHistory = [
    ...history,
    { wallet_id: 'momo', type: 'income', amount: '1000.00', transaction_date: '2026-11-01' },
  ]
  const plan = monthlyStatementPlan({
    rows,
    wallet,
    history: partialHistory,
    imports: [{ import_key: 'salary', original: { amount: '1000.00', date: '2026-11-01' } }],
    overview,
  })
  assert.equal(plan.duplicates, 1)
  assert.equal(plan.newRows, 3)
  assert.equal(plan.moneyReceived, 0)
  assert.equal(plan.projectedClosing, 1248)
})

test('same-reference changed amount is a blocking conflict rather than a silent update', () => {
  const plan = monthlyStatementPlan({
    rows,
    wallet,
    history,
    imports: [{ import_key: 'salary', original: { amount: '999.00', date: '2026-11-01' } }],
  })
  assert.equal(plan.conflicts, 1)
})

test('manual duplicates without an account require explicit distinct-entry review', () => {
  const manual = {
    wallet_id: null,
    type: 'expense',
    amount: '100.00',
    transaction_date: '2026-11-02',
  }
  assert.equal(monthlyStatementPlan({ rows, wallet, history: [...history, manual] }).similar, 1)
  const confirmed = rows.map((row) => ({ ...row, allowSimilar: true }))
  assert.equal(
    monthlyStatementPlan({ rows: confirmed, wallet, history: [...history, manual] }).similar,
    0,
  )
})

test('future entries and other import months do not leak into an earlier closing projection', () => {
  const later = {
    wallet_id: 'momo',
    type: 'expense',
    amount: '999.00',
    transaction_date: '2026-12-01',
  }
  const plan = monthlyStatementPlan({
    rows: [...rows, { ...rows[1], date: '2026-12-01', importKey: 'later' }],
    wallet,
    history: [...history, later],
    month: '2026-11',
  })
  assert.equal(plan.selected, 4)
  assert.equal(plan.end, '2026-11-30')
  assert.equal(plan.projectedClosing, 1248)
})

test('unknown or invalid selected activity cannot produce a confident projected balance', () => {
  const plan = monthlyStatementPlan({ rows: [{ ...rows[0], type: 'unknown' }], wallet, history })
  assert.equal(plan.projectedClosing, null)
  assert.equal(
    monthlyStatementPlan({
      rows,
      wallet,
      history: [
        ...history,
        { wallet_id: 'momo', transaction_date: '2026-10-01', type: 'expense', amount: 'bad' },
      ],
    }).projectedClosing,
    null,
  )
})

test('printed closing precision is honoured without replacing the ledger value', () => {
  const plan = monthlyStatementPlan({
    rows,
    wallet,
    history,
    overview: { ...overview, closingBalance: 1248.04, closingPrecision: 0.1 },
  })
  assert.equal(plan.balanceMismatch, false)
  assert.equal(plan.projectedClosing, 1248)
  const wrong = monthlyStatementPlan({
    rows,
    wallet,
    history,
    overview: { ...overview, closingBalance: 1200 },
  })
  assert.equal(wrong.balanceMismatch, true)
})

test('dashboard funds do not double-count unassigned entries that may already be in opening balances', () => {
  assert.equal(
    recordedFunds(
      [{ balance: '1000.10' }, { balance: '200.20' }],
      [
        { wallet_id: null, type: 'income', amount: '50.00' },
        { wallet_id: null, type: 'expense', amount: '10.00' },
        { wallet_id: 'momo', type: 'income', amount: '1000.10' },
      ],
    ),
    1200.3,
  )
  assert.equal(
    recordedFunds(
      [],
      [
        { wallet_id: null, type: 'income', amount: '50.00' },
        { wallet_id: null, type: 'expense', amount: '10.00' },
      ],
    ),
    40,
  )
  assert.throws(() => recordedFunds([{ balance: 'not-a-number' }]))
})

test('prior import keys are owner/account scoped, complete and refuse truncated history', async () => {
  let broken = false
  const filters = []
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'owner' } } }) },
    from: () => {
      const query = {
        select: () => query,
        eq: (name, value) => {
          filters.push([name, value])
          return query
        },
        order: () => query,
        range: async (offset) => ({
          data: broken ? [] : [{ import_key: String(offset), original: {} }],
          count: 2,
        }),
      }
      return query
    },
  }
  assert.equal((await loadStatementImportKeys(client, 'owner', 'momo')).length, 2)
  assert.ok(filters.some(([name, value]) => name === 'wallet_id' && value === 'momo'))
  broken = true
  await assert.rejects(loadStatementImportKeys(client, 'owner', 'momo'), /incomplete/)
  await assert.rejects(loadStatementImportKeys(client, 'other', 'momo'), /Sign in/)
})
