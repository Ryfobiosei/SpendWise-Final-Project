import { requireSupabase } from '../lib/supabaseClient.js'

export async function completeOnboarding(
  userId,
  { budgetCategoryId = '', budgetAmount = '', budgetMonth } = {},
) {
  if (!userId) throw new Error('Sign in to finish setup.')
  const categoryId = String(budgetCategoryId || '').trim() || null
  const amountText = String(budgetAmount ?? '').trim()
  const amount = amountText ? Number(amountText) : null
  if (
    categoryId &&
    (!/^\d+(?:\.\d{1,2})?$/.test(amountText) ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount >= 10_000_000_000)
  ) {
    throw new Error('Enter a positive monthly budget with up to two decimal places.')
  }
  if (!categoryId && amountText)
    throw new Error('Choose an expense category for your budget, or clear the amount.')
  const month =
    budgetMonth ||
    (() => {
      const now = new Date()
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
    })()
  const { error } = await requireSupabase().rpc('complete_spendwise_onboarding', {
    p_budget_category_id: categoryId,
    p_budget_amount: amount === null ? null : Number(amount.toFixed(2)),
    p_budget_month: month,
  })
  if (error) {
    if (['PGRST202', 'PGRST205'].includes(error.code))
      throw new Error('Account setup is temporarily unavailable. Please try again later.')
    throw new Error(error.message || 'Could not finish your SpendWise setup.')
  }
}
