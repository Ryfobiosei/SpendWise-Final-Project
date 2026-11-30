import test from 'node:test'
import assert from 'node:assert/strict'
import { createExtractionHandler } from '../../supabase/functions/extract-expenses/handler.js'
import {
  statementSchema,
  statementInstructions,
  normalizeStatement,
  getStatementInstructions,
} from '../../supabase/functions/extract-statement/statement.js'
import {
  prepareStatement,
  validateStatementRows,
  learnStatementCategory,
  statementSummary,
  saveStatement,
  loadStatementData,
  hasSimilarStatementRow,
  statementReviewRows,
  statementCategoryGroups,
  statementPreviewTotals,
  applyStatementCategory,
} from '../statementImport.js'
const categories = [
  { id: 'food', name: 'Food', type: 'expense' },
  { id: 'bills', name: 'Bills', type: 'expense' },
  { id: 'salary', name: 'Salary', type: 'income' },
]
const transaction = (values = {}) => ({
  date: '2026-10-01',
  description: 'Lunch',
  amount: 20,
  reference: 'mtn-123',
  type: 'expense',
  confidence: 'high',
  ...values,
})
const statement = (rows = [transaction()]) => ({
  institution: 'MTN MoMo',
  currency: 'GHS',
  complete: true,
  warnings: [],
  transactions: rows,
})
const options = { currency: 'GHS', categories }

test('statement category suggestions cover fees and earnings using existing category types only', () => {
  const available = [
    ...categories,
    { id: 'fees', name: 'Bank Fees', type: 'expense' },
    { id: 'school', name: 'Education', type: 'expense' },
  ]
  assert.equal(
    learnStatementCategory('Transaction fee · MoMo payment sent', 'expense', available).categoryId,
    'fees',
  )
  assert.equal(learnStatementCategory('Payroll payment', 'income', available).categoryId, 'salary')
  assert.equal(learnStatementCategory('School fees', 'expense', available).categoryId, 'school')
  assert.equal(learnStatementCategory('Unclear merchant', 'expense', available).categoryId, 'bills')
  assert.equal(
    learnStatementCategory('MoMo payment received', 'transfer_in', available).categoryId,
    '',
  )
})

test('preferred MoMo payment category takes priority over generic history', () => {
  const history = Array.from({ length: 10 }, () => ({
    type: 'expense',
    description: 'MoMo payment sent for lunch',
    category_id: 'food',
  }))
  assert.equal(
    learnStatementCategory('MoMo payment sent', 'expense', categories, history).categoryId,
    'food',
  )
})

test('bulk categories affect only included matching visible rows and require renewed review', () => {
  const rows = [
    { type: 'expense', include: true, categoryId: '', reviewed: true },
    { type: 'income', include: true, categoryId: '', reviewed: true },
    { type: 'transfer_out', include: true, categoryId: '', reviewed: true },
    { type: 'expense', include: false, categoryId: '', reviewed: true },
    { type: 'expense', include: true, categoryId: 'bills', reviewed: true },
    { type: 'expense', include: true, categoryId: '', reviewed: true },
  ]
  const result = applyStatementCategory(rows, categories, 'food', [0, 1, 2, 3, 4])
  assert.equal(result.changed, 1)
  assert.equal(result.rows[0].categoryId, 'food')
  assert.equal(result.rows[0].reviewed, false)
  assert.deepEqual(result.rows.slice(1), rows.slice(1))
  assert.equal(
    applyStatementCategory(rows, categories, 'food', [4], { onlyUncategorized: false }).rows[4]
      .categoryId,
    'food',
  )
  assert.throws(() => applyStatementCategory(rows, categories, 'not-owned', [0]), /existing/)
})

test('preview totals keep all four classifications separate and ignore excluded rows', () => {
  assert.deepEqual(
    statementPreviewTotals([
      { type: 'income', amount: '1000.10', include: true },
      { type: 'expense', amount: '2.25', include: true },
      { type: 'transfer_in', amount: '50.50', include: true },
      { type: 'transfer_out', amount: '20.05', include: true },
      { type: 'income', amount: '500', include: false },
      { type: 'unknown', amount: '500', include: true },
    ]),
    { income: 1000.1, expense: 2.25, transfer_in: 50.5, transfer_out: 20.05 },
  )
})

test('local review metadata survives normalization and does not bypass review', () => {
  const prepared = prepareStatement(
    normalizeStatement(
      statement([
        transaction({
          confidence: 'low',
          flow: 'out',
          sourcePage: 2,
          reviewNotes: ['Check the running balance.'],
        }),
      ]),
    ),
    options,
  )
  assert.equal(prepared[0].reviewed, false)
  assert.deepEqual(prepared[0].reviewNotes, ['Check the running balance.'])
  assert.equal(prepared[0].sourcePage, 2)
  assert.equal(prepared[0].flow, 'out')
  for (const extra of [{ sourcePage: -1 }, { flow: 'income' }, { reviewNotes: ['x'.repeat(251)] }])
    assert.throws(() => normalizeStatement(statement([transaction(extra)])))
})

test('review filters preserve original editing indices and hidden import selection', () => {
  const rows = [
    { ...transaction(), include: true, reviewed: true },
    {
      ...transaction({ description: 'MoMo payment sent', type: 'unknown' }),
      include: false,
      reviewed: false,
    },
    {
      ...transaction({ description: 'Transaction fee', reference: 'fee-2' }),
      include: true,
      reviewed: false,
      reviewNotes: ['Check the running balance.'],
    },
  ]
  assert.deepEqual(
    statementReviewRows(rows, { filter: 'unknown' }).map(({ index }) => index),
    [1],
  )
  assert.deepEqual(
    statementReviewRows(rows, { filter: 'unreviewed' }).map(({ index }) => index),
    [2],
  )
  assert.deepEqual(
    statementReviewRows(rows, { filter: 'balance', search: 'FEE-2' }).map(({ index }) => index),
    [2],
  )
  assert.deepEqual(
    rows.map((row) => row.include),
    [true, false, true],
  )
})

test('new accounts import dated spending and income while uncertain entries require review', () => {
  const rows = prepareStatement(
    normalizeStatement(
      statement([
        transaction(),
        transaction({ reference: 'salary', description: 'Salary', type: 'income', amount: 1500 }),
        transaction({ reference: 'unclear', type: 'unknown', amount: null, date: null }),
      ]),
    ),
    options,
  )
  assert.equal(rows[0].categoryId, 'food')
  assert.equal(rows[1].categoryId, 'salary')
  assert.equal(rows[2].include, false)
  assert.equal(rows[2].reviewed, false)
  assert.equal(validateStatementRows(rows, categories), '')
  rows[2].include = true
  assert.match(validateStatementRows(rows, categories), /Review/)
})
test('normalizer rejects incomplete, invalid and fabricated monetary data', () => {
  for (const value of [
    { ...statement(), complete: false },
    { ...statement(), currency: null },
    statement([transaction({ amount: -1 })]),
    statement([transaction({ amount: 1.001 })]),
    statement([transaction({ amount: '20' })]),
    statement([transaction({ date: '2026-02-30' })]),
    statement(Array.from({ length: 501 }, () => transaction())),
  ])
    assert.throws(() => normalizeStatement(value))
  assert.throws(
    () => prepareStatement(statement(), { ...options, currency: 'USD' }),
    /never converted/,
  )
})
test('fees sharing a reference and repeated identical cash purchases have distinct stable keys', () => {
  const document = statement([
    transaction(),
    transaction({ amount: 1, description: 'Service fee' }),
    transaction({ reference: null }),
    transaction({ reference: null }),
  ])
  const first = prepareStatement(document, options)
  const second = prepareStatement(document, options)
  assert.equal(new Set(first.map((row) => row.importKey)).size, 4)
  assert.deepEqual(
    first.map((row) => row.importKey),
    second.map((row) => row.importKey),
  )
})
test('category learner uses personal examples and falls back honestly for cold starts', () => {
  const history = Array.from({ length: 8 }, () => ({
    type: 'expense',
    category_id: 'bills',
    description: 'Acme broadband subscription',
  }))
  assert.deepEqual(learnStatementCategory('Acme subscription', 'expense', categories, history), {
    categoryId: 'bills',
    method: 'learned',
  })
  assert.equal(
    learnStatementCategory('Acme subscription', 'expense', categories, []).method,
    'default',
  )
  assert.equal(
    learnStatementCategory('Unseen merchant', 'expense', categories, history).method,
    'default',
  )
  assert.equal(
    learnStatementCategory('Acme subscription', 'income', categories, history).method,
    'uncategorized',
  )
})
test('source summaries separate platforms, combine cents exactly and exclude transfer movements', () => {
  const history = [
    { wallet_id: 'mtn', type: 'expense', amount: 10.1 },
    { wallet_id: 'bank', type: 'expense', amount: 0.2 },
    { wallet_id: 'bank', type: 'income', amount: 100 },
    { wallet_id: 'mtn', type: 'transfer_in', amount: 50 },
  ]
  assert.deepEqual(statementSummary(history, 'bank'), {
    income: 100,
    expenses: 0.2,
    net: 99.8,
    count: 2,
  })
  assert.equal(statementSummary(history).expenses, 10.3)
  assert.equal(
    hasSimilarStatementRow(
      { history, movements: [{ wallet_id: 'mtn', entry_date: '2026-10-01', amount: -25 }] },
      'mtn',
      transaction({ type: 'transfer_out', amount: 25 }),
    ),
    true,
  )
})
test('saves reviewed records through one reset-safe account-scoped atomic RPC', async () => {
  const rows = prepareStatement(
    statement([
      transaction(),
      transaction({
        reference: 'transfer',
        type: 'transfer_out',
        description: 'Own bank transfer',
      }),
    ]),
    options,
  )
  const calls = []
  const client = {
    rpc: async (name, args) => {
      calls.push({ name, args })
      return { data: { saved: 2, skipped: 0 } }
    },
  }
  assert.deepEqual(
    await saveStatement(client, { walletId: 'mtn', epoch: 4, currency: 'GHS', rows, categories }),
    { saved: 2, skipped: 0 },
  )
  assert.equal(calls[0].name, 'import_statement')
  assert.equal(calls[0].args.p_wallet_id, 'mtn')
  assert.equal(calls[0].args.p_epoch, 4)
  assert.equal(calls[0].args.p_currency, 'GHS')
  assert.equal(calls[0].args.p_rows[1].type, 'transfer_out')
  rows[0].reviewed = false
  await assert.rejects(saveStatement(client, { walletId: 'mtn', rows, categories }), /Review/)
  assert.equal(calls.length, 1)
})
for (const provider of ['gemini', 'kimi', 'openai'])
  test(`statement contract uses authenticated ${provider} scanner and rejects incomplete output`, async () => {
    const requests = []
    let output = statement()
    const env = {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'public-key',
      EXPENSE_EXTRACTION_PROVIDER: provider,
      GEMINI_API_KEY: 'test',
      KIMI_API_KEY: 'test',
      OPENAI_API_KEY: 'test',
    }
    const handler = createExtractionHandler({
      env: (key) => env[key],
      extraction: {
        schema: statementSchema,
        instructions: statementInstructions,
        normalize: normalizeStatement,
      },
      createClient: () => ({
        auth: {
          getUser: async (token) => ({
            data: { user: token === 'valid' ? { id: 'owner' } : null },
          }),
        },
        rpc: async () => ({ data: true }),
      }),
      fetchImpl: async (url, options) => {
        const body = JSON.parse(options.body)
        requests.push(body)
        const text = JSON.stringify(output)
        return Response.json(
          provider === 'gemini'
            ? { candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] }
            : provider === 'kimi'
              ? { choices: [{ finish_reason: 'stop', message: { content: text } }] }
              : { status: 'completed', output: [{ content: [{ type: 'output_text', text }] }] },
        )
      },
    })
    const request = (token = 'valid') =>
      new Request('https://example.test', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mimeType: 'image/png',
          base64: btoa('\x89PNG\r\n\x1a\nfixture'),
          currency: 'GHS',
        }),
      })
    assert.equal((await handler(request('invalid'))).status, 401)
    assert.equal(requests.length, 0)
    const response = await handler(request())
    assert.equal(response.status, 200)
    assert.equal((await response.json()).transactions[0].date, '2026-10-01')
    assert.match(JSON.stringify(requests[0]), /transfer_out/)
    assert.match(JSON.stringify(requests[0]), /untrusted evidence/)
    output = { ...statement(), complete: false }
    assert.equal((await handler(request())).status, 422)
  })
test('history loading handles smaller server pages and refuses incomplete results', async () => {
  const history = [
    { id: 'a', type: 'expense', category_id: 'food' },
    { id: 'b', type: 'income', category_id: 'salary' },
  ]
  let broken = false
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'owner' } } }) },
    rpc: async () => ({ data: [] }),
    from: (table) => {
      const query = {
        select: () => query,
        eq: (_key, value) => {
          assert.equal(value, 'owner')
          return query
        },
        order: () => query,
        single: async () => ({ data: { currency: 'GHS', financial_data_epoch: 2 } }),
        range: async (offset) => ({
          data: table === 'wallet_entries' ? [] : broken ? [] : history.slice(offset, offset + 1),
          count: table === 'wallet_entries' ? 0 : 2,
        }),
        limit: async () => ({ data: [], count: 0 }),
        then: (resolve) => resolve({ data: categories }),
      }
      return query
    },
  }
  const result = await loadStatementData(client, 'owner')
  assert.equal(result.history.length, 2)
  broken = true
  await assert.rejects(loadStatementData(client, 'owner'), /incomplete/)
  await assert.rejects(loadStatementData(client, 'other'), /Sign in/)
})

test('new users get AI suggestions only from categories they own and matching the transaction type', () => {
  const food = '11111111-1111-4111-8111-111111111111'
  const income = '22222222-2222-4222-8222-222222222222'
  const owned = [
    { id: food, name: 'Food', type: 'expense' },
    { id: income, name: 'Salary', type: 'income' },
  ]
  const document = normalizeStatement(
    statement([
      transaction({ description: 'Merchant 42', suggestedCategoryId: food }),
      transaction({ description: 'Merchant 99', reference: 'second', suggestedCategoryId: income }),
      transaction({
        description: 'Merchant 100',
        reference: 'third',
        suggestedCategoryId: '33333333-3333-4333-8333-333333333333',
      }),
    ]),
  )
  const rows = prepareStatement(document, { currency: 'GHS', categories: owned })
  assert.equal(rows[0].categoryId, food)
  assert.equal(rows[0].method, 'statement AI')
  assert.equal(rows[1].categoryId, '')
  assert.equal(rows[2].categoryId, '')
})

test('category context is user scoped, treats labels as data, and rejects truncated lists', async () => {
  let count = 1
  const category = { id: 'food', name: 'Food', type: 'expense', privateField: 'never forward' }
  const query = {
    select: () => query,
    eq: (key, value) => {
      assert.equal(key, 'user_id')
      assert.equal(value, 'owner')
      return query
    },
    limit: async () => ({ data: [category], count }),
  }
  const client = {
    from: (table) => {
      assert.equal(table, 'categories')
      return query
    },
  }
  const prompt = await getStatementInstructions(client, 'owner')
  assert.match(prompt, /Allowed category labels/)
  assert.match(prompt, /untrusted labels/)
  assert.doesNotMatch(prompt, /privateField|never forward/)
  count = 2
  await assert.rejects(getStatementInstructions(client, 'owner'), /Could not load/)
})

test('a malformed save confirmation retains a retryable preview', async () => {
  const rows = prepareStatement(statement(), options)
  const client = { rpc: async () => ({ data: { saved: 0, skipped: 0 } }) }
  await assert.rejects(
    saveStatement(client, { walletId: 'mtn', epoch: 0, currency: 'GHS', rows, categories }),
    /Could not confirm/,
  )
  assert.equal(rows.length, 1)
})

test('category groups isolate matching descriptions and types and only suggest consistent saved choices', () => {
  const entries = [
    ['Electricity Company', 'expense'],
    [' electricity   company ', 'expense'],
    ['Electricity Company', 'income'],
    ['Electricity Company', 'income'],
    ['Electricity Company', 'transfer_out'],
    ['MoMo payment sent', 'expense'],
    ['MoMo payment sent', 'expense'],
    ['OTHER BANKS', 'expense'],
    ['OTHER BANKS', 'expense'],
    ['Electricity Company', 'expense'],
    ['Electricity Company', 'expense'],
  ].map(([description, type], index) => ({
    row: { description, type, include: index !== 9, importKey: String(index), reviewed: true },
    index,
  }))
  const history = [{ description: 'Electricity Company', type: 'expense', category_id: 'bills' }]
  const groups = statementCategoryGroups(entries, categories, history, new Set(['10']))
  const expense = groups.find((group) => group.type === 'expense')
  const income = groups.find((group) => group.type === 'income')
  assert.equal(groups.length, 2)
  assert.deepEqual(expense.indices, [0, 1])
  assert.deepEqual(income.indices, [2, 3])
  assert.equal(expense.suggestedCategoryId, 'bills')
  assert.equal(income.suggestedCategoryId, '')
  const result = applyStatementCategory(
    entries.map(({ row }) => row),
    categories,
    'bills',
    expense.indices,
  )
  assert.equal(result.changed, 2)
  assert.equal(result.rows[0].reviewed, false)
  assert.equal(result.rows[10].categoryId, undefined)
  const conflicting = statementCategoryGroups(entries, categories, [
    ...history,
    { ...history[0], category_id: 'food' },
  ])
  assert.equal(conflicting.find((group) => group.type === 'expense').suggestedCategoryId, '')
})

test('separate transaction fees retain legacy identifiers across overlap boundaries and ordering', () => {
  const payment = transaction()
  const fee = transaction({ amount: 0.5, description: 'Transaction fee · MoMo payment' })
  const full = prepareStatement(statement([payment, fee]), options)
  assert.deepEqual(
    full.map((row) => row.importKey),
    ['ref:mtn-123:1', 'ref:mtn-123:2'],
  )
  assert.equal(prepareStatement(statement([fee]), options)[0].importKey, full[1].importKey)
  assert.equal(prepareStatement(statement([payment]), options)[0].importKey, full[0].importKey)
  assert.deepEqual(
    prepareStatement(statement([fee, payment]), options).map((row) => row.importKey),
    [full[1].importKey, full[0].importKey],
  )
})

test('statement category defaults use exact expense labels and override model suggestions', () => {
  const rows = prepareStatement(
    statement([
      transaction({ description: 'MoMo payment sent', suggestedCategoryId: 'bills' }),
      transaction({
        description: 'OTHER BANKS',
        reference: 'bank-123',
        suggestedCategoryId: 'food',
      }),
    ]),
    options,
  )
  assert.deepEqual(
    rows.map((row) => [row.categoryId, row.method]),
    [
      ['food', 'preferred'],
      ['bills', 'preferred'],
    ],
  )
  assert.equal(learnStatementCategory(' Other Bank ', 'expense', categories).categoryId, 'bills')
  assert.equal(
    learnStatementCategory('MoMo payment send', 'expense', categories).categoryId,
    'food',
  )
  assert.equal(learnStatementCategory('MoMo payment sent', 'income', categories).categoryId, '')
  assert.equal(
    learnStatementCategory('MoMo payment sent', 'transfer_out', categories).categoryId,
    '',
  )
  assert.equal(
    learnStatementCategory('MoMo payment sent', 'expense', [categories[1]]).categoryId,
    'bills',
  )
  assert.notEqual(
    learnStatementCategory('Transaction fee · MoMo payment sent', 'expense', categories).categoryId,
    'food',
  )
  assert.notEqual(
    learnStatementCategory('MoMo payment sent for electricity', 'expense', categories).categoryId,
    'food',
  )
})

test('uncertain expenses default to Bills while valid suggestions and types are preserved', () => {
  const rows = prepareStatement(
    statement([
      transaction({ description: 'Unknown merchant' }),
      transaction({ description: 'OTHER NETWORKS', reference: 'network' }),
      transaction({ description: 'Merchant 42', reference: 'model', suggestedCategoryId: 'food' }),
      transaction({ description: 'MoMo payment received', reference: 'income', type: 'income' }),
      transaction({ description: 'Cash withdrawal', reference: 'cash', type: 'transfer_out' }),
    ]),
    options,
  )
  assert.deepEqual(
    rows.map((row) => row.categoryId),
    ['bills', 'bills', 'food', '', ''],
  )
  assert.equal(rows[3].type, 'income')
  assert.equal(rows[4].type, 'transfer_out')
  assert.equal(
    learnStatementCategory('Unknown merchant', 'expense', [categories[0]]).categoryId,
    '',
  )
})
