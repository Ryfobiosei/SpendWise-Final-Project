import { invokeDocumentExtraction } from './documentExtraction.js'
// Owner-scoped capture settings and drafts, shared by web and Expo.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const CURRENCIES = ['GHS', 'USD', 'EUR', 'GBP']
export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024
export const DOCUMENT_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
export const DEFAULT_CAPTURE_PREFERENCES = Object.freeze({
  templates: [],
  reminderEnabled: false,
  reminderTime: '20:00',
})

async function requireAccount(client, userId) {
  const { data, error } = await client.auth.getSession()
  if (error || !userId || !data?.session?.access_token || data.session.user.id !== userId) {
    throw new Error(
      'Your account changed or your session expired. Sign in again before saving expenses.',
    )
  }
  return data.session
}

function storageError(error, fallback) {
  if (['42P01', '42703', 'PGRST200', 'PGRST202', 'PGRST204', 'PGRST205'].includes(error?.code)) {
    return new Error(
      'Receipt capture is temporarily unavailable. You can still add expenses manually.',
    )
  }
  if (error?.code === '42501')
    return new Error(
      'Your account cannot access these expense drafts. Sign in again and try again.',
    )
  if (error?.code === '23514')
    return new Error('Some draft details are invalid or too large. Review them and try again.')
  return new Error(fallback)
}

async function extractionErrorMessage(error) {
  try {
    const response = error?.context
    const payload = await (
      typeof response?.clone === 'function' ? response.clone() : response
    )?.json?.()
    return typeof payload?.error === 'string' && payload.error.length <= 500 ? payload.error : ''
  } catch {
    return ''
  }
}

function preferencesFromRow(row) {
  return {
    templates: Array.isArray(row?.templates) ? row.templates : [],
    reminderEnabled: row?.reminder_enabled === true,
    reminderTime: row?.reminder_time || '20:00',
  }
}

export async function getCapturePreferences(client, userId) {
  await requireAccount(client, userId)
  const { data, error } = await client
    .from('expense_capture_preferences')
    .select('templates,reminder_enabled,reminder_time')
    .eq('user_id', userId)
    .maybeSingle()
  if (error)
    throw storageError(
      error,
      'Could not load your expense-entry preferences. Check your connection.',
    )
  return preferencesFromRow(data)
}

export async function saveCapturePreferences(client, userId, input) {
  await requireAccount(client, userId)
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input?.reminderTime || ''))
    throw new Error('Choose a reminder time in HH:MM format.')
  if (!Array.isArray(input.templates) || input.templates.length > 30)
    throw new Error('Save up to 30 frequent-expense shortcuts.')
  const templates = input.templates.map((item) => {
    const label = String(item.label ?? item.name ?? '').trim()
    const description = String(item.description ?? '').trim()
    const amount = String(item.amount ?? '')
    if (
      !UUID.test(item.id || '') ||
      !UUID.test(item.categoryId || '') ||
      !label ||
      label.length > 80 ||
      description.length > 500 ||
      !/^\d+(?:\.\d{1,2})?$/.test(amount) ||
      Number(amount) <= 0 ||
      Number(amount) >= 1e10
    ) {
      throw new Error(
        'Each shortcut needs a name, category, and positive amount with up to two decimal places.',
      )
    }
    return {
      id: item.id,
      label,
      amount,
      categoryId: item.categoryId,
      description,
      ...(item.walletId ? { walletId: item.walletId } : {}),
    }
  })
  const { data, error } = await client
    .from('expense_capture_preferences')
    .upsert(
      {
        user_id: userId,
        templates,
        reminder_enabled: input.reminderEnabled === true,
        reminder_time: input.reminderTime,
      },
      { onConflict: 'user_id' },
    )
    .select('templates,reminder_enabled,reminder_time')
    .single()
  if (error)
    throw storageError(
      error,
      'Could not save your expense-entry preferences. Check your connection.',
    )
  return preferencesFromRow(data)
}

function draftFromRow(row) {
  return {
    id: row.id,
    name: row.name,
    rows: row.rows,
    source: row.source,
    epoch: row.financial_data_epoch,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function listCaptureDrafts(client, userId) {
  await requireAccount(client, userId)
  const { data, error } = await client
    .from('expense_capture_drafts')
    .select('id,name,rows,source,financial_data_epoch,created_at,updated_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(100)
  if (error) throw storageError(error, 'Could not load your expense drafts. Check your connection.')
  return (data || []).map(draftFromRow)
}

export async function saveCaptureDraft(client, userId, draft) {
  await requireAccount(client, userId)
  const name = String(draft?.name ?? '').trim()
  if (!UUID.test(draft?.id || '') || !name || name.length > 120)
    throw new Error('Give the draft a name up to 120 characters.')
  if (
    !Array.isArray(draft.rows) ||
    draft.rows.length > 100 ||
    JSON.stringify(draft.rows).length > 150000
  )
    throw new Error('A draft can contain up to 100 expense rows.')
  const source = draft.source || { kind: 'manual' }
  if (
    !['manual', 'text', 'receipt', 'invoice', 'import'].includes(source.kind) ||
    JSON.stringify(source).length > 16000 ||
    /data:[^;]+;base64,/i.test(JSON.stringify(source))
  )
    throw new Error(
      'Save the extracted details without embedding the original document in the draft.',
    )
  // Unknown row/source fields are never executed; the bound keeps document blobs
  // out of the inbox and allows unfinished review fields to survive reopening.
  const { data, error } = await client
    .from('expense_capture_drafts')
    .upsert(
      {
        id: draft.id,
        user_id: userId,
        name,
        rows: draft.rows,
        source,
        ...(Number.isSafeInteger(draft.epoch) && draft.epoch >= 0
          ? { financial_data_epoch: draft.epoch }
          : {}),
      },
      { onConflict: 'id' },
    )
    .select('id,name,rows,source,financial_data_epoch,created_at,updated_at')
    .single()
  if (error) {
    if (/reset|stale|epoch/i.test(error.message || ''))
      throw new Error(
        'Your financial data was reset. Discard this old draft and start a new entry.',
      )
    throw storageError(error, 'Could not save this draft. Check your connection.')
  }
  return draftFromRow(data)
}

export async function deleteCaptureDraft(client, userId, id) {
  await requireAccount(client, userId)
  if (!UUID.test(id || '')) throw new Error('Choose a draft to delete.')
  const { error } = await client
    .from('expense_capture_drafts')
    .delete()
    .eq('user_id', userId)
    .eq('id', id)
  if (error) throw storageError(error, 'Could not remove this draft. Check your connection.')
}

export async function getFinancialDataEpoch(client, userId) {
  await requireAccount(client, userId)
  const { data, error } = await client
    .from('profiles')
    .select('financial_data_epoch')
    .eq('id', userId)
    .single()
  if (error)
    throw storageError(error, 'Could not check your financial records. Check your connection.')
  const epoch = Number(data?.financial_data_epoch)
  if (!Number.isSafeInteger(epoch) || epoch < 0)
    throw new Error('Could not verify the current version of your financial records.')
  return epoch
}

export async function recordCaptureInvoicePayment(client, userId, { draftId, rows, epoch }) {
  await requireAccount(client, userId)
  if (
    !UUID.test(draftId || '') ||
    !Array.isArray(rows) ||
    !rows.length ||
    rows.length > 100 ||
    !Number.isSafeInteger(epoch) ||
    epoch < 0
  ) {
    throw new Error('Choose an invoice and valid payment entries before saving.')
  }
  const { data, error } = await client.rpc('record_capture_invoice_payment', {
    p_draft_id: draftId,
    p_epoch: epoch,
    p_rows: rows.map((row) => ({
      id: row.id,
      category_id: row.categoryId,
      type: 'expense',
      amount: row.amount,
      description: row.description || '',
      transaction_date: row.transactionDate,
      wallet_id: row.walletId || null,
    })),
  })
  if (error) {
    if (/reset|stale|epoch/i.test(error.message || ''))
      throw new Error('Your financial data was reset. Discard this old invoice draft.')
    if (error.code === 'P0001')
      throw new Error(error.message || 'Review the invoice payment and try again.')
    throw storageError(
      error,
      'Could not record this invoice payment. Check your connection and retry with the same entries.',
    )
  }
  return {
    saved: data.saved,
    ids: data.ids,
    alreadySaved: data.already_saved === true,
    paidTotal: data.paidTotal,
  }
}

export async function extractExpenseDocument(client, { base64, mimeType, currency = 'GHS' }) {
  const { data: auth, error: authError } = await client.auth.getSession()
  if (authError || !auth?.session?.access_token)
    throw new Error('Sign in before scanning a receipt or invoice.')
  if (!DOCUMENT_MIME_TYPES.includes(mimeType))
    throw new Error('Choose a JPEG, PNG, WebP image, or PDF document.')
  const bytes = String(base64 || '').replace(/^data:[^;]+;base64,/, '')
  if (
    !bytes ||
    bytes.length > Math.ceil(MAX_DOCUMENT_BYTES / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(bytes)
  )
    throw new Error('Choose a readable document smaller than 8 MB.')
  if (!CURRENCIES.includes(currency))
    throw new Error('Choose a supported currency before scanning.')
  const { data, error } = await invokeDocumentExtraction(client, 'extract-expenses', {
    headers: { Authorization: `Bearer ${auth.session.access_token}` },
    body: { base64: bytes, mimeType, currency },
  })
  if (error) {
    const status = error.context?.status
    // The function returns reviewed, safe messages. Preserve them so a local
    // account limit is not indistinguishable from an overloaded AI provider.
    const detail = await extractionErrorMessage(error)
    if (status === 401) throw new Error('Your session expired. Sign in again before scanning.')
    if (status === 404 || status === 503)
      throw new Error(
        detail ||
          'Receipt scanning is temporarily unavailable. Try again later or enter the details manually.',
      )
    if (status === 413) throw new Error('Choose a document smaller than 8 MB.')
    if (status === 402)
      throw new Error(
        detail ||
          'Receipt scanning is temporarily unavailable. You can still enter expenses manually.',
      )
    if (status === 429)
      throw new Error(
        detail ||
          'Receipt scanning is temporarily limited or busy. Try again later, or enter the details manually.',
      )
    if (status === 422)
      throw new Error(
        detail ||
          'The document could not be read reliably. Try a clearer image or enter the expenses manually.',
      )
    throw new Error(
      'Could not scan this document. Check your connection or enter the details manually.',
    )
  }
  if (!data || !Array.isArray(data.items) || data.items.length > 100)
    throw new Error(
      'The scan returned incomplete details. Try again or enter the expenses manually.',
    )
  if (data.currency && data.currency !== currency)
    throw new Error(
      `This document uses ${data.currency}. Amounts must match your ${currency} account currency; no conversion has been applied.`,
    )
  return data
}
