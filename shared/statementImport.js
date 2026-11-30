import { amountToCents, isValidExpenseDate, suggestExpenseCategory } from './expenseCapture.js'
import { invokeDocumentExtraction } from './documentExtraction.js'

const GENERIC_WORDS = new Set(
  'momo payment payments sent received transaction transactions transfer transfers credit debit number removed bank reference ref the and for from with this that into'.split(
    ' ',
  ),
)
const tokens = (text) => [
  ...new Set(
    String(text)
      .toLowerCase()
      .replace(/\d+/g, ' ')
      .match(/[a-z]{2,}/g)
      ?.filter((word) => !GENERIC_WORDS.has(word)) || [],
  ),
]

// Account-local multinomial Naive Bayes. Training examples are the user's saved
// category choices; no history or learned parameters leave the device.
export function learnStatementCategory(description, type, categories, history = []) {
  if (!['income', 'expense'].includes(type))
    return { categoryId: '', method: type.startsWith('transfer') ? 'transfer' : 'unclassified' }
  const available = categories.filter((category) => category.type === type)
  const label = String(description)
    .trim()
    .toLowerCase()
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
  const expenseDefaults = {
    'momo payment sent': 'food',
    'momo payment send': 'food',
    'other bank': 'bills',
    'other banks': 'bills',
  }
  const preferredName = type === 'expense' ? expenseDefaults[label] : ''
  const preferred = available.find(
    (category) => preferredName && category.name.trim().toLowerCase() === preferredName,
  )
  if (preferred) return { categoryId: preferred.id, method: 'preferred' }
  const fallback = () => {
    const rules =
      type === 'income'
        ? [
            { words: /\b(salary|payroll|wages)\b/i, names: /salary|wages|employment/i },
            { words: /\b(dividend|interest)\b/i, names: /investment|interest|dividend/i },
            { words: /\b(sales|business|revenue)\b/i, names: /business|sales/i },
            { words: /\bgift\b/i, names: /gift/i },
          ]
        : [
            {
              words:
                /^(?:fee|fees)\b|\b(?:transaction fees?|service charges?|bank charges?|processing fees?)\b/i,
              names: /fee|bank charge|service charge/i,
            },
            {
              words: /\b(electricity|airtime|data bundle|water bill)\b/i,
              names: /utilit|bill|electricity|internet|data/i,
            },
          ]
    const matched = rules.find(
      (rule) =>
        rule.words.test(description) &&
        available.some((category) => rule.names.test(category.name)),
    )
    const categoryId = matched
      ? available.find((category) => matched.names.test(category.name)).id
      : suggestExpenseCategory(description, categories, type)
    if (categoryId) return { categoryId, method: 'keywords' }
    const bills = available.find(
      (category) => type === 'expense' && category.name.trim().toLowerCase() === 'bills',
    )
    return bills
      ? { categoryId: bills.id, method: 'default' }
      : { categoryId: '', method: 'uncategorized' }
  }
  const samples = history.filter(
    (row) => row.type === type && available.some((category) => category.id === row.category_id),
  )
  const words = tokens(description)
  const vocabulary = new Set(samples.flatMap((row) => tokens(row.description)))
  if (samples.length < 3 || !words.some((word) => vocabulary.has(word))) return fallback()
  const scores = available
    .map((category) => {
      const rows = samples.filter((row) => row.category_id === category.id)
      const counts = new Map()
      for (const row of rows)
        for (const word of tokens(row.description)) counts.set(word, (counts.get(word) || 0) + 1)
      const total = [...counts.values()].reduce((sum, count) => sum + count, 0)
      const score =
        Math.log((rows.length + 1) / (samples.length + available.length)) +
        words
          .filter((word) => vocabulary.has(word))
          .reduce(
            (sum, word) =>
              sum + Math.log(((counts.get(word) || 0) + 1) / (total + vocabulary.size)),
            0,
          )
      return { categoryId: category.id, score }
    })
    .sort((a, b) => b.score - a.score)
  const probability =
    1 / scores.reduce((sum, row) => sum + Math.exp(row.score - scores[0].score), 0)
  if (probability < 0.75) return fallback()
  return { categoryId: scores[0].categoryId, method: 'learned' }
}

export function prepareStatement(statement, { currency, categories, history = [] }) {
  if (statement.currency !== currency)
    throw new Error(
      `This statement uses ${statement.currency || 'an unknown currency'}. Import only statements in ${currency}; amounts are never converted automatically.`,
    )
  if (
    !statement.complete ||
    !Array.isArray(statement.transactions) ||
    !statement.transactions.length ||
    statement.transactions.length > 500
  )
    throw new Error(
      'The statement is incomplete. Upload a smaller statement with all pages readable.',
    )
  const occurrences = new Map()
  // The extractor emits a separate "Transaction fee · …" row with its
  // payment reference. Keep the existing :1 payment / :2 fee identifiers
  // even when an overlapping document starts at the fee or reverses order.
  const isSeparateFee = (row) => /^transaction fee(?:\s|$|·)/i.test(row.description.trim())
  const feeReferences = new Set(
    statement.transactions
      .filter((row) => row.reference && isSeparateFee(row))
      .map((row) => row.reference),
  )
  return statement.transactions.map((row) => {
    const identity = JSON.stringify([row.date, row.amount, row.description.trim().toLowerCase()])
    const separateFee = row.reference && feeReferences.has(row.reference)
    const occurrenceKey = row.reference
      ? `ref:${row.reference}${separateFee ? (isSeparateFee(row) ? ':fee' : ':payment') : ''}`
      : identity
    const count = (occurrences.get(occurrenceKey) || 0) + 1
    occurrences.set(occurrenceKey, count)
    const occurrence = separateFee ? count * 2 - (isSeparateFee(row) ? 0 : 1) : count
    const learned = learnStatementCategory(row.description, row.type, categories, history)
    const suggested = categories.find(
      (category) =>
        ['income', 'expense'].includes(row.type) &&
        category.id === row.suggestedCategoryId &&
        category.type === row.type,
    )
    const categorySuggestion = ['learned', 'preferred'].includes(learned.method)
      ? learned
      : suggested
        ? { categoryId: suggested.id, method: 'statement AI' }
        : learned
    return {
      ...row,
      amount: row.amount === null ? '' : Number(row.amount).toFixed(2),
      importKey: row.reference
        ? `ref:${row.reference}:${occurrence}`
        : `row:${identity}:${occurrence}`,
      ...categorySuggestion,
      include: row.type !== 'unknown',
      reviewed: row.confidence === 'high' && row.type !== 'unknown',
      allowSimilar: false,
    }
  })
}
export function validateStatementRows(rows, categories) {
  const selected = rows.filter((row) => row.include)
  if (!selected.length) return 'Select at least one transaction.'
  for (const row of selected) {
    if (
      !row.reviewed ||
      !amountToCents(row.amount) ||
      !isValidExpenseDate(row.date) ||
      !row.description.trim() ||
      row.description.length > 500 ||
      !['expense', 'income', 'transfer_in', 'transfer_out'].includes(row.type)
    )
      return 'Review the highlighted transactions, amounts, dates and types.'
    if (
      ['income', 'expense'].includes(row.type) &&
      !categories.some((category) => category.id === row.categoryId && category.type === row.type)
    )
      return 'Choose a category for each income or expense.'
  }
  return ''
}

// Preserve original row indices so editing a filtered view cannot update a
// different transaction. Filtering never alters inclusion or save selection.
export function statementReviewRows(
  rows,
  { search = '', filter = 'all', priorKeys = new Set() } = {},
) {
  const query = search.trim().toLowerCase()
  return rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => {
      if (
        query &&
        !`${row.description} ${row.reference || ''} ${row.date || ''}`.toLowerCase().includes(query)
      )
        return false
      if (filter === 'duplicates') return row.include && priorKeys.has(row.importKey)
      if (
        ['unreviewed', 'uncategorized', 'unknown'].includes(filter) &&
        priorKeys.has(row.importKey)
      )
        return false
      if (filter === 'unreviewed') return row.include && !row.reviewed
      if (filter === 'unknown') return row.type === 'unknown'
      if (filter === 'uncategorized')
        return row.include && ['income', 'expense'].includes(row.type) && !row.categoryId
      if (filter === 'direction')
        return (
          row.reviewNotes?.some((note) => note.startsWith('Direction-only suggestion:')) || false
        )
      if (filter === 'balance')
        return row.reviewNotes?.some((note) => /balance|charges are included/i.test(note)) || false
      return true
    })
}

const normalizeDescription = (description) =>
  String(description || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')

const groupKey = (row) => JSON.stringify([row.type, normalizeDescription(row.description)])

export function statementCategoryGroups(entries, categories, history = [], priorKeys = new Set()) {
  const groups = new Map()
  for (const { row, index } of entries) {
    if (!row.include || priorKeys.has(row.importKey) || !['expense', 'income'].includes(row.type))
      continue
    const description = normalizeDescription(row.description)
    const merchantWords = tokens(description).filter(
      (word) =>
        !/^(?:other|bank[s]?|network[s]?|cash|deposit|withdrawal|fee[s]?|charge[s]?|adjustment|balance|unknown|airtime|tax|levy|mobile|money|wallet|account|via|using|paid|purchase|merchant|service|chargeback|refund|pos|ussd|mtn|telecel|ecash|international|local|online|bill[s]?|utility|utilities|topup|top|bundle|data|card)$/.test(
          word,
        ),
    )
    if (!merchantWords.length || /^(?:transaction fee|service charge|tax)\b/.test(description))
      continue
    const key = groupKey(row)
    if (!groups.has(key))
      groups.set(key, { key, label: row.description.trim(), type: row.type, indices: [] })
    groups.get(key).indices.push(index)
  }

  const savedChoices = new Map()
  const validCategories = new Map(categories.map((category) => [category.id, category.type]))
  for (const row of history) {
    const key = groupKey(row)
    if (!groups.has(key)) continue
    if (validCategories.get(row.category_id) !== row.type) continue
    if (!savedChoices.has(key)) savedChoices.set(key, new Set())
    savedChoices.get(key).add(row.category_id)
  }
  return [...groups.values()]
    .filter((group) => group.indices.length > 1)
    .map((group) => {
      const choices = savedChoices.get(group.key)
      return { ...group, suggestedCategoryId: choices?.size === 1 ? [...choices][0] : '' }
    })
    .sort(
      (left, right) =>
        right.indices.length - left.indices.length || left.label.localeCompare(right.label),
    )
}

// Batch by source wording, not inferred merchant identity or purchase purpose.
// Generic MoMo descriptions are useful batches only after the user picks a category.
export function statementCategoryBatches(entries, categories, priorKeys = new Set()) {
  const groups = new Map()
  for (const { row, index } of entries) {
    if (
      !row.include ||
      priorKeys.has(row.importKey) ||
      !['expense', 'income'].includes(row.type) ||
      categories.some((c) => c.id === row.categoryId && c.type === row.type)
    )
      continue
    const fee = /^transaction fees?\b/i.test(row.description.trim())
    const label = fee ? 'Transaction fees' : row.description.trim() || 'Description missing'
    const key = JSON.stringify([row.type, fee ? 'transaction-fees' : normalizeDescription(label)])
    if (!groups.has(key)) groups.set(key, { key, label, type: row.type, indices: [], total: 0 })
    const group = groups.get(key)
    group.indices.push(index)
    group.total += amountToCents(row.amount) || 0
  }
  return [...groups.values()]
    .map((g) => ({ ...g, total: g.total / 100 }))
    .sort((a, b) => b.indices.length - a.indices.length || a.label.localeCompare(b.label))
}

export function applyStatementBatches(rows, categories, batches, choices, priorKeys = new Set()) {
  let updated = rows,
    changed = 0
  for (const batch of batches) {
    const categoryId = choices[batch.key] || choices[`type:${batch.type}`]
    if (!categoryId) continue
    if (!categories.some((c) => c.id === categoryId && c.type === batch.type))
      throw new Error('Choose a category matching each batch type.')
    const indices = batch.indices.filter(
      (index) => rows[index] && !priorKeys.has(rows[index].importKey),
    )
    const result = applyStatementCategory(updated, categories, categoryId, indices, {
      onlyUncategorized: true,
    })
    updated = result.rows
    changed += result.changed
  }
  return { rows: updated, changed }
}

export function statementPreviewTotals(rows) {
  const cents = { income: 0, expense: 0, transfer_in: 0, transfer_out: 0 }
  for (const row of rows) {
    if (row.include && Object.hasOwn(cents, row.type))
      cents[row.type] += amountToCents(row.amount) || 0
  }
  return Object.fromEntries(Object.entries(cents).map(([type, value]) => [type, value / 100]))
}

// Describe only new selected activity. Previously imported references cannot
// inflate the snapshot, and unknown directions cannot become money totals.
export function statementImportInsights(rows, categories = [], priorKeys = new Set()) {
  const fresh = rows.filter((row) => !priorKeys.has(row.importKey))
  const selected = fresh.filter((row) => row.include)
  let received = 0,
    sent = 0,
    fees = 0,
    largest = null,
    complete = true
  for (const row of selected) {
    const amount = amountToCents(row.amount)
    if (!amount || !['income', 'expense', 'transfer_in', 'transfer_out'].includes(row.type)) {
      complete = false
      continue
    }
    if (['income', 'transfer_in'].includes(row.type)) received += amount
    else {
      sent += amount
      if (!largest || amount > largest.cents)
        largest = { cents: amount, date: row.date, description: row.description }
      if (
        row.type === 'expense' &&
        /^(?:transaction fees?|service (?:fees?|charges?)|bank charges?|tax)(?:\b| ·)/i.test(
          row.description.trim(),
        )
      )
        fees += amount
    }
  }
  const categorized = (row) =>
    categories.some((category) => category.id === row.categoryId && category.type === row.type)
  return {
    received: complete ? received / 100 : null,
    sent: complete ? sent / 100 : null,
    fees: complete ? fees / 100 : null,
    largest:
      complete && largest
        ? { amount: largest.cents / 100, date: largest.date, description: largest.description }
        : null,
    selected: selected.length,
    needsReview: selected.filter((row) => !row.reviewed).length,
    uncategorized: selected.filter(
      (row) => ['income', 'expense'].includes(row.type) && !categorized(row),
    ).length,
    unknown: fresh.filter((row) => row.type === 'unknown').length,
    duplicates: rows.filter((row) => row.include && priorKeys.has(row.importKey)).length,
    complete,
  }
}

export function applyStatementCategory(
  rows,
  categories,
  categoryId,
  indices,
  { onlyUncategorized = true } = {},
) {
  const category = categories.find(
    (item) => item.id === categoryId && ['income', 'expense'].includes(item.type),
  )
  if (!category) throw new Error('Choose an existing income or expense category.')
  const selected = new Set(
    indices.filter((index) => Number.isInteger(index) && index >= 0 && index < rows.length),
  )
  let changed = 0
  const updated = rows.map((row, index) => {
    if (
      !selected.has(index) ||
      !row.include ||
      row.type !== category.type ||
      (onlyUncategorized && row.categoryId) ||
      row.categoryId === category.id
    )
      return row
    changed++
    return { ...row, categoryId: category.id, method: 'bulk', reviewed: false }
  })
  return { rows: updated, changed }
}

export async function loadStatementData(client, userId) {
  const identity = await client.auth.getUser()
  if (identity.error || identity.data?.user?.id !== userId)
    throw new Error('Sign in again before importing.')
  const [wallets, categories, profile] = await Promise.all([
    client.rpc('get_wallet_balances'),
    client.from('categories').select('id,name,type').eq('user_id', userId),
    client.from('profiles').select('currency,financial_data_epoch').eq('id', userId).single(),
  ])
  for (const result of [wallets, categories, profile])
    if (result.error)
      throw new Error(
        'Could not load statement accounts. Check your connection and database setup.',
      )
  const history = []
  // Paginate so platform summaries and training do not silently omit older rows.
  let expectedCount = null
  for (let offset = 0; ;) {
    const result = await client
      .from('transactions')
      .select('id,wallet_id,type,amount,description,transaction_date,category_id', {
        count: 'exact',
      })
      .eq('user_id', userId)
      .order('id')
      .range(offset, offset + 999)
    if (result.error) throw new Error('Could not load transaction history.')
    if (
      !Array.isArray(result.data) ||
      !Number.isSafeInteger(result.count) ||
      (expectedCount !== null && result.count !== expectedCount)
    )
      throw new Error('Transaction history changed. Reload before importing.')
    expectedCount = result.count
    history.push(...result.data)
    if (history.length === expectedCount) break
    if (!result.data.length || history.length > expectedCount)
      throw new Error('Transaction history is incomplete.')
    offset += result.data.length
    if (history.length >= 50000)
      throw new Error('This account is too large for statement analysis on this device.')
  }
  const movements = []
  let movementCount = null
  while (true) {
    const result = await client
      .from('wallet_entries')
      .select('id,wallet_id,amount,entry_date,kind', { count: 'exact' })
      .eq('user_id', userId)
      .order('id')
      .range(movements.length, movements.length + 999)
    if (
      result.error ||
      !Array.isArray(result.data) ||
      !Number.isSafeInteger(result.count) ||
      (movementCount !== null && movementCount !== result.count)
    )
      throw new Error('Could not load complete account movements. Reload before importing.')
    movementCount = result.count
    movements.push(...result.data)
    if (movements.length === movementCount) break
    if (!result.data.length || movements.length > movementCount || movements.length >= 50000)
      throw new Error('Account movement history is incomplete or too large.')
  }
  return {
    movements,
    wallets: wallets.data || [],
    categories: categories.data || [],
    currency: profile.data.currency || 'GHS',
    epoch: profile.data.financial_data_epoch,
    history,
  }
}

export async function extractStatement(client, { base64, mimeType, currency }) {
  const { data, error } = await invokeDocumentExtraction(client, 'extract-statement', {
    body: { base64, mimeType, currency },
  })
  if (error) {
    let detail
    try {
      detail = (await error.context.json()).error
    } catch {
      /* generic fallback */
    }
    throw new Error(
      detail || 'Statement reading is temporarily unavailable. Please try again later.',
    )
  }
  return data
}
export async function saveStatement(client, { walletId, epoch, currency, rows, categories }) {
  const problem = validateStatementRows(rows, categories)
  if (problem) throw new Error(problem)
  if (!walletId) throw new Error('Choose the statement account.')
  const { data, error } = await client.rpc('import_statement', {
    p_wallet_id: walletId,
    p_epoch: epoch,
    p_currency: currency,
    p_rows: rows
      .filter((row) => row.include)
      .map(({ importKey, type, amount, date, description, categoryId, allowSimilar }) => ({
        importKey,
        type,
        amount,
        date,
        description,
        categoryId,
        allowSimilar,
      })),
  })
  if (error)
    throw new Error(
      error.code === 'P0001'
        ? error.message
        : 'Could not import the statement. Please retry. Previously imported entries will be skipped.',
    )
  const expected = rows.filter((row) => row.include).length
  if (
    !data ||
    !Number.isSafeInteger(data.saved) ||
    !Number.isSafeInteger(data.skipped) ||
    data.saved < 0 ||
    data.skipped < 0 ||
    data.saved + data.skipped !== expected
  )
    throw new Error(
      'Could not confirm all statement transactions. Keep this preview and retry; imported references prevent duplicate entries.',
    )
  return data
}
export function statementSummary(history, walletId = '') {
  const rows = history.filter((row) => !walletId || row.wallet_id === walletId)
  const income =
    rows
      .filter((row) => row.type === 'income')
      .reduce((sum, row) => sum + Math.round(Number(row.amount) * 100), 0) / 100
  const expenses =
    rows
      .filter((row) => row.type === 'expense')
      .reduce((sum, row) => sum + Math.round(Number(row.amount) * 100), 0) / 100
  return { income, expenses, net: Math.round((income - expenses) * 100) / 100, count: rows.length }
}

export function hasSimilarStatementRow(data, account, row) {
  if (row.type === 'transfer_in' || row.type === 'transfer_out')
    return (data.movements || []).some(
      (item) =>
        item.wallet_id === account &&
        item.entry_date === row.date &&
        Number(item.amount) === Number(row.amount) * (row.type === 'transfer_out' ? -1 : 1),
    )
  return data.history.some(
    (item) =>
      (item.wallet_id === account || !item.wallet_id) &&
      item.transaction_date === row.date &&
      Number(item.amount) === Number(row.amount) &&
      item.type === row.type,
  )
}
