// Shared web/mobile wallet, debt, and allocation data access. Database RPCs make
// multi-record money movements atomic and enforce owner-scoped references.
import { isValidExpenseDate, localDate, newExpenseDraft } from './expenseCapture.js'

function requireId(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Choose ${label}.`)
  return value
}
function text(value, label, maximum, required = false) {
  const result = String(value ?? '').trim()
  if ((required && !result) || result.length > maximum)
    throw new Error(`${label} must be ${required ? '1' : '0'}–${maximum} characters.`)
  return result
}
function amount(value, { zero = false, signed = false } = {}) {
  const source = String(value ?? (zero ? 0 : '')).trim()
  if (!(signed ? /^-?\d+(?:\.\d{1,2})?$/ : /^\d+(?:\.\d{1,2})?$/).test(source))
    throw new Error('Enter an amount with up to two decimal places.')
  const parsed = Number(source)
  if (
    !Number.isFinite(parsed) ||
    Math.abs(parsed) >= 10_000_000_000 ||
    (!signed && (zero ? parsed < 0 : parsed <= 0))
  )
    throw new Error(
      `Enter ${zero || signed ? 'a valid' : 'a positive'} amount below 10,000,000,000.`,
    )
  return parsed
}
function date(value = localDate()) {
  if (!isValidExpenseDate(value)) throw new Error('Choose a valid date in YYYY-MM-DD format.')
  return value
}
async function identity(client, userId) {
  if (!userId) throw new Error('Sign in to manage your money.')
  const { data, error } = await client.auth.getUser()
  if (error || data?.user?.id !== userId)
    throw new Error('Your account changed or your session expired. Sign in again.')
}
function failure(error) {
  const message = String(error?.message || '')
  if (['PGRST202', 'PGRST204', 'PGRST205', '42883', '42703', '42P01'].includes(error?.code))
    return new Error('Money planning is temporarily unavailable. Please try again later.')
  if (/reset|epoch|stale/i.test(message))
    return new Error('Your financial data was reset. Reload before recording this operation.')
  if (error?.code === '23503' || error?.code === '42501')
    return new Error(
      'A wallet, category, debt, or income entry is no longer available in this account. Reload and try again.',
    )
  if (error?.code === '23505')
    return new Error('This record already exists. Refresh to check the result before trying again.')
  // P0001 messages are deliberately written user-facing by these RPCs.
  if (error?.code === 'P0001' && message.length < 400) return new Error(message)
  return new Error(
    'Could not confirm this operation. Refresh your records before retrying with the same request identifier.',
  )
}
async function rpc(client, userId, name, args) {
  await identity(client, userId)
  const { data, error } = await client.rpc(name, args)
  if (error) throw failure(error)
  return data
}
const requestId = (input) => input.requestId || input.id || newExpenseDraft().id

export async function loadMoneyData(client, userId, { includePlanning = true } = {}) {
  await identity(client, userId)
  const results = await Promise.all([
    client.rpc('get_wallet_balances'),
    includePlanning ? client.rpc('get_debts') : Promise.resolve({ data: [] }),
    includePlanning
      ? client
          .from('payday_plans')
          .select('id,income_transaction_id,allocations,status,created_at', { count: 'exact' })
          .eq('user_id', userId)
          .eq('status', 'active')
          .order('created_at', { ascending: false })
          .limit(1000)
      : Promise.resolve({ data: [], count: 0 }),
    client.from('profiles').select('financial_data_epoch').eq('id', userId).single(),
  ])
  for (const result of results) if (result.error) throw failure(result.error)
  if ((results[2].count || 0) > 1000)
    throw new Error(
      'There are too many active plans to load completely. Complete older plans before creating more.',
    )
  return {
    wallets: results[0].data || [],
    debts: results[1].data || [],
    plans: results[2].data || [],
    epoch: Number(results[3].data?.financial_data_epoch || 0),
  }
}

export async function createWallet(client, userId, input) {
  await identity(client, userId)
  if (!['cash', 'bank', 'momo', 'other'].includes(input.kind))
    throw new Error('Choose cash, bank, Mobile Money, or another wallet type.')
  const record = {
    id: input.id || newExpenseDraft().id,
    user_id: userId,
    name: text(input.name, 'Wallet name', 80, true),
    kind: input.kind,
    opening_balance: amount(input.openingBalance ?? input.opening_balance ?? 0, {
      zero: true,
      signed: true,
    }),
  }
  const { data, error } = await client.from('wallets').insert(record).select().single()
  if (error) throw failure(error)
  return data
}

export async function updateWallet(client, userId, input) {
  await identity(client, userId)
  if (!['cash', 'bank', 'momo', 'other'].includes(input.kind))
    throw new Error('Choose a supported wallet type.')
  // Balance corrections have their own audited RPC. Editing the wallet name
  // must not rewrite its opening balance and change historical totals.
  const { data, error } = await client
    .from('wallets')
    .update({ name: text(input.name, 'Wallet name', 80, true), kind: input.kind })
    .eq('id', requireId(input.id, 'a wallet'))
    .eq('user_id', userId)
    .select()
    .single()
  if (error) throw failure(error)
  return data
}

export async function deleteWallet(client, userId, id) {
  await identity(client, userId)
  const { data, error } = await client
    .from('wallets')
    .delete()
    .eq('id', requireId(id, 'a wallet'))
    .eq('user_id', userId)
    .select('id')
  if (error) throw failure(error)
  if (!data?.length) throw new Error('This wallet was not found in your account.')
}

export async function transferWallets(client, userId, input) {
  const from = requireId(input.fromWalletId, 'the source wallet')
  const to = requireId(input.toWalletId, 'the destination wallet')
  if (from === to) throw new Error('Choose two different wallets.')
  const fee = amount(input.fee ?? 0, { zero: true })
  if (fee > 0) requireId(input.feeCategoryId, 'a category for the transfer fee')
  return rpc(client, userId, 'record_wallet_transfer', {
    p_from_wallet_id: from,
    p_to_wallet_id: to,
    p_amount: amount(input.amount),
    p_date: date(input.date),
    p_fee: fee,
    p_fee_category_id: input.feeCategoryId || null,
    p_request_id: requestId(input),
  })
}

export async function reconcileWallet(client, userId, input) {
  return rpc(client, userId, 'reconcile_wallet', {
    p_wallet_id: requireId(input.walletId, 'a wallet'),
    p_actual_balance: amount(input.actualBalance, { zero: true, signed: true }),
    p_date: date(input.date),
    p_note: text(input.note, 'Note', 500),
    p_request_id: requestId(input),
  })
}

export async function createDebt(client, userId, input) {
  if (!['payable', 'receivable'].includes(input.direction))
    throw new Error('Choose money you owe or money owed to you.')
  return rpc(client, userId, 'create_debt', {
    p_person: text(input.person, 'Person or lender', 120, true),
    p_direction: input.direction,
    p_principal: amount(input.principal),
    p_due_date: input.dueDate ? date(input.dueDate) : null,
    p_notes: text(input.notes, 'Notes', 500),
    p_wallet_id: input.walletId || null,
    p_date: date(input.date),
    p_request_id: requestId(input),
  })
}

export async function recordDebtPayment(client, userId, input) {
  const interest = amount(input.interestAmount ?? 0, { zero: true })
  if (interest > 0) requireId(input.interestCategoryId, 'an interest category')
  return rpc(client, userId, 'record_debt_payment', {
    p_debt_id: requireId(input.debtId, 'a debt'),
    p_wallet_id: requireId(input.walletId, 'a wallet'),
    p_principal: amount(input.principalAmount),
    p_interest: interest,
    p_interest_category_id: input.interestCategoryId || null,
    p_date: date(input.date),
    p_note: text(input.note, 'Note', 500),
    p_request_id: requestId(input),
  })
}

export async function savePaydayPlan(client, userId, input) {
  if (
    !Array.isArray(input.allocations) ||
    !input.allocations.length ||
    input.allocations.length > 50
  )
    throw new Error('Add between 1 and 50 allocations.')
  const allocations = input.allocations
    .map((item) => {
      if (!['bill', 'spending', 'debt', 'savings', 'buffer'].includes(item.kind))
        throw new Error('Choose a supported allocation type.')
      return {
        label: text(item.label, 'Allocation label', 100, true),
        amount: amount(item.amount, { zero: true }),
        kind: item.kind,
        ...(item.debtId ? { debtId: item.debtId } : {}),
        ...(item.goalId ? { goalId: item.goalId } : {}),
      }
    })
    .filter((item) => item.amount > 0)
  if (!allocations.length) throw new Error('Add at least one positive allocation.')
  return rpc(client, userId, 'save_payday_plan', {
    p_income_id: requireId(input.incomeId, 'an income transaction'),
    p_allocations: allocations,
    p_plan_id: input.planId || null,
  })
}

export async function completePaydayPlan(client, userId, id) {
  await identity(client, userId)
  const { data, error } = await client
    .from('payday_plans')
    .update({ status: 'completed' })
    .eq('id', requireId(id, 'a plan'))
    .eq('user_id', userId)
    .select('id')
  if (error) throw failure(error)
  if (!data?.length) throw new Error('This plan was not found in your account.')
}
