import { MAX_EXPENSE_ROWS, amountToCents, validateTransactionDrafts } from './expenseCapture.js'

export class ExpenseCaptureError extends Error {
  constructor(message, code, errors = []) {
    super(message)
    this.name = 'ExpenseCaptureError'
    this.code = code
    this.errors = errors
  }
}

const SELECT_FIELDS = 'id,user_id,category_id,type,amount,description,transaction_date'
function payload(row, userId) {
  return {
    id: row.id,
    user_id: userId,
    category_id: row.categoryId,
    type: row.type,
    amount: amountToCents(row.amount) / 100,
    description: row.description.trim(),
    transaction_date: row.transactionDate,
    ...(row.walletId ? { wallet_id: row.walletId } : {}),
  }
}

function sameTransaction(existing, expected) {
  return (
    existing.user_id === expected.user_id &&
    existing.category_id === expected.category_id &&
    existing.type === expected.type &&
    amountToCents(existing.amount) === amountToCents(expected.amount) &&
    (existing.description || '') === expected.description &&
    existing.transaction_date === expected.transaction_date &&
    (existing.wallet_id || null) === (expected.wallet_id || null)
  )
}

function storageError(error) {
  if (error?.code === '23503' || error?.code === '42501')
    return new ExpenseCaptureError(
      'A category or wallet is no longer available in this account. Reload and review your expenses.',
      'OWNERSHIP',
    )
  if (['PGRST202', 'PGRST204', 'PGRST205', '42883', '42703'].includes(error?.code))
    return new ExpenseCaptureError(
      'Receipt capture is temporarily unavailable. You can still add expenses manually.',
      'SETUP_REQUIRED',
    )
  if (/reset|epoch|stale/i.test(error?.message || ''))
    return new ExpenseCaptureError(
      'Your financial data changed or was reset. Reload before recording these expenses.',
      'STALE_DATA',
    )
  if (/identifier|different|mismatch|already exists/i.test(error?.message || ''))
    return new ExpenseCaptureError(
      'An expense identifier was already used for different details. Reload your saved expenses before trying again.',
      'ID_CONFLICT',
    )
  if (error?.code === '23514' || error?.code === '22P02')
    return new ExpenseCaptureError(
      'One or more expenses could not be validated. Review every amount, category, wallet, and date.',
      'VALIDATION',
    )
  return new ExpenseCaptureError(
    'Could not confirm the expenses were saved. Keep these drafts and retry; their identifiers prevent duplicate entries.',
    'SAVE_UNCONFIRMED',
  )
}

async function verifyIdentity(client, userId) {
  if (!userId || !client?.auth?.getUser)
    throw new ExpenseCaptureError('Sign in before saving expenses.', 'AUTH_REQUIRED')
  const { data, error } = await client.auth.getUser()
  if (error || data?.user?.id !== userId)
    throw new ExpenseCaptureError(
      'Your account changed or your session expired. Sign in again before saving expenses.',
      'AUTH_CHANGED',
    )
}

async function validateOwners(client, userId, rows) {
  const ids = [...new Set(rows.map((row) => row.categoryId))]
  const { data, error } = await client
    .from('categories')
    .select('id,type')
    .eq('user_id', userId)
    .in('id', ids)
  if (error) throw storageError(error)
  if (
    !Array.isArray(data) ||
    rows.some(
      (row) =>
        !data.some((category) => category.id === row.categoryId && category.type === row.type),
    )
  ) {
    throw new ExpenseCaptureError(
      'Choose categories belonging to this account and matching each transaction type.',
      'OWNERSHIP',
    )
  }
  const wallets = [...new Set(rows.map((row) => row.walletId).filter(Boolean))]
  if (!wallets.length) return
  const result = await client.from('wallets').select('id').eq('user_id', userId).in('id', wallets)
  if (result.error) throw storageError(result.error)
  if (
    !Array.isArray(result.data) ||
    wallets.some((id) => !result.data.some((wallet) => wallet.id === id))
  )
    throw new ExpenseCaptureError('Choose wallets belonging to this account.', 'OWNERSHIP')
}

async function readExisting(client, userId, rows) {
  const fields = rows.some((row) => row.wallet_id) ? `${SELECT_FIELDS},wallet_id` : SELECT_FIELDS
  const { data, error } = await client
    .from('transactions')
    .select(fields)
    .eq('user_id', userId)
    .in(
      'id',
      rows.map((row) => row.id),
    )
  if (error) throw storageError(error)
  const existing = data || []
  for (const record of existing) {
    const expected = rows.find((row) => row.id === record.id)
    if (!expected || !sameTransaction(record, expected))
      throw new ExpenseCaptureError(
        'An expense identifier was already used for different details. Reload your saved expenses before trying again.',
        'ID_CONFLICT',
      )
  }
  return existing
}

/**
 * Confirm reviewed expenses. A single insert/RPC is atomic; stable IDs make a
 * retry after a lost response safe. Pass {epoch} for reset-safe offline batches.
 * Category/wallet ownership is also enforced by database RLS and owner FKs.
 */
export async function saveExpenseBatch(client, userId, rows, { epoch } = {}) {
  const validation = validateTransactionDrafts(rows)
  if (validation.errors.length)
    throw new ExpenseCaptureError(
      `Review the highlighted expenses before saving (maximum ${MAX_EXPENSE_ROWS}).`,
      'VALIDATION',
      validation.errors,
    )
  await verifyIdentity(client, userId)
  const records = rows.map((row) => payload(row, userId))
  if (epoch !== undefined && epoch !== null) {
    if (!Number.isSafeInteger(Number(epoch)) || Number(epoch) < 0)
      throw new ExpenseCaptureError(
        'Reload your financial data before saving these expenses.',
        'STALE_DATA',
      )
    const { data, error } = await client.rpc('record_expense_batch', {
      p_rows: records,
      p_epoch: Number(epoch),
    })
    if (error) throw storageError(error)
    const result =
      Array.isArray(data) && data.length === 1 && typeof data[0] === 'object' ? data[0] : data
    // A retry after a response was lost legitimately inserts zero rows: the
    // stable UUIDs already exist with the same values. A partial response is
    // never accepted because it could hide a mixed batch.
    if (
      !result ||
      ![0, records.length].includes(result.saved) ||
      !Array.isArray(result.ids) ||
      records.some((record) => !result.ids.includes(record.id))
    )
      throw new ExpenseCaptureError(
        'Could not confirm every expense was saved. Keep these drafts and retry.',
        'SAVE_UNCONFIRMED',
      )
    return {
      saved: records.length,
      ids: result.ids,
      alreadySaved: result.already_saved === true || result.alreadySaved === true,
    }
  }
  await validateOwners(client, userId, rows)
  const existing = await readExisting(client, userId, records)
  const existingIds = new Set(existing.map((row) => row.id))
  const missing = records.filter((row) => !existingIds.has(row.id))
  if (missing.length) {
    // Postgres inserts the complete array in one statement. We never retry a
    // failed multi-row insert as individual inserts.
    const { error } = await client.from('transactions').insert(missing)
    if (error) {
      // A concurrent exact retry may have won the primary-key race. Only treat
      // this as success when every expected ID and value can be verified.
      if (error.code !== '23505') throw storageError(error)
      const confirmed = await readExisting(client, userId, records)
      if (confirmed.length !== records.length)
        throw new ExpenseCaptureError(
          'Could not confirm every expense was saved. Keep these drafts and retry.',
          'SAVE_UNCONFIRMED',
        )
    }
  }
  return {
    saved: records.length,
    ids: records.map((row) => row.id),
    alreadySaved: missing.length === 0,
  }
}
