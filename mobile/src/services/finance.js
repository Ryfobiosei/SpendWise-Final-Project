import { supabase } from '../lib/supabase'

const PAGE_SIZE = 50
const requireUser = (userId) => {
  if (!userId) throw new Error('Sign in to access your finances.')
}
const monthStart = (month) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) throw new Error('Choose a valid month.')
  return `${month}-01`
}
const amountValue = (value, label = 'amount') => {
  const text = String(value ?? '').trim()
  const amount = Number(text)
  if (
    !/^\d+(?:\.\d{1,2})?$/.test(text) ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount >= 10_000_000_000
  ) {
    throw new Error(`Enter a ${label} greater than zero with up to two decimal places.`)
  }
  return Number(amount.toFixed(2))
}
const raise = (error, fallback) => {
  if (error?.code === '23505') throw new Error('That item already exists.')
  if (error?.code === '23503')
    throw new Error('Choose a category belonging to your account with the matching type.')
  if (error?.code === '42501')
    throw new Error(
      'This action is unavailable. Sign in again and retry. If it continues, contact support.',
    )
  if (error?.code === 'PGRST202')
    throw new Error('Reports are temporarily unavailable. Please try again later.')
  throw new Error(fallback || error?.message || 'Something went wrong.')
}

export function profilePayload(input) {
  const fullName = String(input?.fullName ?? '').trim()
  const currency = String(input?.currency ?? '')
  if (!fullName || fullName.length > 80)
    throw new Error('Enter your name using 1 to 80 characters.')
  if (!['GHS', 'USD', 'EUR', 'GBP'].includes(currency))
    throw new Error('Choose a supported display currency.')
  return { full_name: fullName, currency }
}

export async function updateProfile(userId, input) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('profiles')
    .update(profilePayload(input))
    .eq('id', userId)
    .select('full_name,currency,onboarding_completed')
    .maybeSingle()
  if (error) raise(error, 'Could not save your profile.')
  if (!data) throw new Error('Your profile was not found. Sign out and back in, then try again.')
  return data
}

export async function listCategories(userId) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('categories')
    .select('id,user_id,name,type,created_at,updated_at')
    .eq('user_id', userId)
    .order('type')
    .order('name')
  if (error) raise(error, 'Could not load categories.')
  return data || []
}

export async function createCategory(userId, input) {
  requireUser(userId)
  const name = input?.name?.trim()
  if (!name || name.length > 60 || !['expense', 'income'].includes(input.type))
    throw new Error('Enter a category name up to 60 characters and choose a type.')
  const { data, error } = await supabase
    .from('categories')
    .insert({ user_id: userId, name, type: input.type })
    .select('id')
    .single()
  if (error) raise(error, 'Could not create the category.')
  return data
}
export async function updateCategory(userId, id, input) {
  requireUser(userId)
  const name = input?.name?.trim()
  if (!id || !name || name.length > 60 || !['expense', 'income'].includes(input.type))
    throw new Error('Enter a category name up to 60 characters and choose a type.')
  const { data, error } = await supabase
    .from('categories')
    .update({ name, type: input.type })
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .single()
  if (error) raise(error, 'Could not update the category.')
  return data
}
export async function deleteCategory(userId, id) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('categories')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()
  if (error) raise(error, 'Category is still used by an item, so it cannot be deleted.')
  if (!data) throw new Error('That category was not found in your account.')
}

export async function listTransactions(userId, filters = {}, offset = 0) {
  requireUser(userId)
  let query = supabase
    .from('transactions')
    .select(
      'id,user_id,category_id,type,amount,description,transaction_date,wallet_id,created_at,updated_at,category:categories!transactions_category_matches_owner_and_type(id,name,type)',
      { count: 'exact' },
    )
    .eq('user_id', userId)
    .order('transaction_date', { ascending: false })
    .order('created_at', { ascending: false })
  if (filters.type) query = query.eq('type', filters.type)
  const { data, count, error } = await query.range(offset, offset + PAGE_SIZE - 1)
  if (error) raise(error, 'Could not load transactions.')
  return { transactions: data || [], count: count || 0 }
}
function transactionPayload(input) {
  const date = input?.transactionDate
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? new Date(`${date}T00:00:00Z`) : null
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date)
    throw new Error('Enter a valid date as YYYY-MM-DD.')
  if (!['expense', 'income'].includes(input.type)) throw new Error('Choose income or expense.')
  if (!input.categoryId) throw new Error('Choose a category.')
  const description = String(input.description || '').trim()
  if (description.length > 500) throw new Error('Descriptions can be up to 500 characters.')
  return {
    type: input.type,
    amount: amountValue(input.amount),
    category_id: input.categoryId,
    description,
    transaction_date: date,
    ...(input.walletId ? { wallet_id: input.walletId } : {}),
  }
}
export async function createTransaction(userId, input) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('transactions')
    .insert({ ...transactionPayload(input), user_id: userId })
    .select('id')
    .single()
  if (error) raise(error, 'Could not save the transaction.')
  return data
}
export async function updateTransaction(userId, id, input) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('transactions')
    .update(transactionPayload(input))
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .single()
  if (error) raise(error, 'Could not update the transaction.')
  return data
}
export async function deleteTransaction(userId, id) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('transactions')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()
  if (error) raise(error, 'Could not delete the transaction.')
  if (!data) throw new Error('That transaction was not found in your account.')
}

export async function listBudgets(userId, month) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('budgets')
    .select(
      'id,user_id,category_id,amount,budget_month,created_at,updated_at,category:categories!budgets_category_matches_owner_and_type(id,name,type)',
    )
    .eq('user_id', userId)
    .eq('budget_month', monthStart(month))
    .order('created_at')
  if (error) raise(error, 'Could not load budgets.')
  return data || []
}
export async function getBudgetSpending(userId, month) {
  requireUser(userId)
  const { data, error } = await supabase.rpc('get_budget_spending', {
    p_month_start: monthStart(month),
  })
  if (error) raise(error, 'Could not load budget spending.')
  return Object.fromEntries((data || []).map((row) => [row.category_id, Number(row.spent)]))
}
function budgetPayload(input) {
  if (!input.categoryId) throw new Error('Choose an expense category.')
  return {
    amount: amountValue(input.amount, 'budget amount'),
    category_id: input.categoryId,
    budget_month: monthStart(input.budgetMonth),
    category_type: 'expense',
  }
}
export async function createBudget(userId, input) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('budgets')
    .insert({ ...budgetPayload(input), user_id: userId })
    .select('id')
    .single()
  if (error) raise(error, 'Could not save the budget.')
  return data
}
export async function updateBudget(userId, id, input) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('budgets')
    .update(budgetPayload(input))
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .single()
  if (error) raise(error, 'Could not update the budget.')
  return data
}
export async function deleteBudget(userId, id) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('budgets')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()
  if (error) raise(error, 'Could not delete the budget.')
  if (!data) throw new Error('That budget was not found in your account.')
}

const goalAmount = (value, label, allowZero = false) => {
  const text = String(value ?? '').trim()
  const amount = Number(text)
  if (
    !/^\d+(?:\.\d{1,2})?$/.test(text) ||
    !Number.isFinite(amount) ||
    amount < (allowZero ? 0 : 0.01) ||
    amount >= 10_000_000_000
  )
    throw new Error(`Enter a valid ${label} with up to two decimal places.`)
  return Number(amount.toFixed(2))
}
function savingsGoalPayload(input) {
  const name = String(input?.name || '').trim()
  if (!name || name.length > 80) throw new Error('Enter a goal name up to 80 characters.')
  const targetDate = String(input?.targetDate || '').trim()
  if (targetDate) {
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(targetDate)
      ? Date.parse(`${targetDate}T00:00:00Z`)
      : Number.NaN
    if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== targetDate)
      throw new Error('Choose a valid target date.')
  }
  return {
    name,
    target_amount: goalAmount(input.targetAmount, 'target amount'),
    target_date: targetDate || null,
  }
}
export async function listSavingsGoals(userId) {
  requireUser(userId)
  const [goalsResult, movementsResult] = await Promise.all([
    supabase
      .from('savings_goals')
      .select('id,user_id,name,target_amount,opening_amount,target_date,created_at,updated_at')
      .eq('user_id', userId)
      .order('target_date', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('savings_movements')
      .select('id,goal_id,direction,amount,movement_date,note,created_at')
      .eq('user_id', userId)
      .order('movement_date', { ascending: false })
      .order('created_at', { ascending: false }),
  ])
  if (
    ['PGRST200', 'PGRST202', 'PGRST205'].includes(goalsResult.error?.code) ||
    ['PGRST200', 'PGRST202', 'PGRST205'].includes(movementsResult.error?.code)
  )
    throw new Error('Savings transfers are temporarily unavailable. Please try again later.')
  if (goalsResult.error) raise(goalsResult.error, 'Could not load savings goals.')
  if (movementsResult.error) raise(movementsResult.error, 'Could not load savings transfers.')
  const byGoal = new Map()
  for (const movement of movementsResult.data || [])
    byGoal.set(movement.goal_id, [...(byGoal.get(movement.goal_id) || []), movement])
  return (goalsResult.data || []).map((goal) => {
    const movements = byGoal.get(goal.id) || []
    const cents = movements.reduce(
      (sum, movement) =>
        sum +
        (movement.direction === 'contribution' ? 1 : -1) *
          Math.round(Number(movement.amount) * 100),
      Math.round(Number(goal.opening_amount) * 100),
    )
    return { ...goal, saved_amount: Math.max(0, cents) / 100, movements }
  })
}
export async function createSavingsGoal(userId, input) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('savings_goals')
    .insert(savingsGoalPayload(input))
    .select('id')
    .single()
  if (error) raise(error, 'Could not create this savings goal.')
  return data
}
export async function updateSavingsGoal(userId, id, input) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('savings_goals')
    .update(savingsGoalPayload(input))
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()
  if (error) raise(error, 'Could not update this savings goal.')
  if (!data) throw new Error('That savings goal was not found in your account.')
}
export async function recordSavingsMovement(userId, input) {
  requireUser(userId)
  if (!input?.goalId || !['contribution', 'withdrawal'].includes(input.direction))
    throw new Error('Choose a savings goal and transfer direction.')
  const movementDate = String(input.movementDate || '')
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(movementDate)
    ? Date.parse(`${movementDate}T00:00:00Z`)
    : Number.NaN
  if (
    !Number.isFinite(parsedDate) ||
    new Date(parsedDate).toISOString().slice(0, 10) !== movementDate
  )
    throw new Error('Enter a valid transfer date.')
  const note = String(input.note || '').trim()
  if (note.length > 160) throw new Error('Notes can be up to 160 characters.')
  const { data, error } = await supabase.rpc('record_savings_movement', {
    p_goal_id: input.goalId,
    p_direction: input.direction,
    p_amount: amountValue(input.amount, 'transfer amount'),
    p_movement_date: movementDate,
    p_note: note,
  })
  if (error) raise(error, 'Could not record this savings transfer. Please try again later.')
  return data
}
export async function deleteSavingsGoal(userId, id) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('savings_goals')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()
  if (error) raise(error, 'Could not delete this savings goal.')
  if (!data) throw new Error('That savings goal was not found in your account.')
}

function recurringPayload(input) {
  const description = String(input?.description || '').trim()
  if (!description || description.length > 160)
    throw new Error('Enter a reminder name up to 160 characters.')
  if (!['income', 'expense'].includes(input.type) || !input.categoryId)
    throw new Error('Choose a transaction type and category.')
  if (!['weekly', 'monthly'].includes(input.frequency)) throw new Error('Choose weekly or monthly.')
  const nextDueDate = String(input.nextDueDate || '')
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(nextDueDate)
    ? Date.parse(`${nextDueDate}T00:00:00Z`)
    : Number.NaN
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== nextDueDate)
    throw new Error('Enter a valid next due date.')
  return {
    type: input.type,
    category_id: input.categoryId,
    amount: amountValue(input.amount),
    description,
    frequency: input.frequency,
    day_of_month: Number(nextDueDate.slice(8, 10)),
    next_due_date: nextDueDate,
    is_active: input.isActive !== false,
  }
}
export async function listRecurringItems(userId) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('recurring_templates')
    .select(
      'id,user_id,category_id,type,amount,description,frequency,day_of_month,next_due_date,is_active,created_at,updated_at,category:categories!recurring_templates_category_owner_type_fk(id,name,type)',
    )
    .eq('user_id', userId)
    .order('is_active', { ascending: false })
    .order('next_due_date')
    .order('created_at', { ascending: false })
  if (['PGRST200', 'PGRST202', 'PGRST205'].includes(error?.code))
    throw new Error('Recurring reminders are temporarily unavailable. Please try again later.')
  if (error) raise(error, 'Could not load recurring reminders.')
  return data || []
}
export async function createRecurringItem(userId, input) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('recurring_templates')
    .insert(recurringPayload(input))
    .select('id')
    .single()
  if (error) raise(error, 'Could not create this reminder. Apply the money habits SQL in Supabase.')
  return data
}
export async function updateRecurringItem(userId, id, input) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('recurring_templates')
    .update(recurringPayload(input))
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()
  if (error) raise(error, 'Could not update this reminder.')
  if (!data) throw new Error('That recurring reminder was not found in your account.')
}
export async function deleteRecurringItem(userId, id) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('recurring_templates')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()
  if (error) raise(error, 'Could not delete this reminder.')
  if (!data) throw new Error('That recurring reminder was not found in your account.')
}
export async function recordRecurringOccurrence(userId, id, action) {
  requireUser(userId)
  if (!['log', 'skip'].includes(action))
    throw new Error('Choose whether to log or skip this reminder.')
  const { data, error } = await supabase.rpc('record_recurring_occurrence', {
    p_template_id: id,
    p_action: action,
  })
  if (error) raise(error, 'Could not update this reminder. Please try again later.')
  return data
}
export async function completeOnboarding(
  userId,
  { budgetCategoryId = '', budgetAmount = '', budgetMonth } = {},
) {
  requireUser(userId)
  const amountText = String(budgetAmount || '').trim()
  const amount = amountText ? amountValue(amountText, 'budget amount') : null
  const categoryId = String(budgetCategoryId || '').trim() || null
  if (categoryId && amount === null)
    throw new Error('Enter an amount for the selected budget, or clear the category.')
  if (!categoryId && amount !== null)
    throw new Error('Choose an expense category for the budget, or clear the amount.')
  const now = new Date()
  const month =
    budgetMonth || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
  const { error } = await supabase.rpc('complete_spendwise_onboarding', {
    p_budget_category_id: categoryId,
    p_budget_amount: amount,
    p_budget_month: month,
  })
  if (error) raise(error, 'Could not finish account setup. Please try again later.')
}

async function report(userId, name, args) {
  requireUser(userId)
  const { data, error } = await supabase.rpc(name, args)
  if (error) raise(error, `Could not load ${name.replaceAll('_', ' ')}.`)
  return data || []
}

export async function getFinancialTotals(userId, month) {
  const rows = await report(userId, 'get_financial_totals', { p_month_start: monthStart(month) })
  const row = rows[0] || {}
  return {
    totalIncome: Number(row.total_income || 0),
    totalExpenses: Number(row.total_expenses || 0),
    monthIncome: Number(row.month_income || 0),
    monthExpenses: Number(row.month_expenses || 0),
  }
}
export async function getMonthlyCashflow(userId, month, count = 6) {
  const rows = await report(userId, 'get_monthly_cashflow', {
    p_month_start: monthStart(month),
    p_month_count: count,
  })
  return rows.map((r) => ({
    month: r.month_start,
    income: Number(r.income || 0),
    expenses: Number(r.expenses || 0),
  }))
}
export async function getLargestExpenses(userId, month) {
  const rows = await report(userId, 'get_largest_expenses', {
    p_month_start: monthStart(month),
    p_limit: 5,
  })
  return rows.map((r) => ({
    id: r.transaction_id,
    date: r.transaction_date,
    description: r.description,
    amount: Number(r.amount || 0),
    category: r.category_name,
  }))
}
export async function listRecentTransactions(userId) {
  requireUser(userId)
  const { data, error } = await supabase
    .from('transactions')
    .select(
      'id,type,amount,description,transaction_date,category:categories!transactions_category_matches_owner_and_type(id,name,type)',
    )
    .eq('user_id', userId)
    .order('transaction_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(5)
  if (error) raise(error, 'Could not load recent transactions.')
  return data || []
}
