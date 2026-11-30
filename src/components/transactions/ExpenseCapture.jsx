import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../ui/Icon.jsx'
import { requireSupabase } from '../../lib/supabaseClient.js'
import { formatCurrency } from '../../lib/formatCurrency.js'
import {
  findExpenseDuplicates,
  localDate,
  newExpenseDraft,
  parseExpenseImport,
  parseExpenseText,
  suggestExpenseCategory,
  validateExpenseDrafts,
} from '../../../shared/expenseCapture.js'
import { saveExpenseBatch } from '../../../shared/expenseCaptureService.js'
import {
  DEFAULT_CAPTURE_PREFERENCES,
  deleteCaptureDraft,
  extractExpenseDocument,
  getCapturePreferences,
  getFinancialDataEpoch,
  listCaptureDrafts,
  recordCaptureInvoicePayment,
  saveCaptureDraft,
  saveCapturePreferences,
} from '../../../shared/expenseCaptureStorage.js'
import { allocateReceiptTotal } from '../../../shared/receiptAllocation.js'
import { readCaptureFile } from '../../services/expenseCaptureBrowser.js'
import './ExpenseCapture.css'

const MODES = [
  ['quick', 'plus', 'Quick add'],
  ['text', 'mic', 'Type or speak'],
  ['receipt', 'receipt', 'Scan document'],
  ['bulk', 'layers', 'Multiple expenses'],
  ['inbox', 'reports', 'Draft inbox'],
]
const yesterday = () => {
  const date = new Date()
  date.setDate(date.getDate() - 1)
  return localDate(date)
}

export default function ExpenseCapture({
  userId,
  categories,
  currency,
  transactions = [],
  wallets = [],
  onSaved,
  mode,
  onModeChange,
}) {
  const [rows, setRows] = useState([])
  const [text, setText] = useState('')
  const [referenceDate, setReferenceDate] = useState(localDate)
  const [preferences, setPreferences] = useState(DEFAULT_CAPTURE_PREFERENCES)
  const [inbox, setInbox] = useState([])
  const [epoch, setEpoch] = useState(null)
  const [draftId, setDraftId] = useState('')
  const [draftName, setDraftName] = useState('')
  const [source, setSource] = useState({ kind: 'manual' })
  const [documentKind, setDocumentKind] = useState('receipt')
  const [document, setDocument] = useState(null)
  const [splitItems, setSplitItems] = useState(false)
  const [paymentAmount, setPaymentAmount] = useState('')
  const [invoicePaid, setInvoicePaid] = useState(false)
  const [warnings, setWarnings] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [setupError, setSetupError] = useState('')
  const [busy, setBusy] = useState(false)
  const [listening, setListening] = useState(false)
  const [reviewedDuplicates, setReviewedDuplicates] = useState(false)
  const [shortcut, setShortcut] = useState(false)
  const [columnMap, setColumnMap] = useState({})
  const [headers, setHeaders] = useState([])
  const [draftLoaded, setDraftLoaded] = useState(false)
  const inFlight = useRef(false)
  const recognition = useRef(null)
  const mounted = useRef(true)
  const headingRef = useRef(null)
  const canSpeak =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)
  const money = (amount) => formatCurrency(amount, currency)
  const validation = useMemo(() => validateExpenseDrafts(rows, { categories }), [rows, categories])
  const duplicates = useMemo(() => findExpenseDuplicates(rows, transactions), [rows, transactions])
  const remainingInvoice = Math.max(
    0,
    Math.round((Number(source.total || 0) - Number(source.paidTotal || 0)) * 100) / 100,
  )

  useEffect(() => {
    mounted.current = true
    const client = requireSupabase()
    let active = true
    Promise.allSettled([
      getCapturePreferences(client, userId),
      listCaptureDrafts(client, userId),
      getFinancialDataEpoch(client, userId),
    ]).then(([prefs, drafts, version]) => {
      if (!active) return
      if (prefs.status === 'fulfilled') setPreferences(prefs.value)
      if (drafts.status === 'fulfilled') setInbox(drafts.value)
      if (version.status === 'fulfilled') setEpoch(version.value)
      const failed = [prefs, drafts, version].find((item) => item.status === 'rejected')
      if (failed) setSetupError(failed.reason.message)
    })
    return () => {
      active = false
      mounted.current = false
      recognition.current?.abort()
    }
  }, [userId])

  useEffect(() => {
    if (mode && mode !== 'inbox' && !rows.length)
      setRows([newExpenseDraft({ transactionDate: referenceDate, walletId: wallets[0]?.id || '' })])
    if (mode) headingRef.current?.focus({ preventScroll: true })
  }, [mode, referenceDate, rows.length, wallets])

  function changeMode(next) {
    setError('')
    setNotice('')
    setWarnings([])
    onModeChange(next)
  }
  function updateRow(id, field, value) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, [field]: value } : row)))
    setReviewedDuplicates(false)
  }
  function fresh() {
    setRows([newExpenseDraft({ transactionDate: referenceDate, walletId: wallets[0]?.id || '' })])
    setSource({ kind: 'manual' })
    setDraftId('')
    setDraftName('')
    setDocument(null)
    setDraftLoaded(false)
    setWarnings([])
    setReviewedDuplicates(false)
    setShortcut(false)
    setPaymentAmount('')
    setInvoicePaid(false)
  }
  function applyTemplate(template) {
    setRows([
      newExpenseDraft({
        ...template,
        id: newExpenseDraft().id,
        type: 'expense',
        transactionDate: referenceDate,
        walletId: wallets.some((item) => item.id === template.walletId)
          ? template.walletId
          : wallets[0]?.id || '',
      }),
    ])
    setSource({ kind: 'manual' })
    setDraftId('')
    setDraftLoaded(false)
    setReviewedDuplicates(false)
    changeMode('quick')
  }
  function parseEntries() {
    const result =
      mode === 'bulk'
        ? parseExpenseImport(text, {
            categories,
            referenceDate,
            currency,
            ...(Object.keys(columnMap).length ? { columnMap } : {}),
          })
        : parseExpenseText(text, { categories, referenceDate, currency })
    setWarnings(result.warnings)
    setHeaders(result.headers || [])
    setError('')
    if (result.rows.length) {
      setRows(
        result.rows.map((row) => ({ ...row, walletId: row.walletId || wallets[0]?.id || '' })),
      )
      setSource({ kind: mode === 'bulk' ? 'import' : 'text' })
      setDraftId('')
      setDraftLoaded(false)
      setReviewedDuplicates(false)
    }
  }
  function speak() {
    if (listening) {
      recognition.current?.stop()
      return
    }
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Speech) return
    const instance = new Speech()
    instance.lang = 'en-GH'
    instance.interimResults = false
    instance.continuous = false
    instance.onresult = (event) => {
      if (mounted.current)
        setText((current) =>
          [current, ...Array.from(event.results).map((result) => result[0].transcript)]
            .filter(Boolean)
            .join('\n'),
        )
    }
    instance.onerror = (event) => {
      if (mounted.current)
        setError(
          event.error === 'not-allowed'
            ? 'Allow microphone access to dictate, or type your expenses below.'
            : 'Dictation stopped. Try again or type your expenses.',
        )
    }
    instance.onend = () => {
      if (mounted.current) setListening(false)
    }
    recognition.current = instance
    try {
      instance.start()
      setListening(true)
    } catch {
      setError('Could not start dictation. Try again or type your expenses.')
    }
  }
  async function perform(action) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (failure) {
      if (mounted.current) setError(failure.message || 'Could not complete this action.')
    } finally {
      inFlight.current = false
      if (mounted.current) setBusy(false)
    }
  }
  function documentRows(doc, split) {
    const date = doc.date || referenceDate
    const total = Number(doc.total || 0)
    const validItems = (doc.items || []).filter((item) => Number(item.amount) > 0)
    const items =
      split && validItems.length
        ? allocateReceiptTotal(validItems, String(total))
        : [{ description: doc.merchant || 'Document purchase', amount: String(total || '') }]
    return items.map((item) =>
      newExpenseDraft({
        amount: String(item.amount),
        description: item.description,
        transactionDate: date,
        categoryId: suggestExpenseCategory(item.description, categories),
        walletId: wallets[0]?.id || '',
      }),
    )
  }
  async function scan(file) {
    if (!file) return
    await perform(async () => {
      const result = await extractExpenseDocument(requireSupabase(), {
        base64: await readCaptureFile(file),
        mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : ''),
        currency,
      })
      if (!mounted.current) return
      setDocument(result)
      setSplitItems(false)
      setRows(documentRows(result, false))
      setWarnings(result.warnings || [])
      setSource({ ...result, items: undefined, kind: documentKind, paidTotal: 0 })
      setDraftName(result.merchant || file.name)
      setDraftId('')
      setDraftLoaded(false)
      setPaymentAmount('')
      setInvoicePaid(false)
      setNotice(
        'Document read. Check the date, amount and category before saving. The original file is not stored.',
      )
      setReviewedDuplicates(false)
    })
  }
  async function persistDraft() {
    if (epoch === null)
      throw new Error(setupError || 'Wait for your draft inbox to finish loading.')
    const saved = await saveCaptureDraft(requireSupabase(), userId, {
      id: draftId || newExpenseDraft().id,
      name: draftName.trim() || source.merchant || `Expenses ${referenceDate}`,
      rows,
      source,
      epoch,
    })
    if (mounted.current) {
      setDraftId(saved.id)
      setDraftLoaded(true)
      setInbox((current) => [saved, ...current.filter((item) => item.id !== saved.id)])
    }
    return saved
  }
  async function save(andAnother = false) {
    await perform(async () => {
      if (validation.errors.length)
        throw new Error('Complete the highlighted entries before saving.')
      if (duplicates.length && !reviewedDuplicates)
        throw new Error('Review the possible duplicates and confirm they are separate purchases.')
      if (source.currency && source.currency !== currency)
        throw new Error('The document currency must match your account currency.')
      const client = requireSupabase()
      let count = rows.length
      if (source.kind === 'invoice') {
        if (!invoicePaid)
          throw new Error(
            'Save this unpaid invoice to your inbox, or confirm that a payment was made.',
          )
        if (Math.round(validation.total * 100) !== Math.round(Number(source.total) * 100))
          throw new Error('Invoice items must match the invoice total before allocating a payment.')
        const paid = paymentAmount || String(remainingInvoice)
        if (Number(paid) > remainingInvoice)
          throw new Error('This payment exceeds the remaining invoice balance.')
        const invoice = await persistDraft()
        // Keep these stable IDs in the invoice draft before calling the atomic
        // payment RPC, making an uncertain response safe to retry.
        const pending = invoice.source.pendingPayment
        const paymentRows =
          pending?.rows ||
          allocateReceiptTotal(rows, paid).map((row) =>
            newExpenseDraft({ ...row, id: newExpenseDraft().id, transactionDate: referenceDate }),
          )
        if (!pending) {
          const nextSource = { ...invoice.source, pendingPayment: { rows: paymentRows } }
          await saveCaptureDraft(client, userId, { ...invoice, source: nextSource })
          if (mounted.current) setSource(nextSource)
        }
        const result = await recordCaptureInvoicePayment(client, userId, {
          draftId: invoice.id,
          rows: paymentRows,
          epoch,
        })
        count = result.saved
        const updated = await listCaptureDrafts(client, userId)
        if (mounted.current) setInbox(updated)
      } else {
        if (
          source.kind === 'receipt' &&
          Math.round(validation.total * 100) !== Math.round(Number(source.total) * 100)
        )
          throw new Error('The entries must add up to the confirmed receipt total.')
        const result = await saveExpenseBatch(client, userId, rows, epoch === null ? {} : { epoch })
        count = result.saved
        if (draftId) {
          try {
            await deleteCaptureDraft(client, userId, draftId)
            if (mounted.current)
              setInbox((current) => current.filter((item) => item.id !== draftId))
          } catch {
            setSetupError(
              'Your expenses were saved. Remove the saved draft from your inbox when connected; saving it again will not duplicate the entries.',
            )
          }
        }
      }
      if (shortcut && rows.length === 1) {
        try {
          const row = rows[0]
          const next = {
            ...preferences,
            templates: [
              ...preferences.templates,
              {
                ...row,
                id: newExpenseDraft().id,
                label:
                  row.description ||
                  categories.find((item) => item.id === row.categoryId)?.name ||
                  'Expense',
              },
            ].slice(-30),
          }
          const prefs = await saveCapturePreferences(client, userId, next)
          if (mounted.current) setPreferences(prefs)
        } catch {
          if (mounted.current)
            setSetupError(
              'Your expense was saved, but its shortcut could not be saved. Try saving the shortcut again later.',
            )
        }
      }
      if (!mounted.current) return
      fresh()
      if (!andAnother) onModeChange(null)
      setNotice(`${count} expense${count === 1 ? '' : 's'} saved.`)
      await onSaved?.()
    })
  }
  function openDraft(draft) {
    setRows(draft.rows)
    setSource(draft.source)
    setDraftId(draft.id)
    setDraftName(draft.name)
    setEpoch(draft.epoch)
    setDraftLoaded(true)
    setDocument(null)
    setPaymentAmount('')
    setInvoicePaid(false)
    setReviewedDuplicates(false)
    changeMode(
      draft.source.kind === 'invoice' || draft.source.kind === 'receipt' ? 'receipt' : 'bulk',
    )
  }
  async function importFile(file) {
    if (!file) return
    if (file.size > 200_000) {
      setError('Choose a CSV or text file smaller than 200 KB.')
      return
    }
    try {
      setText(await file.text())
      setHeaders([])
      setColumnMap({})
      setNotice('File loaded. Choose Preview entries to review it.')
    } catch {
      setError('Could not read that file.')
    }
  }
  const recent = transactions
    .filter((item) => item.type === 'expense')
    .filter(
      (item, index, items) =>
        items.findIndex(
          (other) =>
            other.description === item.description && other.category_id === item.category_id,
        ) === index,
    )
    .slice(0, 4)

  return (
    <section className="expense-capture" aria-labelledby="expense-capture-title">
      <div className="capture-intro">
        <div>
          <p className="eyebrow">LESS TYPING, MORE CLARITY</p>
          <h2 ref={headingRef} tabIndex={-1} id="expense-capture-title">
            Keep up with your spending
          </h2>
          <p>Add one expense, catch up on a few, or read a receipt.</p>
        </div>
        {mode && (
          <button
            type="button"
            className="icon-button"
            aria-label="Collapse expense entry"
            onClick={() => onModeChange(null)}
          >
            <Icon name="close" />
          </button>
        )}
      </div>
      <div className="capture-modes" aria-label="Choose an expense entry method">
        {MODES.map(([key, icon, label]) => (
          <button
            type="button"
            key={key}
            aria-pressed={mode === key}
            className={mode === key ? 'active' : ''}
            onClick={() => changeMode(key)}
          >
            <Icon name={icon} size={18} />
            <span>
              {label}
              {key === 'inbox' && inbox.length ? ` (${inbox.length})` : ''}
            </span>
          </button>
        ))}
      </div>
      {notice && (
        <p role="status" className="inline-notice">
          {notice}
        </p>
      )}
      {setupError && mode && (
        <p className="capture-hint" role="status">
          {setupError}
        </p>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      {mode === 'inbox' ? (
        <div className="capture-inbox">
          {!inbox.length ? (
            <p>No saved drafts yet. Save unfinished entries here to review later.</p>
          ) : (
            inbox.map((draft) => (
              <article key={draft.id}>
                <div>
                  <strong>{draft.name}</strong>
                  <p>
                    {draft.source.kind === 'invoice'
                      ? `Invoice · ${money(Math.max(0, Number(draft.source.total || 0) - Number(draft.source.paidTotal || 0)))} remaining`
                      : `${draft.rows.length} entries to review`}{' '}
                    · {String(draft.updatedAt || '').slice(0, 10)}
                  </p>
                </div>
                <div className="capture-actions">
                  <button
                    type="button"
                    className="button button-outline"
                    disabled={busy}
                    onClick={() => openDraft(draft)}
                  >
                    Review
                  </button>
                  <button
                    type="button"
                    className="row-action row-action-delete"
                    disabled={busy}
                    onClick={() =>
                      perform(async () => {
                        await deleteCaptureDraft(requireSupabase(), userId, draft.id)
                        if (mounted.current)
                          setInbox((current) => current.filter((item) => item.id !== draft.id))
                      })
                    }
                  >
                    Discard
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
      ) : (
        mode && (
          <div className="capture-body" aria-busy={busy}>
            <div className="capture-toolbar">
              <label className="data-field">
                <span>{source.kind === 'invoice' ? 'Payment date' : 'Entry date'}</span>
                <input
                  type="date"
                  value={referenceDate}
                  onChange={(event) => {
                    setReferenceDate(event.target.value)
                    if (source.kind !== 'invoice')
                      setRows((current) =>
                        current.map((row) => ({ ...row, transactionDate: event.target.value })),
                      )
                  }}
                />
              </label>
              <button
                type="button"
                className="capture-chip"
                onClick={() => {
                  setReferenceDate(localDate())
                  if (source.kind !== 'invoice')
                    setRows((current) =>
                      current.map((row) => ({ ...row, transactionDate: localDate() })),
                    )
                }}
              >
                Today
              </button>
              <button
                type="button"
                className="capture-chip"
                onClick={() => {
                  setReferenceDate(yesterday())
                  if (source.kind !== 'invoice')
                    setRows((current) =>
                      current.map((row) => ({ ...row, transactionDate: yesterday() })),
                    )
                }}
              >
                Yesterday
              </button>
              <button type="button" className="capture-chip" onClick={fresh} disabled={busy}>
                New draft
              </button>
            </div>
            {mode === 'quick' && (
              <>
                {(preferences.templates.length > 0 || recent.length > 0) && (
                  <div className="capture-shortcuts">
                    {preferences.templates.map((item) => (
                      <span className="capture-shortcut" key={item.id}>
                        <button type="button" onClick={() => applyTemplate(item)}>
                          {item.label} · {money(item.amount)}
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${item.label} shortcut`}
                          onClick={() =>
                            perform(async () => {
                              const updated = await saveCapturePreferences(
                                requireSupabase(),
                                userId,
                                {
                                  ...preferences,
                                  templates: preferences.templates.filter(
                                    (row) => row.id !== item.id,
                                  ),
                                },
                              )
                              if (mounted.current) setPreferences(updated)
                            })
                          }
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    {recent.map((item) => (
                      <button
                        key={item.id}
                        className="capture-chip"
                        type="button"
                        onClick={() =>
                          applyTemplate({
                            amount: String(item.amount),
                            description: item.description || '',
                            categoryId: item.category_id,
                            walletId: item.wallet_id || '',
                          })
                        }
                      >
                        Repeat {item.description || item.category?.name || 'expense'}
                      </button>
                    ))}
                  </div>
                )}
                <div className="capture-category-chips">
                  {categories
                    .filter((item) => item.type === 'expense')
                    .slice(0, 8)
                    .map((item) => (
                      <button
                        type="button"
                        className={`capture-chip${rows[0]?.categoryId === item.id ? ' selected' : ''}`}
                        key={item.id}
                        onClick={() => rows[0] && updateRow(rows[0].id, 'categoryId', item.id)}
                      >
                        {item.name}
                      </button>
                    ))}
                </div>
              </>
            )}
            {(mode === 'text' || mode === 'bulk') && (
              <div className="capture-text-entry">
                <label className="data-field">
                  <span>
                    {mode === 'text'
                      ? 'Tell SpendWise what you spent'
                      : 'Paste spreadsheet rows or CSV'}
                  </span>
                  <textarea
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    rows={4}
                    maxLength={200000}
                    placeholder={
                      mode === 'text'
                        ? 'Yesterday I spent 30 cedis on lunch, 15 on transport, and 10 on data.'
                        : 'Date,Description,Category,Amount\n2026-11-05,Lunch,Food,30\n2026-11-05,Bus,Transport,15'
                    }
                  />
                </label>
                <div className="capture-actions">
                  {mode === 'text' && canSpeak && (
                    <button
                      type="button"
                      className="button button-outline"
                      onClick={speak}
                      disabled={busy}
                    >
                      <Icon name="mic" size={17} />
                      {listening ? 'Stop dictation' : 'Speak expenses'}
                    </button>
                  )}
                  {mode === 'bulk' && (
                    <label className="button button-outline capture-file">
                      Choose CSV
                      <input
                        type="file"
                        accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
                        onChange={(event) => {
                          importFile(event.target.files[0])
                          event.target.value = ''
                        }}
                      />
                    </label>
                  )}
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={busy || !text.trim()}
                    onClick={parseEntries}
                  >
                    Preview entries
                  </button>
                </div>
                <p className="capture-hint">
                  {mode === 'text'
                    ? canSpeak
                      ? 'Dictation uses your browser’s speech service. Check the interpreted details before saving.'
                      : 'You can also use the microphone on your device keyboard. Check the interpreted details before saving.'
                    : 'Use Date, Description, Category and Amount columns. Dates should use YYYY-MM-DD. Imports are limited to 100 entries.'}
                </p>
                {mode === 'bulk' && headers.length > 0 && (
                  <details>
                    <summary>Match your spreadsheet columns</summary>
                    <div className="capture-column-map">
                      {[
                        ['description', 'Description'],
                        ['amount', 'Amount'],
                        ['transactionDate', 'Date'],
                        ['categoryId', 'Category'],
                      ].map(([field, label]) => (
                        <label className="data-field" key={field}>
                          <span>{label}</span>
                          <select
                            value={columnMap[field] ?? ''}
                            onChange={(event) =>
                              setColumnMap((current) => ({
                                ...current,
                                [field]:
                                  event.target.value === '' ? -1 : Number(event.target.value),
                              }))
                            }
                          >
                            <option value="">Automatic</option>
                            {headers.map((header, index) => (
                              <option key={index} value={index}>
                                {header || `Column ${index + 1}`}
                              </option>
                            ))}
                          </select>
                        </label>
                      ))}
                    </div>
                    <button type="button" className="button button-outline" onClick={parseEntries}>
                      Apply mapping
                    </button>
                  </details>
                )}
              </div>
            )}
            {mode === 'receipt' && (
              <div className="capture-document">
                <div className="capture-actions">
                  <label className="data-field">
                    <span>Document type</span>
                    <select
                      disabled={draftLoaded || busy}
                      value={
                        source.kind === 'invoice' || source.kind === 'receipt'
                          ? source.kind
                          : documentKind
                      }
                      onChange={(event) => {
                        setDocumentKind(event.target.value)
                        if (source.kind === 'receipt' || source.kind === 'invoice')
                          setSource((current) => ({ ...current, kind: event.target.value }))
                      }}
                    >
                      <option value="receipt">Paid receipt</option>
                      <option value="invoice">Invoice</option>
                    </select>
                  </label>
                  <label className="button button-outline capture-file">
                    Photograph receipt
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      capture="environment"
                      disabled={busy}
                      onChange={(event) => {
                        scan(event.target.files[0])
                        event.target.value = ''
                      }}
                    />
                  </label>
                  <label className="button button-primary capture-file">
                    {busy ? 'Reading document…' : 'Upload image or PDF'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      disabled={busy}
                      onChange={(event) => {
                        scan(event.target.files[0])
                        event.target.value = ''
                      }}
                    />
                  </label>
                </div>
                <p className="capture-hint">
                  {import.meta.env.VITE_DOCUMENT_EXTRACTION_PROVIDER === 'local'
                    ? 'Read locally on this Mac using OCR and the local model. Review all extracted details before saving. Original files are processed temporarily.'
                    : 'Your chosen document is sent for text extraction. Original files are processed temporarily; saved drafts keep the extracted details.'}
                </p>
                {document && (
                  <label className="capture-checkbox">
                    <input
                      type="checkbox"
                      checked={splitItems}
                      onChange={(event) => {
                        setSplitItems(event.target.checked)
                        setRows(
                          documentRows({ ...document, total: source.total }, event.target.checked),
                        )
                        setReviewedDuplicates(false)
                      }}
                    />
                    Split into item expenses, including proportional tax, fees and discounts
                  </label>
                )}
                {(source.kind === 'receipt' || source.kind === 'invoice') && (
                  <div className="capture-document-totals">
                    <label className="data-field">
                      <span>Confirmed document total ({currency})</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0.01"
                        step="0.01"
                        disabled={Number(source.paidTotal) > 0}
                        value={source.total ?? ''}
                        onChange={(event) =>
                          setSource((current) => ({ ...current, total: event.target.value }))
                        }
                      />
                    </label>
                    <p>
                      {source.merchant || 'Document'}
                      {Number(source.tax) ? ` · Tax ${money(source.tax)}` : ''}
                      {Number(source.fees) ? ` · Fees ${money(source.fees)}` : ''}
                      {Number(source.discount) ? ` · Discount ${money(source.discount)}` : ''}
                    </p>
                  </div>
                )}
              </div>
            )}
            {warnings.length > 0 && (
              <ul className="capture-warnings" aria-label="Details to review">
                {warnings.map((warning, index) => (
                  <li key={index}>{typeof warning === 'string' ? warning : warning.message}</li>
                ))}
              </ul>
            )}
            <div className="capture-review-heading">
              <h3>{mode === 'quick' ? 'Expense details' : 'Review entries'}</h3>
              <span>
                {rows.length} {rows.length === 1 ? 'entry' : 'entries'} · {money(validation.total)}
              </span>
            </div>
            <div
              className={`capture-table-wrap${mode === 'quick' && rows.length === 1 ? ' capture-single' : ''}`}
            >
              <table className="capture-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Description (optional)</th>
                    <th>Category</th>
                    {wallets.length > 0 && <th>Wallet</th>}
                    <th>Amount ({currency})</th>
                    <th>
                      <span className="sr-only">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => {
                    const rowErrors = validation.errors.filter((item) => item.id === row.id)
                    return (
                      <tr key={row.id} className={rowErrors.length ? 'capture-invalid' : ''}>
                        <td data-label="Date">
                          <input
                            aria-label={`Date for entry ${index + 1}`}
                            type="date"
                            disabled={busy}
                            value={row.transactionDate}
                            onChange={(event) =>
                              updateRow(row.id, 'transactionDate', event.target.value)
                            }
                          />
                        </td>
                        <td data-label="Description">
                          <input
                            aria-label={`Description for entry ${index + 1}`}
                            maxLength={500}
                            disabled={busy}
                            value={row.description}
                            onChange={(event) =>
                              updateRow(row.id, 'description', event.target.value)
                            }
                            placeholder="What was it for?"
                          />
                          {duplicates.includes(row.id) && (
                            <small>Possible duplicate—please check</small>
                          )}
                        </td>
                        <td data-label="Category">
                          <select
                            aria-label={`Category for entry ${index + 1}`}
                            disabled={busy}
                            value={row.categoryId}
                            onChange={(event) =>
                              updateRow(row.id, 'categoryId', event.target.value)
                            }
                          >
                            <option value="">Choose category</option>
                            {categories
                              .filter((item) => item.type === (row.type || 'expense'))
                              .map((item) => (
                                <option key={item.id} value={item.id}>
                                  {item.name}
                                </option>
                              ))}
                          </select>
                        </td>
                        {wallets.length > 0 && (
                          <td data-label="Wallet">
                            <select
                              aria-label={`Wallet for entry ${index + 1}`}
                              disabled={busy}
                              value={row.walletId || ''}
                              onChange={(event) =>
                                updateRow(row.id, 'walletId', event.target.value)
                              }
                            >
                              <option value="">Unassigned</option>
                              {wallets.map((item) => (
                                <option key={item.id} value={item.id}>
                                  {item.name}
                                </option>
                              ))}
                            </select>
                          </td>
                        )}
                        <td data-label="Amount">
                          <input
                            aria-label={`Amount for entry ${index + 1}`}
                            type="number"
                            inputMode="decimal"
                            min="0.01"
                            max="9999999999.99"
                            step="0.01"
                            disabled={busy}
                            value={row.amount}
                            onChange={(event) => updateRow(row.id, 'amount', event.target.value)}
                            placeholder="0.00"
                          />
                          {rowErrors.length > 0 && (
                            <small>{rowErrors.map((item) => item.message).join(' ')}</small>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="icon-button"
                            disabled={busy}
                            aria-label={`Remove entry ${index + 1}`}
                            onClick={() =>
                              setRows((current) => current.filter((item) => item.id !== row.id))
                            }
                          >
                            <Icon name="trash" size={16} />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <button
              type="button"
              className="button button-outline"
              disabled={busy || rows.length >= 100}
              onClick={() =>
                setRows((current) => [
                  ...current,
                  newExpenseDraft({
                    transactionDate: referenceDate,
                    walletId: current.at(-1)?.walletId || wallets[0]?.id || '',
                  }),
                ])
              }
            >
              <Icon name="plus" size={16} />
              Add another row
            </button>
            {duplicates.length > 0 && (
              <label className="capture-checkbox">
                <input
                  type="checkbox"
                  checked={reviewedDuplicates}
                  onChange={(event) => setReviewedDuplicates(event.target.checked)}
                />
                I checked the possible duplicates; these are separate purchases.
              </label>
            )}
            {source.kind === 'invoice' && (
              <div className="capture-invoice-payment">
                <strong>{money(remainingInvoice)} left to pay</strong>
                <label className="capture-checkbox">
                  <input
                    type="checkbox"
                    checked={invoicePaid}
                    onChange={(event) => setInvoicePaid(event.target.checked)}
                  />
                  I made a payment on this invoice
                </label>
                {invoicePaid && (
                  <label className="data-field">
                    <span>Amount paid now ({currency})</span>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      max={remainingInvoice}
                      inputMode="decimal"
                      value={paymentAmount}
                      placeholder={String(remainingInvoice)}
                      onChange={(event) => setPaymentAmount(event.target.value)}
                    />
                  </label>
                )}
                <p className="capture-hint">
                  Only the amount paid is recorded as spending. The invoice stays in your inbox with
                  its remaining balance.
                </p>
              </div>
            )}
            {mode === 'quick' && rows.length === 1 && (
              <label className="capture-checkbox">
                <input
                  type="checkbox"
                  checked={shortcut}
                  onChange={(event) => setShortcut(event.target.checked)}
                />
                Save this as a frequent-expense shortcut
              </label>
            )}
            <div className="capture-save-bar">
              <label className="data-field">
                <span>Draft name (optional)</span>
                <input
                  value={draftName}
                  maxLength={120}
                  placeholder="e.g. This week’s expenses"
                  onChange={(event) => setDraftName(event.target.value)}
                />
              </label>
              <div className="capture-actions">
                <button
                  type="button"
                  className="button button-outline"
                  disabled={busy || !rows.length || epoch === null}
                  onClick={() =>
                    perform(async () => {
                      await persistDraft()
                      if (mounted.current)
                        setNotice(
                          'Draft saved to your inbox. It is not included in spending totals.',
                        )
                    })
                  }
                >
                  Save draft
                </button>
                {mode === 'quick' && source.kind !== 'invoice' && (
                  <button
                    type="button"
                    className="button button-outline"
                    disabled={busy || Boolean(validation.errors.length)}
                    onClick={() => save(true)}
                  >
                    Save & add another
                  </button>
                )}
                <button
                  type="button"
                  className="button button-primary"
                  disabled={
                    busy ||
                    Boolean(validation.errors.length) ||
                    (source.kind === 'invoice' && (!invoicePaid || remainingInvoice <= 0))
                  }
                  onClick={() => save(false)}
                >
                  {busy
                    ? 'Saving…'
                    : source.kind === 'invoice'
                      ? 'Record payment'
                      : `Save ${rows.length > 1 ? 'all expenses' : 'expense'}`}
                </button>
              </div>
            </div>
          </div>
        )
      )}
    </section>
  )
}
