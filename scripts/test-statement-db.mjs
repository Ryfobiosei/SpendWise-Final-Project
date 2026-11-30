// Isolated PostgreSQL integration check. Pass the absolute path to a temporary
// @electric-sql/pglite installation; this script never connects to Supabase.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import {
  prepareStatement,
  saveStatement,
  validateStatementRows,
} from '../shared/statementImport.js'
import { monthlyStatementPlan } from '../shared/statementMonthly.js'
const runtime = process.argv[2]
const fixturePath = process.argv[3]
const { PGlite } = await import(runtime ? pathToFileURL(runtime).href : '@electric-sql/pglite')
const db = new PGlite()
const read = (file) => readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8')
const initial = await read('20260925130000_initial_spendwise_schema.sql')
const money = await read('20261105130000_wallets_debts_payday.sql')
const table = (sql, name) => {
  const start = sql.search(new RegExp(`create table (?:if not exists )?public\\.${name} \\(`))
  assert.notEqual(start, -1)
  return sql.slice(start, sql.indexOf('\n);', start) + 4)
}
const procedure = (sql, name) => {
  const start = sql.indexOf(`create or replace function ${name}(`)
  assert.notEqual(start, -1)
  return sql.slice(start, sql.indexOf('$function$;', start) + '$function$;'.length)
}
try {
  await db.exec(`create role anon; create role authenticated; create schema auth; create schema spendwise_private;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;`)
  for (const name of ['profiles', 'categories', 'transactions']) await db.exec(table(initial, name))
  await db.exec(
    'alter table public.profiles add column financial_data_epoch bigint not null default 0;',
  )
  // Includes the existing wallet FK and wallet_id column on transactions.
  await db.exec(money.slice(0, money.indexOf('create table if not exists public.debts')))
  await db.exec(procedure(money, 'spendwise_private.lock_financial_account'))
  await db.exec(await read('20261111120000_statement_imports.sql'))
  const owner = '11111111-1111-4111-8111-111111111111'
  const other = '22222222-2222-4222-8222-222222222222'
  const wallet = '33333333-3333-4333-8333-333333333333'
  const bank = '44444444-4444-4444-8444-444444444444'
  const foreignWallet = '55555555-5555-4555-8555-555555555555'
  const category = '66666666-6666-4666-8666-666666666666'
  const foreignCategory = '77777777-7777-4777-8777-777777777777'
  await db.query('insert into auth.users values($1),($2)', [owner, other])
  await db.query('insert into public.profiles(id) values($1),($2)', [owner, other])
  await db.query(
    "insert into public.wallets(id,user_id,name,kind) values($1,$2,'MTN MoMo','momo'),($3,$2,'Bank','bank'),($4,$5,'Other account','bank')",
    [wallet, owner, bank, foreignWallet, other],
  )
  await db.query(
    "insert into public.categories(id,user_id,name,type) values($1,$2,'Food','expense'),($3,$4,'Other food','expense')",
    [category, owner, foreignCategory, other],
  )
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner])
  const row = (overrides = {}) => ({
    importKey: 'ref:mtn-1:1',
    type: 'expense',
    amount: '20.00',
    date: '2026-10-01',
    description: 'Lunch',
    categoryId: category,
    allowSimilar: false,
    ...overrides,
  })
  const ingest = async (rows, account = wallet, epoch = 0, currency = 'GHS') =>
    (
      await db.query('select public.import_statement($1,$2,$3,$4::jsonb) as result', [
        account,
        epoch,
        currency,
        JSON.stringify(rows),
      ])
    ).rows[0].result
  const count = async (table) =>
    Number((await db.query(`select count(*) as n from public.${table}`)).rows[0].n)
  assert.deepEqual(await ingest([row()]), { saved: 1, skipped: 0 })
  assert.deepEqual(await ingest([row()]), { saved: 0, skipped: 1 })
  assert.deepEqual(await ingest([row({ amount: '20' })]), { saved: 0, skipped: 1 })
  assert.equal(await count('transactions'), 1)
  await assert.rejects(ingest([row({ amount: '21.00' })]), /conflicting/)
  await assert.rejects(ingest([row()], foreignWallet), /belonging/)
  await assert.rejects(ingest([row()], wallet, 1), /changed/)
  await assert.rejects(ingest([row()], wallet, 0, 'USD'), /currency/)
  await assert.rejects(
    ingest([row({ importKey: 'bad-category', categoryId: foreignCategory })]),
    /category/,
  )
  await assert.rejects(ingest([row({ importKey: 'similar' })]), /similar/)
  assert.deepEqual(await ingest([row({ importKey: 'distinct', allowSimilar: true })]), {
    saved: 1,
    skipped: 0,
  })
  // Same-day, same-amount purchases within one statement must not block each other.
  assert.deepEqual(
    await ingest([
      row({ importKey: 'a', date: '2026-10-02' }),
      row({ importKey: 'b', date: '2026-10-02' }),
    ]),
    { saved: 2, skipped: 0 },
  )
  // Any later failure rolls back all preceding rows in the batch.
  const before = await count('transactions')
  await assert.rejects(
    ingest([
      row({ importKey: 'atomic-first', date: '2026-10-03' }),
      row({ importKey: 'atomic-fail', date: '2026-10-03', categoryId: foreignCategory }),
    ]),
    /category/,
  )
  assert.equal(await count('transactions'), before)
  const transfer = row({ importKey: 'transfer-out', type: 'transfer_out', amount: '100.00' })
  assert.deepEqual(await ingest([transfer]), { saved: 1, skipped: 0 })
  assert.deepEqual(await ingest([transfer]), { saved: 0, skipped: 1 })
  assert.deepEqual(
    await ingest([row({ importKey: 'transfer-in', type: 'transfer_in', amount: '100.00' })], bank),
    { saved: 1, skipped: 0 },
  )
  assert.equal(await count('transactions'), before)
  assert.equal(await count('wallet_entries'), 2)
  assert.equal(
    Number((await db.query('select sum(amount) as net from public.wallet_entries')).rows[0].net),
    0,
  )
  await assert.rejects(
    ingest([row({ importKey: 'same-transfer', type: 'transfer_out', amount: '100.00' })]),
    /similar transfer/,
  )
  await assert.rejects(ingest([row({ importKey: 'bad-date', date: '2026-02-30' })]), /date/)
  await assert.rejects(ingest([row({ importKey: 'negative', amount: '-1' })]), /Review/)
  await assert.rejects(ingest([row(), row()]), /distinct/)
  // RLS and grants protect the import ledger even when someone bypasses the UI.
  await db.exec(
    'grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated; set role authenticated;',
  )
  assert.equal((await db.query('select * from public.statement_import_rows')).rows.length, 6)
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other])
  assert.equal((await db.query('select * from public.statement_import_rows')).rows.length, 0)
  await assert.rejects(ingest([row()], wallet), /belonging/)
  await assert.rejects(
    db.query(
      "insert into public.statement_import_rows(user_id,wallet_id,import_key,original) values($1,$2,'forged','{}')",
      [other, foreignWallet],
    ),
    /permission denied/,
  )
  await db.exec('reset role;')
  // End-to-end monthly bookkeeping uses the existing atomic import and the
  // same wallet/report/budget functions used by the application.
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner])
  await db.exec(procedure(money, 'public.get_wallet_balances'))
  const reporting = await read('20260925160000_financial_reporting_rpc.sql')
  await db.exec(procedure(reporting, 'public.get_financial_totals'))
  await db.exec(procedure(reporting, 'public.get_monthly_cashflow'))
  await db.exec(await read('20260925150000_budget_spending_rpc.sql'))
  const monthlyWallet = '88888888-8888-4888-8888-888888888888'
  const salaryCategory = '99999999-9999-4999-8999-999999999999'
  await db.query(
    "insert into public.wallets(id,user_id,name,kind,opening_balance) values($1,$2,'Statement monthly test','momo',500)",
    [monthlyWallet, owner],
  )
  await db.query(
    "insert into public.categories(id,user_id,name,type) values($1,$2,'Salary','income')",
    [salaryCategory, owner],
  )
  const monthRows = [
    row({
      importKey: 'month-salary',
      type: 'income',
      amount: '1000.00',
      date: '2026-11-01',
      categoryId: salaryCategory,
    }),
    row({ importKey: 'month-purchase', amount: '100.00', date: '2026-11-02' }),
    row({ importKey: 'month-fee', amount: '2.00', date: '2026-11-02', description: 'Fee' }),
    row({
      importKey: 'month-own-transfer',
      type: 'transfer_out',
      amount: '200.00',
      date: '2026-11-03',
    }),
  ]
  const walletBalance = async () =>
    Number(
      (
        await db.query('select balance from public.get_wallet_balances() where id=$1', [
          monthlyWallet,
        ])
      ).rows[0].balance,
    )
  assert.deepEqual(await ingest(monthRows, monthlyWallet), { saved: 4, skipped: 0 })
  assert.equal(await walletBalance(), 1198)
  let totals = (await db.query("select * from public.get_financial_totals('2026-11-01')")).rows[0]
  assert.equal(Number(totals.month_income), 1000)
  assert.equal(Number(totals.month_expenses), 102)
  assert.deepEqual(await ingest(monthRows, monthlyWallet), { saved: 0, skipped: 4 })
  assert.equal(await walletBalance(), 1198)
  assert.deepEqual(
    await ingest(
      [monthRows[0], row({ importKey: 'month-overlap-new', amount: '50.00', date: '2026-11-04' })],
      monthlyWallet,
    ),
    { saved: 1, skipped: 1 },
  )
  assert.equal(await walletBalance(), 1148)
  totals = (await db.query("select * from public.get_financial_totals('2026-11-01')")).rows[0]
  assert.equal(Number(totals.month_income), 1000)
  assert.equal(Number(totals.month_expenses), 152)
  const budgetRows = (await db.query("select * from public.get_budget_spending('2026-11-01')")).rows
  assert.equal(Number(budgetRows.find((item) => item.category_id === category).spent), 152)
  const flow = (await db.query("select * from public.get_monthly_cashflow('2026-11-01',1)")).rows[0]
  assert.equal(Number(flow.income), 1000)
  assert.equal(Number(flow.expenses), 152)
  await assert.rejects(
    ingest(
      [
        row({ importKey: 'month-roll-back', amount: '40.00', date: '2026-11-05' }),
        row({ importKey: 'month-invalid', date: '2026-11-05', categoryId: foreignCategory }),
      ],
      monthlyWallet,
    ),
    /category/,
  )
  assert.equal(await walletBalance(), 1148)
  if (fixturePath) {
    // Private source stays outside the repository. Category/review choices below
    // are test fixtures only; this database never connects to a real account.
    const source = JSON.parse(await readFile(fixturePath, 'utf8'))
    const realWallet = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    await db.query(
      "insert into public.wallets(id,user_id,name,kind,opening_balance) values($1,$2,'Isolated PDF test','momo',0)",
      [realWallet, owner],
    )
    const testCategories = [
      { id: category, name: 'Test expense', type: 'expense' },
      { id: salaryCategory, name: 'Test income', type: 'income' },
    ]
    const prepare = (transactions) =>
      prepareStatement(
        { ...source, transactions },
        { currency: source.currency, categories: testCategories },
      ).map((item) => ({
        ...item,
        reviewed: true,
        allowSimilar: true,
        categoryId: item.type === 'income' ? salaryCategory : category,
      }))
    const prepared = prepare(source.transactions)
    assert.equal(validateStatementRows(prepared, testCategories), '')
    // Check every possible document boundary, including a fee without its payment.
    for (let cut = 1; cut < prepared.length; cut++) {
      assert.deepEqual(
        prepare(source.transactions.slice(cut)).map((item) => item.importKey),
        prepared.slice(cut).map((item) => item.importKey),
      )
    }
    const client = {
      rpc: async (name, args) => {
        assert.equal(name, 'import_statement')
        return {
          data: await ingest(args.p_rows, args.p_wallet_id, args.p_epoch, args.p_currency),
          error: null,
        }
      },
    }
    const save = (rows) =>
      saveStatement(client, {
        walletId: realWallet,
        epoch: 0,
        currency: source.currency,
        rows,
        categories: testCategories,
      })
    const importHistory = async () =>
      (
        await db.query(
          'select import_key,original from public.statement_import_rows where wallet_id=$1',
          [realWallet],
        )
      ).rows
    const getRealBalance = async () =>
      Number(
        (
          await db.query('select balance from public.get_wallet_balances() where id=$1', [
            realWallet,
          ])
        ).rows[0].balance,
      )
    const walletInfo = { id: realWallet, opening_balance: '0' }
    const beforePlan = monthlyStatementPlan({
      rows: prepared,
      wallet: walletInfo,
      overview: source.overview,
    })
    const baselines = new Map()
    for (const month of new Set(prepared.map((item) => item.date.slice(0, 7)))) {
      baselines.set(
        month,
        (await db.query('select * from public.get_financial_totals($1::date)', [`${month}-01`]))
          .rows[0],
      )
    }
    const firstBatchSize = Math.max(1, Math.ceil(prepared.length / 2))
    const overlapStart = Math.floor((firstBatchSize * 2) / 3)
    assert.deepEqual(await save(prepared.slice(0, firstBatchSize)), {
      saved: firstBatchSize,
      skipped: 0,
    })
    const overlap = prepare(source.transactions.slice(overlapStart))
    assert.deepEqual(await save(overlap), {
      saved: prepared.length - firstBatchSize,
      skipped: firstBatchSize - overlapStart,
    })
    assert.deepEqual(await save(prepared), { saved: 0, skipped: prepared.length })
    assert.deepEqual(await save(prepare(source.transactions)), {
      saved: 0,
      skipped: prepared.length,
    })
    assert.equal((await importHistory()).length, prepared.length)
    assert.equal(await getRealBalance(), beforePlan.projectedClosing)
    const history = (
      await db.query(
        'select *,transaction_date::text as transaction_date from public.transactions where wallet_id=$1',
        [realWallet],
      )
    ).rows
    const movements = (
      await db.query(
        'select *,entry_date::text as entry_date from public.wallet_entries where wallet_id=$1',
        [realWallet],
      )
    ).rows
    const afterPlan = monthlyStatementPlan({
      rows: prepared,
      wallet: walletInfo,
      history,
      movements,
      imports: await importHistory(),
      overview: source.overview,
    })
    assert.equal(afterPlan.newRows, 0)
    assert.equal(afterPlan.duplicates, prepared.length)
    assert.equal(afterPlan.net, 0)
    assert.equal(afterPlan.projectedClosing, beforePlan.projectedClosing)
    assert.equal(afterPlan.difference, beforePlan.difference)
    assert.equal(afterPlan.balanceMismatch, beforePlan.balanceMismatch)
    for (const [month, baseline] of baselines) {
      const totals = (
        await db.query('select * from public.get_financial_totals($1::date)', [`${month}-01`])
      ).rows[0]
      for (const [type, field] of [
        ['income', 'month_income'],
        ['expense', 'month_expenses'],
      ]) {
        const expected = prepared
          .filter((item) => item.type === type && item.date.startsWith(month))
          .reduce((sum, item) => sum + Math.round(Number(item.amount) * 100), 0)
        assert.equal(Math.round((Number(totals[field]) - Number(baseline[field])) * 100), expected)
      }
    }
    const ledgerCount = (await importHistory()).length
    await assert.rejects(
      save([{ ...prepared[0], amount: (Number(prepared[0].amount) + 1).toFixed(2) }]),
      /conflicting/,
    )
    assert.equal((await importHistory()).length, ledgerCount)
    assert.equal(await getRealBalance(), beforePlan.projectedClosing)
    if (process.argv[4]) {
      const nextSource = JSON.parse(await readFile(process.argv[4], 'utf8'))
      assert.equal(nextSource.currency, source.currency)
      const nextRows = prepare(nextSource.transactions)
      const nextPlan = monthlyStatementPlan({
        rows: nextRows,
        wallet: walletInfo,
        history,
        movements,
        imports: await importHistory(),
        overview: nextSource.overview,
      })
      assert.equal(nextPlan.conflicts, 0)
      const startingBalance = await getRealBalance()
      assert.deepEqual(await save(nextRows), {
        saved: nextPlan.newRows,
        skipped: nextPlan.duplicates,
      })
      assert.equal(await getRealBalance(), Math.round((startingBalance + nextPlan.net) * 100) / 100)
      assert.deepEqual(await save(nextRows), { saved: 0, skipped: nextRows.length })
      assert.equal((await importHistory()).length, prepared.length + nextPlan.newRows)
      console.log(
        JSON.stringify({
          consecutiveRealPdfs: {
            existingRows: prepared.length,
            incomingRows: nextRows.length,
            skippedOverlap: nextPlan.duplicates,
            savedNew: nextPlan.newRows,
            newNet: nextPlan.net,
            finalBalance: await getRealBalance(),
            repeatImport: 'unchanged',
          },
        }),
      )
    }
    console.log(
      JSON.stringify({
        realPdf: {
          rows: prepared.length,
          overlapBoundariesChecked: prepared.length - 1,
          repeatImports: 'unchanged',
          monthlyIncomeExpenseReports: 'matched source classifications',
          calculatedClosing: beforePlan.projectedClosing,
          printedClosing: beforePlan.sourceClosing,
          difference: beforePlan.difference,
          balanceMismatchFlagged: beforePlan.balanceMismatch,
        },
      }),
    )
  }
  // Existing reset ordering deletes transactions before wallets; import keys cascade.
  await db.query('delete from public.wallet_entries where user_id=$1', [owner])
  await db.query('delete from public.money_operations where user_id=$1', [owner])
  await db.query('delete from public.transactions where user_id=$1', [owner])
  await db.query('delete from public.wallets where user_id=$1', [owner])
  assert.equal(await count('statement_import_rows'), 0)
  console.log(
    'Statement PostgreSQL integration passed: atomic monthly updates, wallet balances, income/spending reports, budgets, exact/overlap deduplication, ownership, RLS, transfers, currency, reset epoch and reset cascades.',
  )
} catch (error) {
  console.error(error.stack || error.message)
  if (error.internalQuery) console.error(error.internalQuery)
  if (error.actual !== undefined) console.error({ actual: error.actual, expected: error.expected })
  process.exitCode = 1
} finally {
  await db.close()
}
