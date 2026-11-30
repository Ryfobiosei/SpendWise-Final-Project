import test from 'node:test'
import assert from 'node:assert/strict'
import { statementImportInsights, statementReviewRows } from '../statementImport.js'
const categories = [
  { id: 'bills', type: 'expense' },
  { id: 'income', type: 'income' },
]
const row = (values) => ({
  include: true,
  reviewed: false,
  type: 'expense',
  amount: '10.00',
  description: 'Payment',
  date: '2026-11-01',
  ...values,
})
test('snapshot counts transfers and listed fees once, excludes prior and deselected rows, and preserves cents', () => {
  const rows = [
    row({ importKey: 'in', type: 'income', amount: '100.01' }),
    row({ type: 'transfer_in', amount: '25.00' }),
    row({ type: 'transfer_out', amount: '20.00' }),
    row({ amount: '0.38', description: 'Transaction fee · MoMo' }),
    row({ amount: '5.00', description: 'School fees' }),
    row({ importKey: 'old', amount: '900.00' }),
    row({ include: false, amount: '999.00' }),
  ]
  const priorKeys = new Set(['old'])
  const result = statementImportInsights(rows, categories, priorKeys)
  assert.equal(result.received, 125.01)
  assert.equal(result.sent, 25.38)
  assert.equal(result.fees, 0.38)
  assert.equal(result.largest.amount, 20)
  assert.equal(result.selected, 5)
  assert.equal(result.duplicates, 1)
  assert.equal(result.needsReview, 5)
  assert.equal(result.uncategorized, 3)
  assert.deepEqual(
    statementReviewRows(rows, { filter: 'duplicates', priorKeys }).map((x) => x.index),
    [5],
  )
  assert.equal(statementReviewRows(rows, { filter: 'unreviewed', priorKeys }).length, 5)
})
test('unknown excluded rows remain discoverable, while invalid selected money cannot produce confident totals', () => {
  const rows = [row({ type: 'unknown', include: false }), row({ amount: '' })]
  const result = statementImportInsights(rows, categories)
  assert.equal(result.unknown, 1)
  assert.equal(result.complete, false)
  assert.equal(result.received, null)
  assert.equal(result.sent, null)
  assert.equal(result.largest, null)
  assert.equal(statementReviewRows(rows, { filter: 'unknown' }).length, 1)
})
test('a fully reviewed category-matched duplicate-free selection clears the checklist without inventing outgoings', () => {
  const result = statementImportInsights(
    [row({ type: 'income', categoryId: 'income', reviewed: true })],
    categories,
  )
  assert.equal(result.needsReview, 0)
  assert.equal(result.uncategorized, 0)
  assert.equal(result.duplicates, 0)
  assert.equal(result.sent, 0)
  assert.equal(result.largest, null)
})
