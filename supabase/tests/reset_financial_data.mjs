// Isolated PostgreSQL integration check; never connects to a Supabase project.
// Pass the absolute path to an installed @electric-sql/pglite/dist/index.js.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const { PGlite } = await import(
  process.argv[2] ? pathToFileURL(process.argv[2]).href : '@electric-sql/pglite'
)
const db = new PGlite()
const accountA = '00000000-0000-0000-0000-000000000001'
const accountB = '00000000-0000-0000-0000-000000000002'

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql as
      $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
    create function auth.role() returns text language sql as
      $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role' $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
  `)
  for (const filename of [
    '20260925130000_initial_spendwise_schema.sql',
    '20260926180000_welcome_email_deliveries.sql',
    '20261002120000_savings_goals_weekly_email.sql',
    '20261011170000_money_habits.sql',
    '20261101120000_reset_financial_data.sql',
    '20261105120000_expense_capture.sql',
    '20261105130000_wallets_debts_payday.sql',
    '20261105140000_financial_insight_feedback.sql',
  ])
    await db.exec(await readFile(new URL(`../migrations/${filename}`, import.meta.url), 'utf8'))

  for (const id of [accountA, accountB]) {
    await db.query('insert into auth.users (id) values ($1)', [id])
    await db.query(
      "update public.profiles set full_name = 'Keep my name', currency = 'USD', onboarding_completed = true where id = $1",
      [id],
    )
    const {
      rows: [category],
    } = await db.query(
      "insert into public.categories (user_id, name, type) values ($1, 'Custom', 'expense') returning id",
      [id],
    )
    await db.query(
      "insert into public.transactions (user_id, category_id, type, amount) values ($1, $2, 'expense', 75)",
      [id, category.id],
    )
    await db.query(
      "insert into public.budgets (user_id, category_id, amount, budget_month) values ($1, $2, 100, '2026-11-01')",
      [id, category.id],
    )
    const {
      rows: [goal],
    } = await db.query(
      "insert into public.savings_goals (user_id, name, target_amount, saved_amount) values ($1, 'Laptop', 2000, 200) returning id",
      [id],
    )
    await db.query(
      "insert into public.savings_movements (user_id, goal_id, direction, amount) values ($1, $2, 'contribution', 200)",
      [id, goal.id],
    )
    await db.query(
      "insert into public.recurring_templates (user_id, category_id, type, amount, description, frequency, next_due_date) values ($1, $2, 'expense', 20, 'Subscription', 'monthly', '2026-11-01')",
      [id, category.id],
    )
    await db.query(
      "insert into public.weekly_summary_email_deliveries (user_id, week_start) values ($1, '2026-10-26')",
      [id],
    )
    await db.query('insert into public.welcome_email_deliveries (user_id) values ($1)', [id])
  }

  // Exercise real money RPCs before reset, including retries, exact balances,
  // and cross-account rejection. All records live only in this isolated DB.
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ sub: accountA, role: 'authenticated' }),
  ])
  const walletA = (
    await db.query(
      "insert into public.wallets(user_id,name,kind,opening_balance) values($1,'Cash','cash',100) returning id",
      [accountA],
    )
  ).rows[0].id
  const walletB = (
    await db.query(
      "insert into public.wallets(user_id,name,kind,opening_balance) values($1,'Bank','bank',0) returning id",
      [accountA],
    )
  ).rows[0].id
  const foreignWallet = (
    await db.query(
      "insert into public.wallets(user_id,name,kind,opening_balance) values($1,'Private','cash',10) returning id",
      [accountB],
    )
  ).rows[0].id
  const category = (
    await db.query("select id from public.categories where user_id=$1 and type='expense' limit 1", [
      accountA,
    ])
  ).rows[0].id
  const requestId = '00000000-0000-0000-0000-000000000100'
  const transfer = [walletA, walletB, category, requestId]
  await db.query("select public.record_wallet_transfer($1,$2,25,'2026-11-06',1,$3,$4)", transfer)
  await db.query("select public.record_wallet_transfer($1,$2,25,'2026-11-06',1,$3,$4)", transfer)
  const balances = (await db.query('select * from public.get_wallet_balances()')).rows
  assert.equal(Number(balances.find((row) => row.id === walletA).balance), 74)
  assert.equal(Number(balances.find((row) => row.id === walletB).balance), 25)
  await assert.rejects(
    db.query(
      "select public.record_wallet_transfer($1,$2,5,'2026-11-06',0,null,gen_random_uuid())",
      [walletA, foreignWallet],
    ),
    /belonging to your account/,
  )
  const debt = (
    await db.query(
      "select public.create_debt('Test lender','payable',50,null,'',$1,'2026-11-06',gen_random_uuid()) as id",
      [walletA],
    )
  ).rows[0].id
  await db.query(
    "select public.record_debt_payment($1,$2,10,2,$3,'2026-11-06','',gen_random_uuid())",
    [debt, walletA, category],
  )
  assert.equal(
    Number(
      (await db.query('select outstanding from public.get_debts() where id=$1', [debt])).rows[0]
        .outstanding,
    ),
    40,
  )
  await assert.rejects(
    db.query(
      "select public.record_debt_payment($1,$2,41,0,null,'2026-11-06','',gen_random_uuid())",
      [debt, walletA],
    ),
    /exceeds/,
  )
  const batch = JSON.stringify([
    {
      id: '00000000-0000-0000-0000-000000000101',
      user_id: accountA,
      category_id: category,
      wallet_id: walletA,
      type: 'expense',
      amount: 3.25,
      description: 'Test batch',
      transaction_date: '2026-11-06',
    },
  ])
  assert.equal(
    (await db.query('select public.record_expense_batch($1::jsonb,0) as result', [batch])).rows[0]
      .result.saved,
    1,
  )
  assert.equal(
    (await db.query('select public.record_expense_batch($1::jsonb,0) as result', [batch])).rows[0]
      .result.saved,
    0,
  )
  const financialTables = [
    'transactions',
    'budgets',
    'savings_goals',
    'savings_movements',
    'recurring_templates',
    'categories',
    'weekly_summary_email_deliveries',
    'wallets',
    'wallet_entries',
    'debts',
    'debt_payments',
    'money_operations',
    'payday_plans',
    'expense_capture_drafts',
    'financial_insight_feedback',
  ]
  async function snapshot(id) {
    const result = {}
    for (const table of financialTables)
      result[table] = (
        await db.query(`select * from public.${table} where user_id = $1 order by created_at`, [id])
      ).rows
    result.profile = (await db.query('select * from public.profiles where id = $1', [id])).rows
    return result
  }
  const beforeA = await snapshot(accountA)
  const beforeB = await snapshot(accountB)

  // Browser and anonymous roles cannot bypass password verification via the RPC.
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`set role ${role}`)
    await assert.rejects(
      db.query('select public.reset_spendwise_data($1)', [accountA]),
      (error) => error.code === '42501',
    )
    await db.exec('reset role')
  }
  // Even the database owner must carry the service-role claim.
  await assert.rejects(
    db.query('select public.reset_spendwise_data($1)', [accountA]),
    (error) => error.code === '42501',
  )
  assert.deepEqual(await snapshot(accountA), beforeA)

  await db.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ role: 'service_role' }),
  ])
  // Fail after the DELETEs, while recreating categories, to exercise rollback.
  await db.exec(`
    create function public.fail_reset_fixture() returns trigger language plpgsql as $$
    begin
      if new.user_id = '${accountA}' and new.name = 'Food' then raise exception 'Simulated reset failure'; end if;
      return new;
    end; $$;
    create trigger fail_reset_fixture before insert on public.categories for each row execute function public.fail_reset_fixture();
  `)
  await db.exec('set role service_role')
  await assert.rejects(
    db.query('select public.reset_spendwise_data($1)', [accountA]),
    /Simulated reset failure/,
  )
  await db.exec('reset role')
  assert.deepEqual(
    await snapshot(accountA),
    beforeA,
    'Failed resets must restore every deleted record',
  )
  assert.deepEqual(await snapshot(accountB), beforeB)
  await db.exec(
    'drop trigger fail_reset_fixture on public.categories; drop function public.fail_reset_fixture();',
  )

  await db.exec('set role service_role')
  await db.query('select public.reset_spendwise_data($1)', [accountA])
  await db.exec('reset role')
  const afterA = await snapshot(accountA)
  for (const table of financialTables.filter((name) => name !== 'categories'))
    assert.equal(afterA[table].length, 0, `${table} cleared`)
  assert.deepEqual(
    afterA.categories.map(({ name, type }) => [name, type]).sort(),
    [
      ['Food', 'expense'],
      ['Transport', 'expense'],
      ['Bills', 'expense'],
      ['Salary', 'income'],
      ['Other Income', 'income'],
    ].sort(),
  )
  assert.equal(afterA.profile[0].full_name, 'Keep my name')
  assert.equal(afterA.profile[0].currency, 'USD')
  assert.equal(afterA.profile[0].onboarding_completed, false)
  assert.deepEqual(
    await snapshot(accountB),
    beforeB,
    'Another account must remain byte-for-byte unchanged',
  )
  assert.equal((await db.query('select count(*)::int as count from auth.users')).rows[0].count, 2)
  assert.equal(
    (await db.query('select count(*)::int as count from public.welcome_email_deliveries')).rows[0]
      .count,
    2,
  )
  console.log(
    'PASS: RPC access restrictions, transactional rollback, complete reset, starter categories, preserved account settings, and isolation between two accounts.',
  )
} finally {
  await db.close()
}
