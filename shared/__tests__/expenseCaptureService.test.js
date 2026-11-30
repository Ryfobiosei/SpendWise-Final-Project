import assert from 'node:assert/strict'
import test from 'node:test'
import { newExpenseDraft } from '../expenseCapture.js'
import { saveExpenseBatch } from '../expenseCaptureService.js'

const account = 'account-a'
const makeDraft = (input = {}) =>
  newExpenseDraft({
    amount: '12.30',
    categoryId: 'food',
    description: 'Lunch',
    transactionDate: '2026-11-05',
    ...input,
  })
function fixture(options = {}) {
  const records = new Map((options.existing || []).map((row) => [row.id, { ...row }]))
  const calls = []
  const client = {
    auth: {
      getUser: async () => ({
        data: { user: { id: options.account || account } },
        error: options.authError || null,
      }),
    },
    rpc: async (name, args) => {
      calls.push(['rpc', name, args])
      return (
        options.rpcResult || {
          data: {
            saved: args.p_rows.length,
            ids: args.p_rows.map((row) => row.id),
            already_saved: false,
          },
        }
      )
    },
    from(table) {
      return {
        select(fields) {
          calls.push(['select', table, fields])
          return {
            eq(key, value) {
              return {
                async in(_field, ids) {
                  if (table === 'categories')
                    return { data: options.categories || [{ id: 'food', type: 'expense' }] }
                  if (table === 'wallets') return { data: options.wallets || [{ id: 'cash' }] }
                  assert.equal(key, 'user_id')
                  assert.equal(value, account)
                  return {
                    data: ids.flatMap((id) =>
                      records.has(id) && records.get(id).user_id === value
                        ? [{ ...records.get(id) }]
                        : [],
                    ),
                  }
                },
              }
            },
          }
        },
        async insert(rows) {
          calls.push(['insert', table, rows])
          if (options.insertError) return { error: options.insertError }
          if (rows.some((row) => records.has(row.id))) return { error: { code: '23505' } }
          for (const row of rows) records.set(row.id, { ...row })
          return { error: options.lostResponse ? { code: 'network' } : null }
        },
      }
    },
  }
  return { client, records, calls }
}

test('batch insert is one atomic statement with exact amounts and user ownership', async () => {
  const { client, records, calls } = fixture()
  const rows = [makeDraft(), makeDraft({ amount: '0.10' })]
  const result = await saveExpenseBatch(client, account, rows)
  assert.equal(result.saved, 2)
  assert.equal(records.size, 2)
  assert.equal(calls.filter(([kind]) => kind === 'insert').length, 1)
  assert.deepEqual(
    [...records.values()].map((row) => row.amount),
    [12.3, 0.1],
  )
  assert.ok([...records.values()].every((row) => row.user_id === account))
})

test('retry after a lost response verifies existing IDs and avoids duplicate entries', async () => {
  const rows = [makeDraft(), makeDraft({ amount: '25' })]
  const { client, records, calls } = fixture({ lostResponse: true })
  await assert.rejects(saveExpenseBatch(client, account, rows), { code: 'SAVE_UNCONFIRMED' })
  const retry = await saveExpenseBatch(client, account, rows)
  assert.equal(records.size, 2)
  assert.equal(retry.alreadySaved, true)
  assert.equal(calls.filter(([kind]) => kind === 'insert').length, 1)
})

test('same ID with changed values is rejected rather than overwriting an existing expense', async () => {
  const { client, records } = fixture()
  const rows = [makeDraft()]
  await saveExpenseBatch(client, account, rows)
  await assert.rejects(saveExpenseBatch(client, account, [{ ...rows[0], amount: '50' }]), {
    code: 'ID_CONFLICT',
  })
  assert.equal(records.get(rows[0].id).amount, 12.3)
})

test('an account switch, a foreign category, or a foreign wallet cannot write records', async () => {
  const changed = fixture({ account: 'account-b' })
  await assert.rejects(saveExpenseBatch(changed.client, account, [makeDraft()]), {
    code: 'AUTH_CHANGED',
  })
  assert.equal(changed.calls.length, 0)
  const category = fixture({ categories: [] })
  await assert.rejects(saveExpenseBatch(category.client, account, [makeDraft()]), {
    code: 'OWNERSHIP',
  })
  const wallet = fixture({ wallets: [] })
  await assert.rejects(
    saveExpenseBatch(wallet.client, account, [makeDraft({ walletId: 'foreign-wallet' })]),
    { code: 'OWNERSHIP' },
  )
  assert.equal(category.records.size, 0)
  assert.equal(wallet.records.size, 0)
})

test('another account’s transaction UUID cannot be treated as an idempotent retry', async () => {
  const row = makeDraft()
  const { client } = fixture({ existing: [{ id: row.id, user_id: 'account-b' }] })
  await assert.rejects(saveExpenseBatch(client, account, [row]), { code: 'SAVE_UNCONFIRMED' })
})

test('same amount, date, and description with distinct IDs are legitimate separate expenses', async () => {
  const { client, records } = fixture()
  await saveExpenseBatch(client, account, [makeDraft(), makeDraft()])
  assert.equal(records.size, 2)
})

test('invalid batches are rejected before any requests', async () => {
  const { client, calls } = fixture()
  await assert.rejects(saveExpenseBatch(client, account, [makeDraft({ amount: '-5' })]), {
    code: 'VALIDATION',
  })
  await assert.rejects(saveExpenseBatch(client, account, []), { code: 'VALIDATION' })
  assert.equal(calls.length, 0)
})

test('epoch-aware saves always use the guarded RPC, preserving wallet and stable identifiers', async () => {
  const { client, calls } = fixture()
  const rows = [makeDraft({ walletId: 'cash' })]
  const result = await saveExpenseBatch(client, account, rows, { epoch: 4 })
  assert.equal(result.saved, 1)
  assert.deepEqual(calls, [
    [
      'rpc',
      'record_expense_batch',
      {
        p_epoch: 4,
        p_rows: [
          {
            id: rows[0].id,
            user_id: account,
            category_id: 'food',
            wallet_id: 'cash',
            type: 'expense',
            amount: 12.3,
            description: 'Lunch',
            transaction_date: '2026-11-05',
          },
        ],
      },
    ],
  ])
})

test('an epoch-aware retry accepts a complete idempotent RPC response with zero new rows', async () => {
  const rows = [makeDraft({ walletId: 'cash' })]
  const { client } = fixture({
    rpcResult: { data: { saved: 0, ids: [rows[0].id], already_saved: true } },
  })
  const result = await saveExpenseBatch(client, account, rows, { epoch: 4 })
  assert.equal(result.saved, 1)
  assert.equal(result.alreadySaved, true)
})

test('stale epochs and missing RPC setup are actionable errors and never fall back to unguarded insertion', async () => {
  const stale = fixture({
    rpcResult: { error: { code: 'P0001', message: 'Financial data was reset; stale epoch.' } },
  })
  await assert.rejects(saveExpenseBatch(stale.client, account, [makeDraft()], { epoch: 0 }), {
    code: 'STALE_DATA',
  })
  const missing = fixture({ rpcResult: { error: { code: 'PGRST202' } } })
  await assert.rejects(saveExpenseBatch(missing.client, account, [makeDraft()], { epoch: 0 }), {
    code: 'SETUP_REQUIRED',
  })
  assert.ok(!stale.calls.some(([kind]) => kind === 'insert'))
  assert.ok(!missing.calls.some(([kind]) => kind === 'insert'))
})

test('offline income uses the same atomic save with matching income categories', async () => {
  const rows = [makeDraft({ type: 'income', categoryId: 'salary', description: 'Payday' })]
  const { client, records } = fixture({ categories: [{ id: 'salary', type: 'income' }] })
  await saveExpenseBatch(client, account, rows)
  assert.equal([...records.values()][0].type, 'income')
  const wrongType = fixture({ categories: [{ id: 'salary', type: 'expense' }] })
  await assert.rejects(saveExpenseBatch(wrongType.client, account, rows), { code: 'OWNERSHIP' })
})
