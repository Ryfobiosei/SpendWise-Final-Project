import { requireSupabase } from '../lib/supabaseClient.js'

function requireUser(userId) {
  if (!userId) throw new Error('Sign in to manage recurring reminders.')
}

function dateInput(value) {
  const date = String(value ?? '').trim()
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : Number.NaN
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== date)
    throw new Error('Choose a valid next due date.')
  return date
}

function recurringPayload(input) {
  const description = String(input.description ?? '').trim()
  if (!description || description.length > 160)
    throw new Error('Enter a reminder name up to 160 characters.')
  if (!['income', 'expense'].includes(input.type)) throw new Error('Choose income or expense.')
  if (!input.categoryId) throw new Error('Choose a category.')
  if (!['weekly', 'monthly'].includes(input.frequency)) throw new Error('Choose weekly or monthly.')
  const text = String(input.amount ?? '').trim()
  const amount = Number(text)
  if (
    !/^\d+(?:\.\d{1,2})?$/.test(text) ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount >= 10_000_000_000
  ) {
    throw new Error('Enter a positive amount with up to two decimal places.')
  }
  const dueDate = dateInput(input.nextDueDate)
  return {
    type: input.type,
    category_id: input.categoryId,
    amount: Number(amount.toFixed(2)),
    description,
    frequency: input.frequency,
    day_of_month: Number(dueDate.slice(8, 10)),
    next_due_date: dueDate,
    is_active: input.isActive !== false,
  }
}

function recurringError(error, fallback) {
  if (error?.code === '42501')
    throw new Error(
      'This action is unavailable. Sign in again and retry. If it continues, contact support.',
    )
  if (['PGRST200', 'PGRST202', 'PGRST205'].includes(error?.code))
    throw new Error('Recurring reminders are temporarily unavailable. Please try again later.')
  if (error?.code === '23503')
    throw new Error('Choose a category of the same type in your account.')
  throw new Error(error?.message || fallback)
}

export async function listRecurringItems(userId) {
  requireUser(userId)
  const { data, error } = await requireSupabase()
    .from('recurring_templates')
    .select(
      'id,user_id,category_id,type,amount,description,frequency,day_of_month,next_due_date,is_active,created_at,updated_at,category:categories!recurring_templates_category_owner_type_fk(id,name,type)',
    )
    .eq('user_id', userId)
    .order('is_active', { ascending: false })
    .order('next_due_date')
    .order('created_at', { ascending: false })
  if (error) recurringError(error, 'Could not load recurring reminders.')
  return data ?? []
}

export async function createRecurringItem(userId, input) {
  requireUser(userId)
  const { data, error } = await requireSupabase()
    .from('recurring_templates')
    .insert(recurringPayload(input))
    .select('id')
    .single()
  if (error) recurringError(error, 'Could not create this recurring reminder.')
  return data
}

export async function updateRecurringItem(userId, id, input) {
  requireUser(userId)
  if (!id) throw new Error('Choose a recurring reminder to edit.')
  const { data, error } = await requireSupabase()
    .from('recurring_templates')
    .update(recurringPayload(input))
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()
  if (error) recurringError(error, 'Could not update this recurring reminder.')
  if (!data) throw new Error('That recurring reminder was not found in your account.')
}

export async function deleteRecurringItem(userId, id) {
  requireUser(userId)
  const { data, error } = await requireSupabase()
    .from('recurring_templates')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()
  if (error) recurringError(error, 'Could not delete this recurring reminder.')
  if (!data) throw new Error('That recurring reminder was not found in your account.')
}

export async function recordRecurringOccurrence(userId, id, action) {
  requireUser(userId)
  if (!['log', 'skip'].includes(action))
    throw new Error('Choose whether to log or skip this reminder.')
  const { data, error } = await requireSupabase().rpc('record_recurring_occurrence', {
    p_template_id: id,
    p_action: action,
  })
  if (error) recurringError(error, 'Could not update this recurring reminder.')
  return data
}
