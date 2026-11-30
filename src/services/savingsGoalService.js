import { requireSupabase } from '../lib/supabaseClient.js'

function requireUser(userId) {
  if (!userId) throw new Error('Sign in to manage savings goals.')
}

function amount(value, label, allowZero = false) {
  const text = String(value ?? '').trim()
  const parsed = Number(text)
  if (
    !/^\d+(?:\.\d{1,2})?$/.test(text) ||
    !Number.isFinite(parsed) ||
    parsed < (allowZero ? 0 : 0.01) ||
    parsed >= 10_000_000_000
  ) {
    throw new Error(`Enter a valid ${label} with up to two decimal places.`)
  }
  return Number(parsed.toFixed(2))
}

function validDate(value, label) {
  const date = String(value ?? '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Choose a valid ${label}.`)
  const parsed = Date.parse(`${date}T00:00:00Z`)
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== date)
    throw new Error(`Choose a valid ${label}.`)
  return date
}

function raise(error, fallback) {
  if (error?.code === '42501')
    throw new Error(
      'The database denied this action. Apply the money habits SQL and sign in again.',
    )
  if (['PGRST200', 'PGRST202', 'PGRST205'].includes(error?.code))
    throw new Error('Savings transfers are temporarily unavailable. Please try again later.')
  if (error?.code === '23505') throw new Error('A savings goal with these details already exists.')
  throw new Error(error?.message || fallback)
}

function goalPayload(input) {
  const name = String(input.name ?? '').trim()
  if (!name || name.length > 80) throw new Error('Enter a goal name up to 80 characters.')
  const targetAmount = amount(input.targetAmount, 'target amount')
  const targetDate = String(input.targetDate ?? '').trim()
  return {
    name,
    target_amount: targetAmount,
    target_date: targetDate ? validDate(targetDate, 'target date') : null,
  }
}

export async function listSavingsGoals(userId) {
  requireUser(userId)
  const client = requireSupabase()
  const [goalsResult, movementsResult] = await Promise.all([
    client
      .from('savings_goals')
      .select('id,user_id,name,target_amount,opening_amount,target_date,created_at,updated_at')
      .eq('user_id', userId)
      .order('target_date', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false }),
    client
      .from('savings_movements')
      .select('id,goal_id,direction,amount,movement_date,note,created_at')
      .eq('user_id', userId)
      .order('movement_date', { ascending: false })
      .order('created_at', { ascending: false }),
  ])
  if (goalsResult.error)
    raise(goalsResult.error, 'Could not load savings goals. Apply the savings SQL in Supabase.')
  if (movementsResult.error)
    raise(
      movementsResult.error,
      'Could not load goal transfers. Apply the money habits SQL in Supabase.',
    )

  const movementsByGoal = new Map()
  for (const movement of movementsResult.data ?? []) {
    const rows = movementsByGoal.get(movement.goal_id) ?? []
    rows.push(movement)
    movementsByGoal.set(movement.goal_id, rows)
  }
  return (goalsResult.data ?? []).map((goal) => {
    const movements = movementsByGoal.get(goal.id) ?? []
    const cents = movements.reduce(
      (sum, movement) => {
        const value = Math.round(Number(movement.amount) * 100)
        return sum + (movement.direction === 'contribution' ? value : -value)
      },
      Math.round(Number(goal.opening_amount) * 100),
    )
    return { ...goal, saved_amount: Math.max(0, cents) / 100, movements }
  })
}

export async function createSavingsGoal(userId, input) {
  requireUser(userId)
  const { data, error } = await requireSupabase()
    .from('savings_goals')
    .insert(goalPayload(input))
    .select('id')
    .single()
  if (error) raise(error, 'Could not create this savings goal.')
  return data
}

export async function updateSavingsGoal(userId, goalId, input) {
  requireUser(userId)
  if (!goalId) throw new Error('Choose a savings goal to update.')
  const { data, error } = await requireSupabase()
    .from('savings_goals')
    .update(goalPayload(input))
    .eq('id', goalId)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()
  if (error) raise(error, 'Could not update this savings goal.')
  if (!data) throw new Error('That savings goal was not found in your account.')
}

export async function recordSavingsMovement(userId, input) {
  requireUser(userId)
  if (!input?.goalId) throw new Error('Choose a savings goal.')
  if (!['contribution', 'withdrawal'].includes(input.direction))
    throw new Error('Choose a contribution or withdrawal.')
  const note = String(input.note ?? '').trim()
  if (note.length > 160) throw new Error('Notes can be up to 160 characters.')
  const { data, error } = await requireSupabase().rpc('record_savings_movement', {
    p_goal_id: input.goalId,
    p_direction: input.direction,
    p_amount: amount(input.amount, 'transfer amount'),
    p_movement_date: validDate(input.movementDate, 'transfer date'),
    p_note: note,
  })
  if (error) raise(error, 'Could not record this savings transfer.')
  return data
}

export async function deleteSavingsGoal(userId, goalId) {
  requireUser(userId)
  const { data, error } = await requireSupabase()
    .from('savings_goals')
    .delete()
    .eq('id', goalId)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()
  if (error) raise(error, 'Could not delete this savings goal.')
  if (!data) throw new Error('That savings goal was not found in your account.')
}
