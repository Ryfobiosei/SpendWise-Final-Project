import test from 'node:test'
import assert from 'node:assert/strict'
import { allocateReceiptTotal } from '../receiptAllocation.js'

test('discounts and fees reconcile without adding the purchase twice', () => {
  const rows = allocateReceiptTotal([{ amount: '80' }, { amount: '30' }], '104.51')
  assert.equal(
    rows.reduce((sum, row) => sum + Math.round(Number(row.amount) * 100), 0),
    10451,
  )
  assert.equal(rows.length, 2)
})
test('partial payments and rounding allocate exactly, with stable ties', () => {
  assert.deepEqual(
    allocateReceiptTotal(
      [
        { description: 'A', amount: 1 },
        { description: 'B', amount: 1 },
        { description: 'C', amount: 1 },
      ],
      '0.02',
    ),
    [
      { description: 'A', amount: '0.01' },
      { description: 'B', amount: '0.01' },
    ],
  )
})
test('invalid totals and weights cannot silently become recorded spending', () => {
  for (const total of ['0', '-1', '1.001', 'NaN', '1e3'])
    assert.throws(() => allocateReceiptTotal([{ amount: 1 }], total))
  assert.throws(() => allocateReceiptTotal([{ amount: -1 }], '10'))
})
