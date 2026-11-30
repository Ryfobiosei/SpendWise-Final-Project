import test from 'node:test'
import assert from 'node:assert/strict'
import { statementCategoryBatches, applyStatementBatches } from '../statementImport.js'
const categories = [
  { id: 'bills', type: 'expense' },
  { id: 'food', type: 'expense' },
  { id: 'other', type: 'income' },
]
const row = (values = {}) => ({
  type: 'expense',
  include: true,
  reviewed: true,
  description: 'MoMo payment sent',
  amount: '10.00',
  categoryId: '',
  ...values,
})
const entries = (rows) => rows.map((row, index) => ({ row, index }))
test('generic MoMo wording and separate fees form visible batches without guessing categories', () => {
  const rows = [
    row(),
    row(),
    row({ description: 'Transaction fee · OTHER NETWORKS', amount: '0.38' }),
    row({ description: 'Transaction fee · MoMo payment sent', amount: '0.50' }),
  ]
  const groups = statementCategoryBatches(entries(rows), categories)
  assert.equal(groups.length, 2)
  assert.equal(groups.find((g) => g.label === 'Transaction fees').total, 0.88)
  assert.equal(groups.find((g) => g.label === 'MoMo payment sent').indices.length, 2)
  assert.equal(applyStatementBatches(rows, categories, groups, {}).changed, 0)
})
test('defaults assign all remaining matching types in one action and batch choices override defaults', () => {
  const rows = [
    row(),
    row({ description: 'Lunch' }),
    row({ description: 'Received', type: 'income' }),
    row({ description: 'Keep saved', categoryId: 'food' }),
    row({ description: 'Transfer', type: 'transfer_out' }),
    row({ description: 'Excluded', include: false }),
    row({ description: 'Prior', importKey: 'old' }),
  ]
  const prior = new Set(['old'])
  const groups = statementCategoryBatches(entries(rows), categories, prior)
  const lunch = groups.find((g) => g.label === 'Lunch')
  const result = applyStatementBatches(
    rows,
    categories,
    groups,
    { 'type:expense': 'bills', 'type:income': 'other', [lunch.key]: 'food' },
    prior,
  )
  assert.equal(result.changed, 3)
  assert.deepEqual(
    result.rows.slice(0, 4).map((r) => r.categoryId),
    ['bills', 'food', 'other', 'food'],
  )
  assert.ok(result.rows.slice(0, 3).every((r) => !r.reviewed))
  assert.equal(result.rows[4], rows[4])
  assert.equal(result.rows[5], rows[5])
  assert.equal(result.rows[6], rows[6])
  assert.equal(rows[0].categoryId, '')
  assert.throws(
    () => applyStatementBatches(rows, categories, groups, { 'type:expense': 'other' }, prior),
    /matching/,
  )
})
