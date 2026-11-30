import assert from 'node:assert/strict'
import test from 'node:test'
import { buildPaydayPlan, estimatePurchasePlan } from '../moneyPlanning.js'

test('payday allocations never exceed cash after existing reservations and buffer', () => {
  const plan = buildPaydayPlan({
    available: '1000',
    incomeAmount: '1000',
    existingAllocations: [{ amount: '100' }],
    buffer: '100',
    bills: [{ id: 'rent', description: 'Rent', amount: '500', dueDate: '2026-11-10' }],
    debts: [{ id: 'd', person: 'Ama', outstanding: '100', direction: 'payable' }],
    goals: [{ id: 'g', name: 'Laptop', remaining: '500' }],
  })
  assert.equal(plan.totalAllocated, 800)
  assert.equal(plan.allocations.find((item) => item.kind === 'savings').amount, 200)
  assert.equal(plan.remaining, 0)
  assert.equal(plan.shortfall, 0)
  assert.equal(plan.available, 1000) // recorded income was not counted twice
})

test('cash shortfalls remain explicit without negative allocations or pretending debts are paid', () => {
  const plan = buildPaydayPlan({
    available: '100',
    buffer: '20',
    bills: [{ id: 'rent', amount: '150' }],
    debts: [{ id: 'loan', outstanding: '50', direction: 'payable' }],
    goals: [{ id: 'goal', remaining: '50' }],
  })
  assert.equal(plan.totalAllocated, 80)
  assert.equal(plan.shortfall, 120)
  assert.ok(plan.allocations.every((item) => item.amount >= 0))
  assert.equal(plan.allocations.find((item) => item.kind === 'savings').amount, 0)
  assert.ok(plan.warnings.length)
})

test('due dates, user priorities, and receivable debts affect payday commitments correctly', () => {
  const plan = buildPaydayPlan({
    available: '50',
    nextIncomeDate: '2026-11-20',
    priorities: ['debt'],
    bills: [
      { id: 'later', amount: '100', dueDate: '2026-12-01' },
      { id: 'bill', amount: '40', dueDate: '2026-11-10' },
    ],
    debts: [
      { id: 'debt', outstanding: '30', direction: 'payable' },
      { id: 'receivable', outstanding: '999', direction: 'receivable' },
    ],
  })
  assert.equal(plan.allocations[0].id, 'debt')
  assert.deepEqual(
    plan.allocations.map((item) => item.amount),
    [30, 20],
  )
  assert.equal(plan.shortfall, 20)
})

test('small savings surpluses split in integer cents and cap at each goal target', () => {
  const plan = buildPaydayPlan({
    available: '0.05',
    goals: [
      { id: 'a', remaining: '0.01' },
      { id: 'b', remaining: '10' },
      { id: 'c', remaining: '10' },
    ],
  })
  assert.deepEqual(
    plan.allocations.map((item) => item.amount),
    [0.01, 0.02, 0.02],
  )
  assert.equal(plan.totalAllocated, 0.05)
})

test('weekly purchase schedule starts on chosen date and final contribution pays only the remainder', () => {
  const plan = estimatePurchasePlan({
    cost: '100',
    saved: '10',
    contribution: '25',
    frequency: 'weekly',
    startDate: '2026-11-05',
  })
  assert.equal(plan.contributionsRequired, 4)
  assert.equal(plan.estimatedCompletionDate, '2026-11-26')
  assert.deepEqual(
    plan.schedule.map((row) => row.amount),
    [25, 25, 25, 15],
  )
  assert.equal(plan.schedule.at(-1).savedAfter, 100)
  assert.equal(plan.affordabilityKnown, false)
})

test('monthly schedules use calendar months and retain original day after a short month', () => {
  const plan = estimatePurchasePlan({
    cost: '300',
    contribution: '100',
    frequency: 'monthly',
    startDate: '2027-01-31',
  })
  assert.deepEqual(
    plan.schedule.map((row) => row.date),
    ['2027-01-31', '2027-02-28', '2027-03-31'],
  )
})

test('purchase contributions subtract expenses, buffer, and other goal commitments', () => {
  const plan = estimatePurchasePlan({
    cost: '1000',
    contribution: '400',
    frequency: 'monthly',
    startDate: '2026-11-05',
    monthlyIncome: '1000',
    monthlyExpenses: '600',
    buffer: '100',
    otherGoalAllocations: '100',
  })
  assert.equal(plan.monthlySurplus, 200)
  assert.equal(plan.contribution, 200)
  assert.equal(plan.estimatedCompletionDate, '2027-03-05')
  assert.equal(plan.affordabilityKnown, true)
  const noSurplus = estimatePurchasePlan({
    cost: '1000',
    contribution: '50',
    monthlyIncome: '100',
    monthlyExpenses: '100',
  })
  assert.equal(noSurplus.status, 'insufficient_surplus')
  assert.equal(noSurplus.estimatedCompletionDate, null)
})

test('irregular payday planning requires dates and does not invent an income interval', () => {
  const input = { cost: '100', contribution: '50', frequency: 'payday', startDate: '2026-11-05' }
  assert.equal(estimatePurchasePlan(input).status, 'schedule_required')
  assert.equal(
    estimatePurchasePlan({ ...input, paydayDates: ['2026-11-06', '2026-11-21'] })
      .estimatedCompletionDate,
    '2026-11-21',
  )
  assert.equal(
    estimatePurchasePlan({ ...input, paydayIntervalDays: 14 }).estimatedCompletionDate,
    '2026-11-19',
  )
})

test('invalid money and impossible dates cannot produce misleading schedules', () => {
  assert.throws(() => estimatePurchasePlan({ cost: '-10' }))
  assert.throws(() => estimatePurchasePlan({ cost: '100', contribution: '10.001' }))
  assert.throws(() => estimatePurchasePlan({ cost: '100', startDate: '2026-02-30' }))
  assert.equal(estimatePurchasePlan({ cost: '100', saved: '100' }).status, 'ready')
})
