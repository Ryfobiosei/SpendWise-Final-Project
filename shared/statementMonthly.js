import { amountToCents, isValidExpenseDate } from './expenseCapture.js'

function cents(value) {
  const text = String(value ?? '')
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(text)) return null
  const result = Math.round(Number(text) * 100)
  return Number.isSafeInteger(result) ? result : null
}

function effect(row) {
  const value = amountToCents(row.amount)
  if (value === null) return null
  if (['income', 'transfer_in'].includes(row.type)) return value
  if (['expense', 'transfer_out'].includes(row.type)) return -value
  return null
}

export function inStatementMonth(row, month = '') {
  return !month || row.date?.slice(0, 7) === month
}

export async function loadStatementImportKeys(client, userId, walletId) {
  const identity = await client.auth.getUser()
  if (identity.error || identity.data?.user?.id !== userId)
    throw new Error('Sign in again before checking statement imports.')
  const rows = []
  let count = null
  while (true) {
    const result = await client
      .from('statement_import_rows')
      .select('import_key,original', { count: 'exact' })
      .eq('user_id', userId)
      .eq('wallet_id', walletId)
      .order('id')
      .range(rows.length, rows.length + 999)
    if (
      result.error ||
      !Array.isArray(result.data) ||
      !Number.isSafeInteger(result.count) ||
      (count !== null && count !== result.count)
    )
      throw new Error('Could not check complete import history. Reload before importing.')
    count = result.count
    rows.push(...result.data)
    if (rows.length === count) return rows
    if (!result.data.length || rows.length > count || rows.length >= 50000)
      throw new Error('Import history is incomplete or too large. Reload before importing.')
  }
}

export function monthlyStatementPlan({
  rows,
  wallet,
  history = [],
  movements = [],
  imports = [],
  month = '',
  overview = null,
}) {
  const scope = rows.filter((row) => inStatementMonth(row, month))
  const selected = scope.filter((row) => row.include)
  const dates = scope
    .map((row) => row.date)
    .filter(isValidExpenseDate)
    .sort()
  const start = month ? `${month}-01` : dates[0] || null
  const end = month
    ? new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0))
        .toISOString()
        .slice(0, 10)
    : dates.at(-1) || null
  const known = new Map(imports.map((row) => [row.import_key, row.original]))
  const added = [],
    seen = new Set()
  let duplicates = 0,
    conflicts = 0,
    similar = 0
  for (const row of selected) {
    const prior = known.get(row.importKey)
    if (seen.has(row.importKey)) conflicts++
    seen.add(row.importKey)
    if (prior) {
      duplicates++
      if (cents(prior.amount) !== cents(row.amount) || prior.date !== row.date) conflicts++
      continue
    }
    added.push(row)
    const match = row.type.startsWith('transfer')
      ? movements.some(
          (item) =>
            item.wallet_id === wallet?.id &&
            item.entry_date === row.date &&
            cents(item.amount) === effect(row),
        )
      : history.some(
          (item) =>
            (item.wallet_id === wallet?.id || !item.wallet_id) &&
            item.transaction_date === row.date &&
            item.type === row.type &&
            cents(item.amount) === cents(row.amount),
        )
    if (match && !row.allowSimilar) similar++
  }
  const valid = selected.every((row) => isValidExpenseDate(row.date) && effect(row) !== null)
  const atDate = (date, exclusive = false) => {
    if (!wallet || !date || cents(wallet.opening_balance) === null) return null
    let total = cents(wallet.opening_balance)
    for (const row of history)
      if (
        row.wallet_id === wallet.id &&
        (exclusive ? row.transaction_date < date : row.transaction_date <= date)
      ) {
        const value = effect(row)
        if (value === null) return null
        total += value
        if (!Number.isSafeInteger(total)) return null
      }
    for (const row of movements)
      if (
        row.wallet_id === wallet.id &&
        (exclusive ? row.entry_date < date : row.entry_date <= date)
      ) {
        const value = cents(row.amount)
        if (value === null) return null
        total += value
        if (!Number.isSafeInteger(total)) return null
      }
    return total
  }
  const opening = atDate(start, true),
    recordedClosing = atDate(end)
  const net = valid ? added.reduce((sum, row) => sum + effect(row), 0) : null
  const source = month ? overview?.months?.find((item) => item.month === month) : overview
  const comparisonDate = source?.periodEnd
  const comparisonBook = atDate(comparisonDate)
  const projectedAtSource =
    valid && comparisonBook !== null
      ? comparisonBook +
        added.filter((row) => row.date <= comparisonDate).reduce((sum, row) => sum + effect(row), 0)
      : null
  const sourceClosing =
    source?.closingBalance === null || source?.closingBalance === undefined
      ? null
      : cents(source.closingBalance)
  const difference =
    projectedAtSource !== null && sourceClosing !== null
      ? (projectedAtSource - sourceClosing) / 100
      : null
  const received = added.reduce((sum, row) => sum + (effect(row) > 0 ? effect(row) : 0), 0) / 100
  const sent = added.reduce((sum, row) => sum + (effect(row) < 0 ? -effect(row) : 0), 0) / 100
  return {
    start,
    end,
    selected: selected.length,
    newRows: added.length,
    duplicates,
    conflicts,
    similar,
    moneyReceived: received,
    moneySent: sent,
    net: net === null ? null : net / 100,
    opening: opening === null ? null : opening / 100,
    projectedClosing:
      recordedClosing === null || net === null ? null : (recordedClosing + net) / 100,
    sourceClosing: sourceClosing === null ? null : sourceClosing / 100,
    comparisonDate,
    difference,
    balanceMismatch:
      difference !== null && Math.abs(difference) > (source?.closingPrecision || 0.01) / 2,
  }
}

export function recordedFunds(wallets, unassigned = []) {
  let total = 0
  for (const wallet of wallets) {
    const value = cents(wallet.balance)
    if (value === null) throw new Error('A recorded account balance could not be read.')
    total += value
    if (!Number.isSafeInteger(total))
      throw new Error('Recorded funds exceed the supported precision.')
  }
  for (const row of unassigned) {
    // An unassigned entry may already be represented by an account's opening
    // balance. Never add it again to established account funds.
    if (wallets.length) break
    if (row.wallet_id) continue
    const value = effect(row)
    if (value === null) throw new Error('An unassigned transaction could not be read.')
    total += value
    if (!Number.isSafeInteger(total))
      throw new Error('Recorded funds exceed the supported precision.')
  }
  return total / 100
}
