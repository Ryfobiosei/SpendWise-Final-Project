import assert from 'node:assert/strict'
import test from 'node:test'
import {
  amountToCents,
  findExpenseDuplicates,
  isValidExpenseDate,
  localDate,
  newExpenseDraft,
  parseExpenseImport,
  parseExpenseText,
  validateExpenseDrafts,
} from '../expenseCapture.js'

const categories = [
  { id: 'food', name: 'Food', type: 'expense' },
  { id: 'transport', name: 'Transport', type: 'expense' },
  { id: 'bills', name: 'Bills', type: 'expense' },
  { id: 'salary', name: 'Salary', type: 'income' },
]
const options = { categories, referenceDate: '2026-11-05', currency: 'GHS' }
const draft = (input = {}) =>
  newExpenseDraft({
    amount: '10.10',
    categoryId: 'food',
    description: 'Lunch',
    transactionDate: options.referenceDate,
    ...input,
  })

test('typed multi-expense entry creates separate editable drafts and keeps yesterday across clauses', () => {
  const { rows, warnings } = parseExpenseText(
    'Yesterday I spent 30 cedis on lunch, 15 on transport, and 10 on data',
    options,
  )
  assert.equal(rows.length, 3)
  assert.deepEqual(
    rows.map(({ amount, categoryId, description, transactionDate }) => ({
      amount,
      categoryId,
      description,
      transactionDate,
    })),
    [
      { amount: '30', categoryId: 'food', description: 'lunch', transactionDate: '2026-11-04' },
      {
        amount: '15',
        categoryId: 'transport',
        description: 'transport',
        transactionDate: '2026-11-04',
      },
      { amount: '10', categoryId: 'bills', description: 'data', transactionDate: '2026-11-04' },
    ],
  )
  assert.deepEqual(warnings, [])
  assert.equal(new Set(rows.map((row) => row.id)).size, 3)
  assert.ok(rows.every((row) => /^[0-9a-f-]{36}$/.test(row.id)))
})

test('relative dates are anchored to capture time and do not drift when repeated', () => {
  const { rows } = parseExpenseText(
    'Yesterday lunch 30 and yesterday transport 15 and today data 10',
    options,
  )
  assert.deepEqual(
    rows.map((row) => row.transactionDate),
    ['2026-11-04', '2026-11-04', '2026-11-05'],
  )
  const historical = parseExpenseText('2026-10-30 lunch 20; transport 10; today data 5', options)
  assert.deepEqual(
    historical.rows.map((row) => row.transactionDate),
    ['2026-10-30', '2026-10-30', '2026-11-05'],
  )
})

test('supports simple multiline entries, exact decimal cents, and thousands grouping', () => {
  const { rows } = parseExpenseText('Lunch 30.50\nTransport 15\nRent GHS 1,200', options)
  assert.deepEqual(
    rows.map((row) => row.amount),
    ['30.50', '15', '1200'],
  )
  assert.equal(amountToCents('0.10'), 10)
  assert.equal(amountToCents('100.99'), 10099)
  assert.equal(
    validateExpenseDrafts([draft({ amount: '0.10' }), draft({ amount: '0.20' })], { categories })
      .total,
    0.3,
  )
})

test('does not invent amounts from phone numbers, references, balances, totals, or quantities', () => {
  for (const text of [
    'Phone 0241234567',
    'Reference 8932489',
    'Balance GHS 300',
    'Total GHS 55',
    'Invoice number 2049',
    'Rice 2 x 10',
    'Lunch -30',
    'Lunch 0',
    'Lunch 1.999',
  ]) {
    const result = parseExpenseText(text, options)
    assert.equal(result.rows.length, 0, text)
    assert.ok(result.warnings.length, text)
  }
  assert.equal(
    parseExpenseText('You paid GHS 20. Balance GHS 400. Ref: 12345', options).rows.length,
    0,
  )
})

test('mixed or unsupported currencies and ambiguous dates require correction', () => {
  assert.equal(parseExpenseText('Lunch USD 30', options).rows.length, 0)
  assert.equal(parseExpenseText('Lunch $30', options).rows.length, 0)
  assert.equal(parseExpenseText('2026-02-30 Lunch 30', options).rows.length, 0)
  assert.equal(parseExpenseText('03/04/2026 Lunch 30', options).rows.length, 0)
  assert.equal(parseExpenseText('Last Friday Lunch 30', options).rows.length, 0)
  assert.equal(parseExpenseText('Lunch 30,50', options).rows.length, 0)
  assert.equal(parseExpenseText('Lunch USD 30', { ...options, currency: 'USD' }).rows.length, 1)
})

test('unknown category stays unselected instead of selecting an unrelated category', () => {
  const row = parseExpenseText('Repairs 90', options).rows[0]
  assert.equal(row.categoryId, '')
  assert.ok(
    validateExpenseDrafts([row], { categories }).errors.some(
      (error) => error.field === 'categoryId',
    ),
  )
})

test('CSV and spreadsheet paste support quoted descriptions, quoted line breaks, BOM, and category mapping', () => {
  const csv =
    '\uFEFFDate,Description,Amount,Category\r\n2026-11-04,"Lunch, drinks",30.50,Food\r\n2026-11-03,"Taxi\nride",15,Transport'
  const { rows, warnings } = parseExpenseImport(csv, options)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].description, 'Lunch, drinks')
  assert.equal(rows[1].description, 'Taxi\nride')
  assert.deepEqual(
    rows.map((row) => row.categoryId),
    ['food', 'transport'],
  )
  assert.deepEqual(warnings, [])
  assert.equal(
    parseExpenseImport('Description\tAmount\tDate\nLunch\t20\tYesterday', options).rows[0]
      .transactionDate,
    '2026-11-04',
  )
  assert.equal(parseExpenseImport('Lunch\t20\nTransport\t15', options).rows.length, 2)
})

test('custom CSV columns can be mapped by header name or zero-based index', () => {
  const text = 'What,Money,When\nLunch,25,2026-11-04'
  const initial = parseExpenseImport(text, options)
  assert.deepEqual(initial.headers, ['What', 'Money', 'When'])
  assert.equal(initial.rows.length, 0)
  const { rows } = parseExpenseImport(text, {
    ...options,
    columnMap: { description: 'What', amount: 1, transactionDate: 'When' },
  })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].amount, '25')
  assert.equal(rows[0].transactionDate, '2026-11-04')
  const snake = parseExpenseImport(
    'transaction_date,description,amount,category_id\n2026-11-04,Lunch,20,food',
    options,
  )
  assert.equal(snake.rows[0].categoryId, 'food')
})

test('bad CSV rows report warnings and do not create misleading amounts or dates', () => {
  const { rows, warnings } = parseExpenseImport(
    'Description,Amount,Date,Currency\nLunch,"30,50",2026-11-04,GHS\nTaxi,-20,2026-11-04,GHS\nLunch,20,2026-02-30,GHS\nData,10,2026-11-04,USD\nLunch,20,2026-11-04,GHS,extra',
    options,
  )
  assert.equal(rows.length, 0)
  assert.equal(warnings.length, 5)
  assert.equal(parseExpenseImport('Description,Amount\n"Lunch,20', options).rows.length, 0)
  assert.equal(parseExpenseImport('Description,Amount\n"Lunch"oops,20', options).rows.length, 0)
})

test('validation rejects impossible dates, reused IDs, excessive precision, and income categories', () => {
  const first = draft()
  const { errors } = validateExpenseDrafts(
    [first, { ...first, amount: '3.333', transactionDate: '2026-02-30', categoryId: 'salary' }],
    { categories },
  )
  assert.deepEqual(
    new Set(errors.map((error) => error.field)),
    new Set(['id', 'amount', 'transactionDate', 'categoryId']),
  )
  assert.equal(validateExpenseDrafts([]).errors[0].field, 'rows')
  assert.equal(
    validateExpenseDrafts(Array.from({ length: 101 }, () => draft())).errors[0].field,
    'rows',
  )
  assert.equal(isValidExpenseDate('2024-02-29'), true)
  assert.equal(isValidExpenseDate('2026-02-29'), false)
  assert.equal(localDate(new Date(2026, 10, 5, 23, 59)), '2026-11-05')
})

test('possible duplicates are flagged rather than removed, including duplicates in the incoming batch', () => {
  const first = draft()
  const second = draft()
  const third = draft({ description: 'Dinner' })
  assert.deepEqual(findExpenseDuplicates([first, second, third]), [second.id])
  assert.deepEqual(
    findExpenseDuplicates(
      [first, third],
      [{ amount: 10.1, transaction_date: '2026-11-05', description: ' lunch ', type: 'expense' }],
    ),
    [first.id],
  )
})

test('bounded capture returns at most 100 reviewable entries and reports the remainder', () => {
  const { rows, warnings } = parseExpenseText(
    Array.from({ length: 101 }, () => 'Lunch 20').join('\n'),
    options,
  )
  assert.equal(rows.length, 100)
  assert.ok(warnings.some((warning) => /remainder/.test(warning)))
})
