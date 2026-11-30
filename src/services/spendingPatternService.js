import { requireSupabase } from '../lib/supabaseClient.js'
import { localDate } from '../../shared/expenseCapture.js'
import { analyzeSpendingPatterns } from '../../shared/spendingPatterns.js'

const PAGE_SIZE = 1000
const MAX_HISTORY = 10_000

function dateBefore(days) {
  const value = new Date(`${localDate()}T12:00:00Z`)
  value.setUTCDate(value.getUTCDate() - days)
  return value.toISOString().slice(0, 10)
}

function patternError(error, fallback) {
  if (['42P01', 'PGRST200', 'PGRST202', 'PGRST204', 'PGRST205'].includes(error?.code)) {
    return new Error('Spending insights are temporarily unavailable. Please try again later.')
  }
  if (error?.code === '42501')
    return new Error('The database denied this insight request. Sign in again and try again.')
  return new Error(fallback)
}

async function requireCurrentUser(userId) {
  if (!userId) throw new Error('Sign in to view spending patterns.')
  const client = requireSupabase()
  const { data, error } = await client.auth.getUser()
  if (error || data?.user?.id !== userId)
    throw new Error('Your account changed or your session expired. Sign in again.')
  return client
}

async function allExpenseTransactions(client, userId) {
  const rows = []
  while (rows.length < MAX_HISTORY) {
    const { data, error, count } = await client
      .from('transactions')
      .select(
        'id,category_id,type,amount,description,transaction_date,category:categories!transactions_category_matches_owner_and_type(id,name,type)',
        { count: 'exact' },
      )
      .eq('user_id', userId)
      .eq('type', 'expense')
      .gte('transaction_date', dateBefore(180))
      .order('transaction_date', { ascending: true })
      .order('id', { ascending: true })
      .range(rows.length, rows.length + PAGE_SIZE - 1)
    if (error)
      throw patternError(error, 'Could not load your recorded expenses for pattern analysis.')
    rows.push(...(data || []))
    if (rows.length >= (count ?? 0)) return rows
    if (!(data || []).length)
      throw new Error('Could not load a complete spending history for pattern analysis.')
  }
  const { count, error } = await client
    .from('transactions')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('type', 'expense')
    .gte('transaction_date', dateBefore(180))
  if (error) throw patternError(error, 'Could not confirm the size of your spending history.')
  if ((count || 0) > MAX_HISTORY)
    throw new Error(
      'Pattern analysis is limited to 10,000 expenses from the past 180 days. Narrow your history or contact support.',
    )
  return rows
}

export async function loadSpendingPatterns(userId) {
  const client = await requireCurrentUser(userId)
  const [transactions, categories, budgets, goals, feedback] = await Promise.all([
    allExpenseTransactions(client, userId),
    client.from('categories').select('id,name,type').eq('user_id', userId),
    client
      .from('budgets')
      .select('id,category_id,amount,budget_month')
      .eq('user_id', userId)
      .eq('budget_month', `${localDate().slice(0, 7)}-01`),
    client.from('savings_goals').select('id,name,target_amount,saved_amount').eq('user_id', userId),
    client
      .from('financial_insight_feedback')
      .select('insight_key,feedback_kind,verdict')
      .eq('user_id', userId),
  ])
  for (const result of [categories, budgets, goals, feedback])
    if (result.error) throw patternError(result.error, 'Could not load coaching details.')
  const ratings = (feedback.data || []).map((item) =>
    item.feedback_kind === 'pattern'
      ? { pattern_id: item.insight_key, response: item.verdict }
      : { action_kind: item.insight_key, response: item.verdict },
  )
  const result = analyzeSpendingPatterns({
    transactions,
    categories: categories.data || [],
    budgets: budgets.data || [],
    goals: goals.data || [],
    feedback: ratings,
    referenceDate: localDate(),
  })
  return { ...result, transactions }
}

export async function saveInsightFeedback(userId, { insightKey, kind, verdict }) {
  const client = await requireCurrentUser(userId)
  if (typeof insightKey !== 'string' || !insightKey || insightKey.length > 180)
    throw new Error('Choose an insight to rate.')
  if (!['pattern', 'coaching'].includes(kind)) throw new Error('Choose a valid feedback type.')
  if (
    (kind === 'pattern' && verdict !== 'expected') ||
    (kind === 'coaching' && !['helpful', 'not_useful'].includes(verdict))
  )
    throw new Error('Choose a valid insight rating.')
  const { error } = await client.from('financial_insight_feedback').upsert(
    {
      user_id: userId,
      insight_key: insightKey,
      feedback_kind: kind,
      verdict,
    },
    { onConflict: 'user_id,insight_key' },
  )
  if (error) throw patternError(error, 'Could not save your feedback.')
}
