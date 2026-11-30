import { newExpenseDraft, validateTransactionDrafts } from '../../../shared/expenseCapture'
import { saveExpenseBatch } from '../../../shared/expenseCaptureService'
import { getFinancialDataEpoch } from '../../../shared/expenseCaptureStorage'

const key = (userId, suffix) => `spendwise.offline.${userId}.${suffix}`
const syncing = new Set()
function read(userId, suffix, fallback) {
  try {
    const raw = localStorage.getItem(key(userId, suffix))
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}
function write(userId, suffix, value) {
  try {
    localStorage.setItem(key(userId, suffix), JSON.stringify(value))
  } catch {
    throw new Error(
      'This device could not save your offline records. Free some storage and try again.',
    )
  }
}

export function readOfflineSnapshot(userId) {
  const snapshot = read(userId, 'snapshot', null)
  return snapshot?.userId === userId && Number.isSafeInteger(snapshot.epoch) ? snapshot : null
}
export function cacheOfflineSnapshot(userId, snapshot) {
  if (!userId || !Number.isSafeInteger(snapshot.epoch)) return
  write(userId, 'snapshot', { ...snapshot, userId, cachedAt: new Date().toISOString() })
}
export function readCaptureQueue(userId) {
  const rows = read(userId, 'queue', [])
  return Array.isArray(rows)
    ? rows.filter((batch) => batch.userId === userId && Array.isArray(batch.rows))
    : []
}
export function enqueueCaptureBatch(userId, rows, epoch) {
  const snapshot = readOfflineSnapshot(userId)
  if (!snapshot || snapshot.epoch !== epoch)
    throw new Error(
      'Connect once to load the current wallets and categories before recording offline.',
    )
  const result = validateTransactionDrafts(rows, { categories: snapshot.data?.categories || [] })
  if (result.errors.length) throw new Error(result.errors[0].message)
  if (
    rows.some(
      (row) =>
        row.walletId && !snapshot.money?.wallets?.some((wallet) => wallet.id === row.walletId),
    )
  )
    throw new Error('Choose a wallet available in your cached account.')
  const queue = readCaptureQueue(userId)
  if (
    queue
      .filter((item) => item.status !== 'synced')
      .reduce((sum, item) => sum + item.rows.length, 0) +
      rows.length >
    1000
  )
    throw new Error(
      'Sync existing offline records before adding more than 1,000 pending transactions.',
    )
  const existingIds = new Set(queue.flatMap((item) => item.rows.map((row) => row.id)))
  if (rows.some((row) => existingIds.has(row.id)))
    throw new Error(
      'These entries are already in your device queue. Open Offline entries to sync them.',
    )
  const batch = {
    id: newExpenseDraft().id,
    userId,
    epoch,
    rows,
    status: 'pending',
    createdAt: new Date().toISOString(),
    error: '',
  }
  write(userId, 'queue', [
    ...queue.filter((item) => item.status !== 'synced'),
    ...queue.filter((item) => item.status === 'synced').slice(-20),
    batch,
  ])
  return batch
}
export function removeCaptureBatch(userId, id) {
  write(
    userId,
    'queue',
    readCaptureQueue(userId).filter((item) => item.id !== id),
  )
}
export function clearOfflineCapture(userId) {
  if (!userId) return
  try {
    localStorage.removeItem(key(userId, 'queue'))
    localStorage.removeItem(key(userId, 'snapshot'))
    localStorage.removeItem(`spendwise.capture.dismissed.${userId}`)
  } catch {}
}

export async function syncCaptureQueue(client, userId, onChange) {
  if (syncing.has(userId)) return { saved: 0 }
  syncing.add(userId)
  let saved = 0
  try {
    const { data } = await client.auth.getSession()
    if (data?.session?.user?.id !== userId) return { saved }
    const currentEpoch = await getFinancialDataEpoch(client, userId)
    const update = (id, patch) => {
      const latest = readCaptureQueue(userId)
      if (!latest.some((item) => item.id === id)) return
      write(
        userId,
        'queue',
        latest.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      )
      onChange?.()
    }
    for (const batch of readCaptureQueue(userId).filter(
      (item) => item.status !== 'synced' && !item.stale,
    )) {
      const session = await client.auth.getSession()
      if (session.data?.session?.user?.id !== userId) break
      if (batch.epoch !== currentEpoch) {
        update(batch.id, {
          status: 'failed',
          stale: true,
          error:
            'Your account data was reset after these entries were captured. They will not be restored. Review or discard them.',
        })
        continue
      }
      try {
        const result = await saveExpenseBatch(client, userId, batch.rows, { epoch: batch.epoch })
        update(batch.id, { status: 'synced', error: '', syncedAt: new Date().toISOString() })
        saved += result.saved
      } catch (error) {
        update(batch.id, {
          status: 'failed',
          stale: error.code === 'STALE_DATA',
          error: error.message || 'Could not sync. Your entries remain on this device.',
        })
        // Network/auth/setup failures apply to the remaining batch too. Keep
        // their pending status and retry when the app reconnects or is opened.
        if (
          [
            'AUTH_CHANGED',
            'AUTH_REQUIRED',
            'SAVE_UNCONFIRMED',
            'SETUP_REQUIRED',
            'STALE_DATA',
          ].includes(error.code)
        )
          break
      }
    }
    return { saved }
  } finally {
    syncing.delete(userId)
  }
}
