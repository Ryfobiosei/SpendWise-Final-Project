import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeSpendingPatterns, rankCoachingActions } from '../spendingPatterns.js'

const referenceDate = '2026-11-05'
const categories = [{ id: 'food', name: 'Food', type: 'expense' }]
const expense = (id, date, amount, description = 'Lunch') => ({
  id,
  transaction_date: date,
  amount,
  description,
  category_id: 'food',
  type: 'expense',
})
function baseline() {
  return Array.from({ length: 12 }, (_, index) =>
    expense(`old-${index}`, `2026-10-${String(index + 1).padStart(2, '0')}`, 20 + (index % 3)),
  )
}

test('duplicate checks show evidence and never silently remove matching purchases', () => {
  const transactions = [expense('a', referenceDate, 20), expense('b', referenceDate, 20)]
  const result = analyzeSpendingPatterns({ transactions, categories, referenceDate })
  const pattern = result.patterns.find((item) => item.kind === 'possible-duplicate')
  assert.deepEqual(pattern.transactionIds, ['a', 'b'])
  assert.match(pattern.description, /separate purchases/)
  assert.equal(transactions.length, 2)
})

test('unusual expenses compare only against earlier category history and retain evidence', () => {
  const result = analyzeSpendingPatterns({
    transactions: [...baseline(), expense('large', referenceDate, 250)],
    categories,
    referenceDate,
  })
  const pattern = result.patterns.find((item) => item.kind === 'unusual-expense')
  assert.equal(pattern.method, 'robust-history')
  assert.ok(pattern.transactionIds.includes('large'))
  assert.match(pattern.description, /prior median/)
  assert.ok(!pattern.description.includes('fraud'))
})

test('future records, income, and invalid amounts cannot create spending flags', () => {
  const result = analyzeSpendingPatterns({
    transactions: [
      ...baseline(),
      expense('future', '2026-12-01', 10000),
      { ...expense('income', referenceDate, 10000), type: 'income' },
      expense('invalid', referenceDate, 'NaN'),
    ],
    referenceDate,
  })
  assert.equal(result.patterns.length, 0)
})

test('repeated-payment rises require consistent intervals and distinguish recorded increases', () => {
  const transactions = [
    expense('one', '2026-09-05', 50, 'Subscription'),
    expense('two', '2026-10-05', 50, 'Subscription'),
    expense('three', '2026-11-05', 75, 'Subscription'),
  ]
  const pattern = analyzeSpendingPatterns({ transactions, referenceDate }).patterns.find(
    (item) => item.kind === 'recurring-increase',
  )
  assert.equal(pattern.amount, 25)
  assert.deepEqual(pattern.transactionIds, ['one', 'two', 'three'])
  assert.match(pattern.description, /Confirm whether/)
  assert.equal(
    analyzeSpendingPatterns({
      transactions: transactions.map((row, index) =>
        index === 1 ? { ...row, transaction_date: '2026-10-30' } : row,
      ),
      referenceDate,
    }).patterns.filter((item) => item.kind === 'recurring-increase').length,
    0,
  )
})

test('category increases compare full preceding weeks rather than unequal month totals', () => {
  const transactions = [
    expense('start', '2026-09-20', 10),
    ...Array.from({ length: 4 }, (_, index) =>
      expense(`week${index}`, `2026-10-${String(3 + index * 7).padStart(2, '0')}`, 20),
    ),
    expense('recent', referenceDate, 100),
  ]
  const pattern = analyzeSpendingPatterns({
    transactions,
    categories,
    referenceDate,
  }).patterns.find((item) => item.kind === 'category-increase')
  assert.ok(pattern)
  assert.match(pattern.description, /preceding 28 days/)
})

test('users can dismiss expected activity without disabling unrelated patterns', () => {
  const transactions = [
    ...baseline(),
    expense('a', referenceDate, 250),
    expense('b', referenceDate, 250),
  ]
  const result = analyzeSpendingPatterns({
    transactions,
    referenceDate,
    feedback: [{ pattern_id: 'duplicate:a', response: 'expected' }],
  })
  assert.ok(!result.patterns.some((item) => item.id === 'duplicate:a'))
  assert.ok(result.patterns.some((item) => item.kind === 'unusual-expense'))
})

test('usefulness feedback changes suggestion order with a smoothed prior, without claiming outcomes', () => {
  const patterns = [
    { kind: 'possible-duplicate', transactionIds: ['a'] },
    { kind: 'recurring-increase', transactionIds: ['b'] },
  ]
  const initial = rankCoachingActions({ transactions: baseline(), patterns, referenceDate })
  assert.equal(initial[0].kind, 'review-duplicates')
  const feedback = [
    ...Array.from({ length: 8 }, () => ({
      action_kind: 'review-duplicates',
      response: 'not_useful',
    })),
    ...Array.from({ length: 8 }, () => ({ action_kind: 'review-recurring', response: 'helpful' })),
  ]
  const adaptive = rankCoachingActions({
    transactions: baseline(),
    patterns,
    feedback,
    referenceDate,
  })
  assert.equal(adaptive[0].kind, 'review-recurring')
  assert.equal(adaptive[0].method, 'feedback-ranked')
  assert.equal(adaptive[0].feedbackCount, 8)
  assert.match(adaptive[0].reason, /usefulness ratings/)
})

test('new accounts get a useful entry action without fabricated anomalies or savings amounts', () => {
  const result = analyzeSpendingPatterns({ referenceDate })
  assert.deepEqual(result.patterns, [])
  assert.equal(result.coaching[0].kind, 'capture-spending')
  assert.equal(result.coaching[0].method, 'rules')
})
