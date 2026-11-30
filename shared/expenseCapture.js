// Shared, dependency-free expense drafts. Parsing proposes entries; it never saves them.
export const MAX_EXPENSE_ROWS = 100
export const MAX_CAPTURE_TEXT = 200_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const MONEY = /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/
const CURRENCY_ALIASES = {
  GHS: ['ghs', 'gh₵', '₵', 'cedi', 'cedis'],
  USD: ['usd', 'us$', '$', 'dollar', 'dollars'],
  EUR: ['eur', '€', 'euro', 'euros'],
  GBP: ['gbp', '£', 'pound', 'pounds'],
}
const CURRENCY_PATTERN = '(?:GH₵|GHS|₵|cedis?|USD|US\\$|\\$|dollars?|EUR|€|euros?|GBP|£|pounds?)'
const AMOUNT_PATTERN = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?'
const DEFAULT_KEYWORDS = [
  {
    names: /food|grocer|dining|restaurant|meal/i,
    words:
      /\b(lunch|dinner|breakfast|food|rice|bread|milk|groceries|grocery|meal|restaurant|coffee|snack|water)\b/i,
  },
  {
    names: /transport|travel|fuel/i,
    words: /\b(transport|taxi|uber|bolt|bus|trotro|tro-tro|fuel|petrol|fare|parking)\b/i,
  },
  {
    names: /bills|utilit|internet|data/i,
    words: /\b(data|airtime|internet|electricity|water bill|phone|wifi|wi-fi|utility)\b/i,
  },
  { names: /hous|rent/i, words: /\b(rent|housing|mortgage)\b/i },
  { names: /health|medic/i, words: /\b(medicine|medical|doctor|hospital|pharmacy|medication)\b/i },
  { names: /educat|school/i, words: /\b(school|tuition|books|textbook|education)\b/i },
  { names: /entertain/i, words: /\b(cinema|movie|netflix|spotify|game|concert)\b/i },
  {
    names: /shop|personal/i,
    words: /\b(soap|toiletries|clothes|shirt|shoes|shopping|detergent)\b/i,
  },
]

export function localDate(date = new Date()) {
  const value = date instanceof Date ? date : new Date(date)
  if (!Number.isFinite(value.getTime())) throw new Error('Choose a valid date.')
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
}

export function isValidExpenseDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ''))) return false
  const date = new Date(`${value}T12:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function uuid() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
  const bytes = new Uint8Array(16)
  if (typeof globalThis.crypto?.getRandomValues === 'function')
    globalThis.crypto.getRandomValues(bytes)
  else {
    // Record identifiers are not secrets. Native runtimes without Web Crypto still
    // need stable UUIDs; uniqueness is enforced again by the transaction primary key.
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const value = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`
}

export function newExpenseDraft(input = {}) {
  return {
    id: uuid(),
    type: 'expense',
    amount: '',
    categoryId: '',
    walletId: '',
    description: '',
    transactionDate: localDate(),
    ...input,
  }
}

export function amountToCents(value) {
  const text = String(value ?? '').trim()
  if (!MONEY.test(text)) return null
  const [whole, fraction = ''] = text.split('.')
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(result) && result > 0 && result < 1_000_000_000_000 ? result : null
}

function shiftDate(date, days) {
  const value = new Date(`${date}T12:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

function normalize(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function suggestExpenseCategory(description, categories = [], type = 'expense') {
  const available = categories.filter((category) => category.type === type)
  const text = normalize(description)
  const exact = available.find((category) => normalize(category.name) === text)
  if (exact) return exact.id
  const named = available.find((category) => {
    const name = normalize(category.name)
    return (
      name && new RegExp(`(?:^| )${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: |$)`).test(text)
    )
  })
  if (named) return named.id
  for (const keyword of DEFAULT_KEYWORDS) {
    if (!keyword.words.test(text)) continue
    const category = available.find((item) => keyword.names.test(item.name))
    if (category) return category.id
  }
  return ''
}

function currenciesIn(text) {
  const result = new Set()
  for (const match of String(text).matchAll(new RegExp(CURRENCY_PATTERN, 'gi'))) {
    const preceding = text[match.index - 1] || ''
    const following = text[match.index + match[0].length] || ''
    if (/\p{L}/u.test(preceding) || /\p{L}/u.test(following)) continue
    const token = match[0].toLowerCase()
    for (const [currency, aliases] of Object.entries(CURRENCY_ALIASES))
      if (aliases.includes(token)) result.add(currency)
  }
  return [...result]
}

function checkCurrency(text, currency, warnings, label) {
  const found = currenciesIn(text)
  if (found.some((value) => value !== currency)) {
    warnings.push(
      `${label}: currency differs from ${currency}. Convert the amount yourself before adding it.`,
    )
    return false
  }
  return true
}

function captureDate(text, referenceDate) {
  const explicit = text.match(/\b(\d{4}-\d{2}-\d{2})\b/)
  const yesterday = /\byesterday\b/i.test(text)
  const today = /\btoday\b/i.test(text)
  if (explicit)
    return {
      date: isValidExpenseDate(explicit[1]) ? explicit[1] : '',
      clean: text.replace(explicit[0], ' '),
      ambiguous: false,
      explicit: true,
    }
  if (yesterday)
    return {
      date: shiftDate(referenceDate, -1),
      clean: text.replace(/\byesterday\b/gi, ' '),
      ambiguous: false,
      explicit: true,
    }
  if (today)
    return {
      date: referenceDate,
      clean: text.replace(/\btoday\b/gi, ' '),
      ambiguous: false,
      explicit: true,
    }
  // Numeric short dates vary by locale, and words such as "last Friday" need
  // deliberate user review rather than a guessed date.
  const ambiguous =
    /\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b|\b\d{1,2}\.\d{1,2}\.\d{2,4}\b|\b(last|next)\s+(?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(
      text,
    )
  return { date: referenceDate, clean: text, ambiguous }
}

function cleanDescription(text) {
  return text
    .replace(new RegExp(CURRENCY_PATTERN, 'gi'), ' ')
    .replace(
      /^\s*(?:(?:and|then|also|i|we)\s+)*(?:(?:spent|paid|bought|purchased|expense|cost|was|for|on|at)\s+)*/i,
      '',
    )
    .replace(/^\s*[-:–]+\s*|\s*[-:–]+\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseSegment(segment, date, categories) {
  const text = segment.trim()
  if (!text) return null
  // Never mistake receipt totals, account numbers, or balances for new spending.
  if (
    /^\s*(?:grand\s+total|sub\s*total|total|balance|available balance|reference|ref\b|account|phone|tel\b|invoice\s*(?:no|number|#)|receipt\s*(?:no|number|#))/i.test(
      text,
    )
  )
    return null
  // Payment alerts carry many numeric fields. Only accept an explicit paid/spent
  // clause, leaving complete message import to review or receipt extraction.
  if (/\b(?:balance|reference|account|transaction\s*id|ref\s*[:#])\b/i.test(text)) return null
  const stripped = text.replace(new RegExp(CURRENCY_PATTERN, 'gi'), ' ').trim()
  const amounts = [
    ...stripped.matchAll(new RegExp(`(?<![\\d.])(${AMOUNT_PATTERN})(?![\\d.])`, 'g')),
  ]
  if (amounts.length !== 1) return null
  const amount = amounts[0][1].replaceAll(',', '')
  if (amountToCents(amount) === null) return null
  const match = amounts[0]
  const before = stripped.slice(0, match.index)
  if (/[-−(]\s*$/.test(before)) return null
  const after = stripped.slice(match.index + match[0].length)
  // A number embedded within an identifier, multiplication, range, percentage,
  // or quantity is insufficient evidence of an amount.
  if (
    (/[\p{L}\d_-]$/u.test(before.trimEnd()) && !/\s$/.test(before)) ||
    /^[\p{L}\d_%]/u.test(after) ||
    /[×*=]|\bqty\b|\bquantity\b/i.test(stripped)
  )
    return null
  const description = cleanDescription(`${before} ${after}`)
  if (!description || !/[\p{L}]/u.test(description) || description.length > 500) return null
  return newExpenseDraft({
    amount,
    description,
    transactionDate: date,
    categoryId: suggestExpenseCategory(description, categories),
  })
}

export function parseExpenseText(
  text,
  { categories = [], referenceDate = localDate(), currency = 'GHS' } = {},
) {
  const rows = []
  const warnings = []
  if (typeof text !== 'string' || !text.trim())
    return { rows, warnings: ['Enter the expenses you want to add.'] }
  if (text.length > MAX_CAPTURE_TEXT)
    return { rows, warnings: ['Use a smaller message or import file.'] }
  if (!isValidExpenseDate(referenceDate))
    return { rows, warnings: ['Choose a valid reference date.'] }
  if (!CURRENCY_ALIASES[currency]) return { rows, warnings: ['Choose a supported currency.'] }
  // Commas between thousands remain intact. Newlines, semicolons, and conjunctions
  // separate expenses, while a sentence's relative date carries to its clauses.
  if (/\d,\d{1,2}(?!\d)/.test(text))
    return {
      rows,
      warnings: [
        'Use a decimal point for cents, for example 30.50. Commas can separate expenses or thousands.',
      ],
    }
  const segments = text
    .trim()
    .replace(/,(?!\d{3}(?:\D|$))/g, '\n')
    .split(/\r?\n|;|\s+and\s+|\s+then\s+/i)
  let currentDate = referenceDate
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index].trim()
    if (!segment) continue
    const date = captureDate(segment, referenceDate)
    if (!date.date || date.ambiguous) {
      warnings.push(`Entry ${index + 1}: choose an explicit date in YYYY-MM-DD format.`)
      continue
    }
    if (date.explicit) currentDate = date.date
    if (!date.clean.trim()) continue
    if (!checkCurrency(segment, currency, warnings, `Entry ${index + 1}`)) continue
    const row = parseSegment(date.clean, currentDate, categories)
    if (!row) {
      warnings.push(
        `Could not confidently read “${segment.slice(0, 100)}”. Add or correct it manually.`,
      )
      continue
    }
    rows.push(row)
    if (rows.length === MAX_EXPENSE_ROWS) {
      if (index < segments.length - 1)
        warnings.push(
          `Only ${MAX_EXPENSE_ROWS} expenses can be reviewed at once. Import the remainder separately.`,
        )
      break
    }
  }
  if (!rows.length && !warnings.length)
    warnings.push('No expenses were found. Try “Lunch 30” or add a row manually.')
  return { rows, warnings }
}

function readDelimited(text, separator) {
  const records = []
  let record = []
  let field = ''
  let quoted = false
  let afterQuote = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"'
        index += 1
      } else if (char === '"') {
        quoted = false
        afterQuote = true
      } else field += char
      continue
    }
    if (char === '"') {
      if (field.trim() || afterQuote) throw new Error('Quotes must surround an entire cell.')
      quoted = true
    } else if (char === separator) {
      record.push(field)
      field = ''
      afterQuote = false
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1
      record.push(field)
      if (record.some((cell) => cell.trim())) records.push(record)
      record = []
      field = ''
      afterQuote = false
    } else {
      if (afterQuote && char.trim()) throw new Error('Unexpected text after a quoted cell.')
      if (!afterQuote) field += char
    }
  }
  if (quoted) throw new Error('A quoted cell is missing its closing quote.')
  record.push(field)
  if (record.some((cell) => cell.trim())) records.push(record)
  return records
}

const COLUMN_ALIASES = {
  amount: ['amount', 'value', 'cost', 'price', 'expense', 'debit', 'total'],
  description: [
    'description',
    'details',
    'item',
    'expense description',
    'merchant',
    'name',
    'narration',
    'note',
    'notes',
  ],
  transactionDate: [
    'date',
    'transaction date',
    'transactiondate',
    'transaction_date',
    'payment date',
  ],
  categoryId: ['category', 'category name', 'categoryid', 'category_id'],
  currency: ['currency', 'currency code'],
  type: ['type', 'transaction type'],
}

function mappedColumns(headers, columnMap) {
  const columns = {}
  for (const [key, aliases] of Object.entries(COLUMN_ALIASES)) {
    if (columnMap && Object.hasOwn(columnMap, key)) {
      const supplied = columnMap[key]
      columns[key] = Number.isInteger(supplied) ? supplied : headers.indexOf(String(supplied))
    } else
      columns[key] = headers.findIndex((header) =>
        aliases.some((alias) => normalize(alias) === normalize(header)),
      )
  }
  return columns
}

export function parseExpenseImport(
  text,
  { categories = [], referenceDate = localDate(), currency = 'GHS', columnMap } = {},
) {
  const rows = []
  const warnings = []
  if (typeof text !== 'string' || !text.trim())
    return { rows, warnings: ['Paste rows or choose a CSV file.'], headers: [] }
  if (text.length > MAX_CAPTURE_TEXT)
    return {
      rows,
      warnings: ['The import is too large. Use a file smaller than 200 KB.'],
      headers: [],
    }
  if (!isValidExpenseDate(referenceDate))
    return { rows, warnings: ['Choose a valid reference date.'], headers: [] }
  const input = text.replace(/^\uFEFF/, '')
  let records
  try {
    records = readDelimited(input, input.includes('\t') ? '\t' : ',')
  } catch (error) {
    return { rows, warnings: [error.message], headers: [] }
  }
  if (!records.length) return { rows, warnings: ['No rows were found.'], headers: [] }
  const firstColumns = mappedColumns(records[0])
  const looksLikeHeader = records[0].every((cell) => amountToCents(cell.trim()) === null)
  const hasHeaders =
    Object.values(firstColumns).some((index) => index >= 0) || Boolean(columnMap) || looksLikeHeader
  const headers = hasHeaders
    ? records.shift().map((header) => header.trim())
    : ['Description', 'Amount', 'Date', 'Category']
  const columns = hasHeaders
    ? mappedColumns(headers, columnMap)
    : { description: 0, amount: 1, transactionDate: 2, categoryId: 3, currency: -1, type: -1 }
  if (columns.amount < 0 || columns.description < 0)
    return {
      rows,
      warnings: ['Map both an Amount and a Description column before importing.'],
      headers,
    }
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index]
    const label = `Row ${index + (hasHeaders ? 2 : 1)}`
    const cell = (key) => String(record[columns[key]] ?? '').trim()
    if (record.length !== headers.length && hasHeaders) {
      warnings.push(
        `${label}: the number of cells does not match the header. Correct the row before importing.`,
      )
      continue
    }
    const explicitCurrency = cell('currency').toUpperCase()
    if (explicitCurrency && explicitCurrency !== currency) {
      warnings.push(
        `${label}: currency differs from ${currency}. Convert the amount yourself before adding it.`,
      )
      continue
    }
    if (!checkCurrency(cell('amount'), currency, warnings, label)) continue
    const rawAmount = cell('amount').replace(new RegExp(CURRENCY_PATTERN, 'gi'), '').trim()
    if (rawAmount.includes(',') && !/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(rawAmount)) {
      warnings.push(`${label}: use a decimal point for cents and commas only for thousands.`)
      continue
    }
    const amount = rawAmount.replace(/,/g, '')
    const description = cell('description')
    const rawDate = cell('transactionDate') || referenceDate
    const date =
      rawDate.toLowerCase() === 'today'
        ? referenceDate
        : rawDate.toLowerCase() === 'yesterday'
          ? shiftDate(referenceDate, -1)
          : rawDate
    const type = cell('type').toLowerCase() || 'expense'
    if (type !== 'expense') {
      warnings.push(`${label}: only expense rows are supported in this import.`)
      continue
    }
    if (amountToCents(amount) === null) {
      warnings.push(`${label}: enter a positive amount with at most two decimal places.`)
      continue
    }
    if (!isValidExpenseDate(date)) {
      warnings.push(`${label}: use a valid date in YYYY-MM-DD format.`)
      continue
    }
    if (!description || description.length > 500) {
      warnings.push(`${label}: enter a description of 1–500 characters.`)
      continue
    }
    const categoryText = cell('categoryId')
    const category = categories.find(
      (item) =>
        item.type === 'expense' &&
        (item.id === categoryText || normalize(item.name) === normalize(categoryText)),
    )
    const categoryId = category?.id || suggestExpenseCategory(description, categories)
    if (categoryText && !category)
      warnings.push(
        `${label}: choose a category; “${categoryText.slice(0, 60)}” does not match your expense categories.`,
      )
    rows.push(
      newExpenseDraft({
        amount,
        description,
        transactionDate: date,
        categoryId: categoryText && !category ? '' : categoryId,
      }),
    )
    if (rows.length === MAX_EXPENSE_ROWS) {
      if (index < records.length - 1)
        warnings.push(
          `Only ${MAX_EXPENSE_ROWS} expenses can be reviewed at once. Import the remainder separately.`,
        )
      break
    }
  }
  return { rows, warnings, headers }
}

export function validateExpenseDrafts(rows, { categories = [], allowIncome = false } = {}) {
  const errors = []
  let totalCents = 0
  const ids = new Set()
  const add = (id, field, message) => errors.push({ id, field, message })
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_EXPENSE_ROWS) {
    add('', 'rows', `Add between 1 and ${MAX_EXPENSE_ROWS} expenses.`)
    return { errors, total: 0 }
  }
  for (const row of rows) {
    const id = row?.id || ''
    if (!UUID.test(id)) add(id, 'id', 'This draft has an invalid identifier. Create a new row.')
    else if (ids.has(id)) add(id, 'id', 'Each expense needs its own identifier.')
    ids.add(id)
    if (!(allowIncome ? ['expense', 'income'] : ['expense']).includes(row?.type))
      add(id, 'type', allowIncome ? 'Choose income or expense.' : 'Choose an expense.')
    const cents = amountToCents(row?.amount)
    if (cents === null)
      add(id, 'amount', 'Enter an amount greater than zero with up to two decimal places.')
    else totalCents += cents
    if (!isValidExpenseDate(row?.transactionDate))
      add(id, 'transactionDate', 'Choose a valid date in YYYY-MM-DD format.')
    if (typeof row?.description !== 'string' || row.description.trim().length > 500)
      add(id, 'description', 'Descriptions can be up to 500 characters.')
    if (!row?.categoryId) add(id, 'categoryId', 'Choose a category.')
    else if (
      categories.length &&
      !categories.some((category) => category.id === row.categoryId && category.type === row.type)
    )
      add(id, 'categoryId', 'Choose one of your expense categories.')
  }
  return { errors, total: totalCents / 100 }
}

export function validateTransactionDrafts(rows, options = {}) {
  return validateExpenseDrafts(rows, { ...options, allowIncome: true })
}

function duplicateKey(row) {
  const cents = amountToCents(row.amount)
  const date = row.transactionDate || row.transaction_date
  const description = normalize(row.description)
  const type = row.type || 'expense'
  return cents !== null && date && type === 'expense' ? `${date}|${cents}|${description}` : ''
}

export function findExpenseDuplicates(rows, existingRows = []) {
  const seen = new Set(existingRows.map(duplicateKey).filter(Boolean))
  const duplicates = []
  for (const row of rows) {
    const key = duplicateKey(row)
    if (key && seen.has(key)) duplicates.push(row.id)
    if (key) seen.add(key)
  }
  return duplicates
}
