const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')

test('native overview calls all three financial reports and handles missing migrations', async () => {
  const calls = []
  const data = {
    get_financial_totals: [{ total_income: '150', total_expenses: '25' }],
    get_monthly_cashflow: [{ month_start: '2026-11-01', income: '150', expenses: '25' }],
    get_largest_expenses: [{ transaction_id: 'expense-1', amount: '25' }],
  }
  const supabase = {
    async rpc(name, args) {
      calls.push({ name, args })
      return { data: data[name], error: data[name] ? null : { code: 'PGRST202' } }
    },
  }
  const file = path.resolve(__dirname, '../src/services/finance.js')
  const source = readFileSync(file, 'utf8')
    .replace(/^import .*\r?\n/gm, '')
    .replace(/^export /gm, '')
  const finance = vm.runInNewContext(
    source + '\n;({ getFinancialTotals, getMonthlyCashflow, getLargestExpenses })',
    { supabase },
    { filename: file },
  )
  assert.equal((await finance.getFinancialTotals('owner', '2026-11')).totalIncome, 150)
  assert.equal((await finance.getMonthlyCashflow('owner', '2026-11', 4))[0].expenses, 25)
  assert.equal((await finance.getLargestExpenses('owner', '2026-11'))[0].id, 'expense-1')
  assert.deepEqual(
    calls.map(({ name }) => name),
    Object.keys(data),
  )
  assert.ok(calls.every(({ args }) => args.p_month_start === '2026-11-01'))
  await assert.rejects(finance.getFinancialTotals('', '2026-11'), /Sign in/)
  assert.equal(calls.length, 3)
  delete data.get_financial_totals
  await assert.rejects(
    finance.getFinancialTotals('owner', '2026-11'),
    /Reports are temporarily unavailable/,
  )
})
