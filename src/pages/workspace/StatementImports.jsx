import StatementImportSuccess from '../../components/statements/StatementImportSuccess.jsx'
import Skeleton from '../../components/ui/Skeleton.jsx'
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../../context/useAuth.js'
import { requireSupabase } from '../../lib/supabaseClient.js'
import { readCaptureFile } from '../../services/expenseCaptureBrowser.js'
import { createWallet } from '../../../shared/moneyService.js'
import {
  inStatementMonth,
  loadStatementImportKeys,
  monthlyStatementPlan,
} from '../../../shared/statementMonthly.js'
import {
  hasSimilarStatementRow,
  extractStatement,
  loadStatementData,
  prepareStatement,
  saveStatement,
  statementSummary,
  statementReviewRows,
  statementCategoryGroups,
  statementCategoryBatches,
  applyStatementBatches,
  statementPreviewTotals,
  statementImportInsights,
  applyStatementCategory,
  validateStatementRows,
} from '../../../shared/statementImport.js'
import './StatementImports.css'

export default function StatementImports() {
  const { user } = useAuth()
  const [data, setData] = useState(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [account, setAccount] = useState('')
  const [view, setView] = useState('')
  const [month, setMonth] = useState('')
  const [name, setName] = useState('')
  const [platform, setPlatform] = useState('MTN MoMo')
  const [rows, setRows] = useState([])
  const [warnings, setWarnings] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [success, setSuccess] = useState(null)
  const [consent, setConsent] = useState(false)
  const [reviewFilter, setReviewFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [bulkCategory, setBulkCategory] = useState('')
  const [categoryGroup, setCategoryGroup] = useState('')
  const [batchChoices, setBatchChoices] = useState({})
  const [batchUndo, setBatchUndo] = useState(null)
  const [onlyUncategorized, setOnlyUncategorized] = useState(true)
  const [openingBalance, setOpeningBalance] = useState('0.00')
  const [importMonth, setImportMonth] = useState('')
  const [overview, setOverview] = useState(null)
  const [priorImports, setPriorImports] = useState([])
  const [confirming, setConfirming] = useState(false)
  const [acceptDifference, setAcceptDifference] = useState(false)
  const reviewControls = useRef(null)
  const lock = useRef(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    setError('')
    loadStatementData(requireSupabase(), user.id)
      .then((value) => {
        if (live.current) setData(value)
      })
      .catch((failure) => {
        if (live.current) setError(failure.message)
      })
    return () => {
      live.current = false
    }
  }, [user.id, loadAttempt])
  async function run(action) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (failure) {
      if (live.current) setError(failure.message)
    } finally {
      lock.current = false
      if (live.current) setBusy(false)
    }
  }
  async function refresh() {
    const value = await loadStatementData(requireSupabase(), user.id)
    if (live.current) setData(value)
  }
  function patch(index, values) {
    setConfirming(false)
    setAcceptDifference(false)
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...values } : row)))
  }
  async function read(file) {
    if (!file) return
    await run(async () => {
      setSuccess(null)
      if (!account) throw new Error('Choose the account this statement belongs to.')
      if (!consent) throw new Error('Allow document processing before uploading.')
      const [result, imported] = await Promise.all([
        extractStatement(requireSupabase(), {
          base64: await readCaptureFile(file),
          mimeType: file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : ''),
          currency: data.currency,
        }),
        loadStatementImportKeys(requireSupabase(), user.id, account),
      ])
      const prepared = prepareStatement(result, { ...data, history: data.history })
      if (!live.current) return
      setCategoryGroup('')
      setBulkCategory('')
      setRows(prepared)
      setBatchChoices({})
      setBatchUndo(null)
      const months = [...new Set(prepared.map((row) => row.date?.slice(0, 7)).filter(Boolean))]
      setImportMonth(months.length === 1 ? months[0] : '')
      setOverview(result.overview || null)
      setPriorImports(imported)
      setConfirming(false)
      setAcceptDifference(false)
      setReviewFilter('all')
      setSearch('')
      setBulkCategory('')
      setOnlyUncategorized(true)
      setWarnings(result.warnings || [])
      setNotice(
        `Read ${prepared.length} transactions from ${result.institution || 'your statement'}. Check the account, categories and uncertain entries before importing.`,
      )
    })
  }
  const filtered =
    data?.history.filter((row) => !month || row.transaction_date.startsWith(month)) || []
  const summary = statementSummary(filtered, view)
  const importRows = rows.filter((row) => inStatementMonth(row, importMonth))
  const priorKeys = new Set(priorImports.map((row) => row.import_key))
  const newImportRows = importRows.filter((row) => !priorKeys.has(row.importKey))
  const allAlreadyImported = importRows.length > 0 && newImportRows.length === 0
  const problem = data ? validateStatementRows(newImportRows, data.categories) : ''
  const categoryGroups = statementCategoryGroups(
    statementReviewRows(rows).filter(({ row }) => inStatementMonth(row, importMonth)),
    data?.categories || [],
    data?.history,
    priorKeys,
  )
  const categoryBatches = statementCategoryBatches(
    statementReviewRows(rows).filter(({ row }) => inStatementMonth(row, importMonth)),
    data?.categories || [],
    priorKeys,
  )
  const batchResult = applyStatementBatches(
    rows,
    data?.categories || [],
    categoryBatches,
    batchChoices,
    priorKeys,
  )
  const activeGroup = categoryGroups.find((group) => group.key === categoryGroup)
  const groupIndices = new Set(activeGroup?.indices)
  const visibleRows = statementReviewRows(rows, { search, filter: reviewFilter, priorKeys }).filter(
    ({ row, index }) =>
      inStatementMonth(row, importMonth) && (!categoryGroup || groupIndices.has(index)),
  )
  const insights = statementImportInsights(importRows, data?.categories, priorKeys)
  const reviewChecklist = [
    ['unreviewed', insights.needsReview, 'Need review'],
    ['uncategorized', insights.uncategorized, 'Need a category'],
    ['unknown', insights.unknown, 'Unclassified'],
    ['duplicates', insights.duplicates, 'Duplicates skipped'],
  ]
  function focusReview(filter) {
    setSearch('')
    setCategoryGroup('')
    setReviewFilter(filter)
    reviewControls.current?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
      block: 'center',
    })
    reviewControls.current?.querySelector('select')?.focus({ preventScroll: true })
  }
  const previewTotals = statementPreviewTotals(importRows)
  const periods = [...new Set(rows.map((row) => row.date?.slice(0, 7)).filter(Boolean))].sort()
  const importWallet = data?.wallets.find((wallet) => wallet.id === account)
  const plan = monthlyStatementPlan({
    rows,
    wallet: importWallet,
    history: data?.history,
    movements: data?.movements,
    imports: priorImports,
    month: importMonth,
    overview,
  })
  const showMoney = (value) =>
    value === null || value === undefined
      ? 'Not available'
      : `${data?.currency || 'GHS'} ${Number(value).toFixed(2)}`
  const personTransfers = import.meta.env.VITE_DOCUMENT_TRANSFER_POLICY === 'person-to-person'
  const targetCategory = data?.categories.find((category) => category.id === bulkCategory)
  const bulkCount = visibleRows.filter(
    ({ row }) =>
      row.include &&
      !priorKeys.has(row.importKey) &&
      row.type === targetCategory?.type &&
      (!onlyUncategorized || !row.categoryId) &&
      row.categoryId !== bulkCategory,
  ).length
  const methodLabels = {
    preferred: 'Your category default',
    default: 'Defaulted to Bills',
    learned: 'Suggested from your history',
    keywords: 'Suggested from description',
    'statement AI': 'Suggested from statement',
    manual: 'Your choice',
    bulk: 'Assigned in bulk',
    uncategorized: 'Choose a category',
    transfer: 'No category needed',
    unclassified: 'Choose a transaction type first',
  }
  return (
    <section className="statement-page" aria-label="Statement Imports">
      <p className="eyebrow">MONTHLY MONEY UPDATE</p>
      <h1>Update from a statement</h1>
      <p>
        Upload your monthly bank or MoMo statement, check the suggested activity, and update your
        income, spending, budgets and account funds together.
      </p>
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {success && <StatementImportSuccess result={success} onDismiss={() => setSuccess(null)} />}
      {notice && (
        <p role="status" className="inline-notice">
          {notice}
        </p>
      )}
      {!data ? (
        error ? (
          <button
            className="button button-outline"
            type="button"
            onClick={() => setLoadAttempt((attempt) => attempt + 1)}
          >
            Retry loading accounts
          </button>
        ) : (
          <Skeleton label="Loading accounts…" />
        )
      ) : (
        <>
          <section className="statement-card">
            <h2>Your sources</h2>
            <div className="statement-controls">
              <label>
                View account
                <select value={view} onChange={(event) => setView(event.target.value)}>
                  <option value="">All sources</option>
                  {data.wallets.map((wallet) => (
                    <option key={wallet.id} value={wallet.id}>
                      {wallet.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Month (empty for all time)
                <input
                  type="month"
                  value={month}
                  onChange={(event) => setMonth(event.target.value)}
                />
              </label>
            </div>
            <div className="statement-summary">
              <p>
                Income
                <strong>
                  {data.currency} {summary.income.toFixed(2)}
                </strong>
              </p>
              <p>
                Spending
                <strong>
                  {data.currency} {summary.expenses.toFixed(2)}
                </strong>
              </p>
              <p>
                Recorded net
                <strong>
                  {data.currency} {summary.net.toFixed(2)}
                </strong>
              </p>
            </div>
            <p>
              {summary.count} recorded transactions. Transfers are excluded. Recorded net is based
              on imported and manually recorded transactions, and is not a verified account balance.
            </p>
          </section>
          <section className="statement-card">
            <h2>Import a statement</h2>
            <label>
              Statement account
              <select
                disabled={busy || rows.length > 0}
                value={account}
                onChange={(event) => setAccount(event.target.value)}
              >
                <option value="">Choose an account</option>
                {data.wallets.map((wallet) => (
                  <option key={wallet.id} value={wallet.id}>
                    {wallet.name}
                  </option>
                ))}
              </select>
            </label>
            <details>
              <summary>Add another bank or MoMo account</summary>
              <div className="statement-controls">
                <label>
                  Platform
                  <select
                    value={platform}
                    disabled={busy}
                    onChange={(event) => setPlatform(event.target.value)}
                  >
                    {['MTN MoMo', 'Telecel Cash', 'AT Money', 'Bank', 'Other'].map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Account name
                  <input
                    value={name}
                    maxLength={80}
                    placeholder="e.g. My GCB salary account"
                    disabled={busy}
                    onChange={(event) => setName(event.target.value)}
                  />
                </label>
                <button
                  className="button button-outline"
                  disabled={busy || rows.length > 0}
                  onClick={() =>
                    run(async () => {
                      const wallet = await createWallet(requireSupabase(), user.id, {
                        name: name.trim() || platform,
                        openingBalance,
                        kind:
                          platform === 'Bank' ? 'bank' : platform === 'Other' ? 'other' : 'momo',
                      })
                      await refresh()
                      if (live.current) {
                        setAccount(wallet.id)
                        setName('')
                        setRows([])
                      }
                    })
                  }
                >
                  Add account
                </button>
                <label>
                  Balance before the first imported transaction
                  <input
                    type="number"
                    step="0.01"
                    value={openingBalance}
                    disabled={busy || rows.length > 0}
                    onChange={(event) => setOpeningBalance(event.target.value)}
                  />
                </label>
                <p>
                  This one-time starting balance is carried-forward money, not income. Later
                  statements do not reset it.
                </p>
              </div>
            </details>
            <label className="statement-consent">
              <input
                type="checkbox"
                checked={consent}
                disabled={busy}
                onChange={(event) => setConsent(event.target.checked)}
              />{' '}
              {import.meta.env.VITE_DOCUMENT_EXTRACTION_PROVIDER === 'local'
                ? 'Allow this statement to be read locally on this Mac. Review all extracted transactions before importing.'
                : 'Allow SpendWise to send this statement to its document processing service.'}
              SpendWise keeps the imported transaction details, not the original file.
            </label>
            <label className="button button-primary">
              {busy ? 'Reading statement…' : 'Choose PDF or statement image'}
              <input
                type="file"
                hidden
                accept="application/pdf,image/jpeg,image/png,image/webp"
                disabled={busy || !account || !consent || rows.length > 0}
                onChange={(event) => {
                  read(event.target.files[0])
                  event.target.value = ''
                }}
              />
            </label>
            <p>
              Up to 8 MB and 500 transactions per import. Include all pages. Imported activity
              updates existing reports and predictions; budgets remain your chosen limits.
            </p>
          </section>
          {rows.length > 0 && (
            <section className="statement-card">
              <h2>Review {rows.length} transactions</h2>
              <label>
                Import period
                <select
                  value={importMonth}
                  disabled={busy}
                  onChange={(event) => {
                    setImportMonth(event.target.value)
                    setConfirming(false)
                    setAcceptDifference(false)
                  }}
                >
                  <option value="">All covered months</option>
                  {periods.map((period) => (
                    <option key={period} value={period}>
                      {period}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                {plan.newRows} new selected entries; {plan.duplicates} already imported entries will
                be skipped. Existing records keep their saved classifications.
              </p>
              <section className="statement-snapshot" aria-label="Statement snapshot">
                <div className="statement-snapshot-heading">
                  <div>
                    <p className="eyebrow">YOUR MONEY AT A GLANCE</p>
                    <h3>{importMonth ? `${importMonth} snapshot` : 'Your statement snapshot'}</h3>
                  </div>
                  <span>{insights.selected} new selected entries</span>
                </div>
                <div className="statement-snapshot-grid">
                  {[
                    ['↙', 'Money received', insights.received, 'Includes transfers in'],
                    ['↗', 'Money sent', insights.sent, 'Includes transfers out and fees'],
                    ['≋', 'Listed fees & taxes', insights.fees, 'Already included in money sent'],
                  ].map(([icon, label, value, note]) => (
                    <article key={label}>
                      <span className="statement-metric-icon" aria-hidden="true">
                        {icon}
                      </span>
                      <p>{label}</p>
                      <strong>{showMoney(value)}</strong>
                      <small>{note}</small>
                    </article>
                  ))}
                  <article>
                    <span className="statement-metric-icon" aria-hidden="true">
                      ◇
                    </span>
                    <p>Largest outgoing entry</p>
                    <strong>{insights.largest ? showMoney(insights.largest.amount) : '—'}</strong>
                    <small>
                      {insights.largest
                        ? `${insights.largest.description} · ${insights.largest.date}`
                        : 'No new outgoing entry selected'}
                    </small>
                  </article>
                </div>
                <p>
                  Based on new selected entries in this period. Previously imported entries are
                  excluded. This is activity, not a verified account balance.
                </p>
                {!insights.complete && (
                  <p role="status">
                    Check invalid amounts and unclassified selected entries to calculate this
                    snapshot.
                  </p>
                )}
              </section>
              <section className="statement-checklist" aria-label="Statement review checklist">
                <div>
                  <h3>A few checks before you import</h3>
                  <p>
                    Pick a step to focus your review. An entry may appear in more than one step.
                  </p>
                </div>
                <div className="statement-checklist-grid">
                  {reviewChecklist.map(([filter, count, label]) => (
                    <button
                      className={
                        reviewFilter === filter
                          ? 'statement-check-step is-active'
                          : 'statement-check-step'
                      }
                      key={filter}
                      type="button"
                      disabled={busy || count === 0}
                      aria-pressed={reviewFilter === filter}
                      onClick={() => focusReview(filter)}
                    >
                      <strong>{count}</strong>
                      <span>{label}</span>
                      <span aria-hidden="true">{count ? '→' : '✓'}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="statement-check-reset"
                  disabled={busy}
                  onClick={() => focusReview('all')}
                >
                  Show all entries
                </button>
              </section>
              {allAlreadyImported && (
                <p role="status" className="inline-notice">
                  Nothing new to import. Every entry in this period is already recorded for this
                  account. Re-uploading does not change existing amounts, categories or types.
                  Discard this preview to upload another statement, or choose another covered month.
                </p>
              )}
              {plan.conflicts > 0 && (
                <p role="alert" className="inline-error">
                  A statement reference conflicts with existing details. Check the source before
                  importing.
                </p>
              )}
              {plan.similar > 0 && (
                <p className="inline-notice">
                  Review {plan.similar} possible overlaps with manual entries or other imports.
                  Confirm a similar entry is distinct before including another.
                </p>
              )}
              <p>
                {personTransfers
                  ? 'Person-to-person money received is transfer in; money sent is transfer out. These are tracked separately from income and spending. '
                  : 'Transfers mean movements between your own accounts. '}
                Review suggested types before importing. Unknown entries start excluded. Suggestions
                from your history use your saved category choices.
              </p>
              <p>
                Transaction references prevent repeat imports for this account. Without a reference,
                matching uses the date, amount, description and occurrence; check overlapping
                statements carefully.
              </p>
              {warnings.map((warning, index) => (
                <p key={index} className="inline-notice">
                  {warning}
                </p>
              ))}
              <div ref={reviewControls} className="statement-controls statement-review-controls">
                <label>
                  Find an entry
                  <input
                    type="search"
                    value={search}
                    disabled={busy}
                    placeholder="Description, reference or date"
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </label>
                <label>
                  Show entries
                  <select
                    value={reviewFilter}
                    disabled={busy}
                    onChange={(event) => setReviewFilter(event.target.value)}
                  >
                    <option value="all">All entries</option>
                    <option value="unreviewed">Selected entries needing review</option>
                    <option value="unknown">Purpose not classified</option>
                    <option value="uncategorized">Income/expenses without a category</option>
                    <option value="direction">Direction-based transfer suggestions</option>
                    <option value="balance">Balance and charge checks</option>
                    <option value="duplicates">Already imported entries</option>
                  </select>
                </label>
              </div>
              <section className="statement-category-batches" aria-label="Categorize in batches">
                <div>
                  <p className="eyebrow">FEWER CLICKS, MORE CLARITY</p>
                  <h3>Categorize in batches</h3>
                  <p>
                    Choose once for a whole batch, then apply your choices together. Existing
                    categories stay unchanged. Transfers do not need a category.
                  </p>
                </div>
                {categoryBatches.length > 0 ? (
                  <>
                    <div className="statement-category-defaults">
                      {['expense', 'income']
                        .filter((type) => categoryBatches.some((b) => b.type === type))
                        .map((type) => (
                          <label key={type}>
                            Default for remaining {type === 'expense' ? 'expenses' : 'income'}
                            <select
                              disabled={busy}
                              value={batchChoices[`type:${type}`] || ''}
                              onChange={(e) =>
                                setBatchChoices((c) => ({ ...c, [`type:${type}`]: e.target.value }))
                              }
                            >
                              <option value="">Choose per batch below</option>
                              {data.categories
                                .filter((c) => c.type === type)
                                .map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                            </select>
                          </label>
                        ))}
                    </div>
                    <p>
                      Defaults cover only batches without their own choice. Similar wording can
                      cover different purposes; review exceptions in the table before importing.
                    </p>
                    <div className="statement-category-batch-grid">
                      {categoryBatches.map((batch) => (
                        <article key={batch.key}>
                          <div>
                            <h4>{batch.label}</h4>
                            <p>
                              {batch.indices.length} entries · {batch.type} ·{' '}
                              {showMoney(batch.total)}
                            </p>
                          </div>
                          <label>
                            Category for {batch.label} ({batch.type})
                            <select
                              disabled={busy}
                              value={batchChoices[batch.key] || ''}
                              onChange={(e) =>
                                setBatchChoices((c) => ({ ...c, [batch.key]: e.target.value }))
                              }
                            >
                              <option value="">
                                {batchChoices[`type:${batch.type}`]
                                  ? 'Use the default above'
                                  : 'Choose a category'}
                              </option>
                              {data.categories
                                .filter((c) => c.type === batch.type)
                                .map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                            </select>
                          </label>
                        </article>
                      ))}
                    </div>
                    <button
                      className="button button-primary"
                      type="button"
                      disabled={busy || !batchResult.changed}
                      onClick={() => {
                        setBatchUndo({ before: rows, after: batchResult.rows })
                        setRows(batchResult.rows)
                        setConfirming(false)
                        setAcceptDifference(false)
                        setBatchChoices({})
                        setNotice(
                          `Categories assigned to ${batchResult.changed} entries in one step. Review the choices before importing.`,
                        )
                      }}
                    >
                      Apply categories to {batchResult.changed} entries
                    </button>
                  </>
                ) : (
                  <p>All selected new income and expense entries have a category.</p>
                )}
                {batchUndo && (
                  <button
                    className="button button-outline"
                    type="button"
                    disabled={busy || rows !== batchUndo.after}
                    onClick={() => {
                      setRows(batchUndo.before)
                      setBatchUndo(null)
                      setConfirming(false)
                      setAcceptDifference(false)
                      setNotice('Batch category choices undone.')
                    }}
                  >
                    Undo batch categories
                  </button>
                )}
              </section>
              {(categoryGroups.length > 0 || categoryGroup) && (
                <div className="statement-card">
                  <label>
                    Group by description
                    <select
                      value={categoryGroup}
                      disabled={busy}
                      onChange={(event) => {
                        const group = categoryGroups.find((item) => item.key === event.target.value)
                        setCategoryGroup(event.target.value)
                        setBulkCategory(group?.suggestedCategoryId || '')
                        setReviewFilter('all')
                        setSearch('')
                      }}
                    >
                      <option value="">All entries</option>
                      {categoryGroup && !activeGroup && (
                        <option value={categoryGroup}>No remaining entries in this group</option>
                      )}
                      {categoryGroups.map((group) => (
                        <option key={group.key} value={group.key}>
                          {group.label} · {group.type} · {group.indices.length} entries
                        </option>
                      ))}
                    </select>
                  </label>
                  {activeGroup?.suggestedCategoryId && (
                    <p>Suggested from saved entries with this description.</p>
                  )}
                </div>
              )}
              <div
                className="statement-card statement-bulk-categories"
                aria-label="Assign categories in bulk"
              >
                <h3>Assign a category to several entries</h3>
                <div className="statement-controls">
                  <label>
                    Category
                    <select
                      value={bulkCategory}
                      disabled={busy}
                      onChange={(event) => setBulkCategory(event.target.value)}
                    >
                      <option value="">Choose a category</option>
                      {['expense', 'income'].map((type) => (
                        <optgroup
                          label={type === 'expense' ? 'Expense categories' : 'Income categories'}
                          key={type}
                        >
                          {data.categories
                            .filter((category) => category.type === type)
                            .map((category) => (
                              <option key={category.id} value={category.id}>
                                {category.name}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  <label className="statement-inline-checkbox">
                    <input
                      type="checkbox"
                      checked={onlyUncategorized}
                      disabled={busy}
                      onChange={(event) => setOnlyUncategorized(event.target.checked)}
                    />
                    Only uncategorized entries
                  </label>
                  <button
                    type="button"
                    className="button button-outline"
                    disabled={busy || !bulkCount}
                    onClick={() => {
                      const result = applyStatementCategory(
                        rows,
                        data.categories,
                        bulkCategory,
                        visibleRows
                          .filter(({ row }) => !priorKeys.has(row.importKey))
                          .map(({ index }) => index),
                        { onlyUncategorized },
                      )
                      setRows(result.rows)
                      setConfirming(false)
                      setAcceptDifference(false)
                      setNotice(
                        `Category assigned to ${result.changed} entries. Check the changes, then mark them reviewed.`,
                      )
                    }}
                  >
                    Apply to {bulkCount} entries
                  </button>
                </div>
                <p>
                  Applies only to included entries in this view with the matching income or expense
                  type. Transfers keep their category separate. Changes must be reviewed before
                  import.
                </p>
              </div>
              <div className="statement-summary" aria-label="Selected entries by type">
                {Object.entries({
                  income: 'Income',
                  expense: 'Expenses',
                  transfer_in: 'Transfers in',
                  transfer_out: 'Transfers out',
                }).map(([type, label]) => (
                  <p key={type}>
                    {label}
                    <strong>
                      {data.currency} {previewTotals[type].toFixed(2)}
                    </strong>
                  </p>
                ))}
              </div>
              <p role="status">
                Showing {visibleRows.length} of {importRows.length} entries in this period.{' '}
                {importRows.filter((row) => row.include).length} selected;{' '}
                {newImportRows.filter((row) => row.include && !row.reviewed).length} new entries
                still need review. Filters do not change which entries will be imported.
              </p>
              {!visibleRows.length && (
                <p>No entries match this view. Change the filter or search to see more.</p>
              )}
              <div className="statement-controls">
                <button
                  type="button"
                  className="button button-outline"
                  disabled={busy || !newImportRows.some((row) => row.include && !row.reviewed)}
                  aria-describedby="statement-review-all-help"
                  onClick={() => {
                    setConfirming(false)
                    setAcceptDifference(false)
                    setRows((current) =>
                      current.map((row) =>
                        row.include &&
                        inStatementMonth(row, importMonth) &&
                        !priorKeys.has(row.importKey)
                          ? { ...row, reviewed: true }
                          : row,
                      ),
                    )
                  }}
                >
                  Review all selected new entries
                </button>
                <p id="statement-review-all-help">
                  Includes selected entries hidden by filters. Importing is a separate action.
                </p>
              </div>
              <div className="statement-table">
                <table>
                  <thead>
                    <tr>
                      <th>Include</th>
                      <th>Date</th>
                      <th>Description</th>
                      <th>Amount</th>
                      <th>Type</th>
                      <th>Category</th>
                      <th>Review</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map(({ row, index }) => (
                      <tr
                        key={index}
                        className={row.include && !row.reviewed ? 'statement-uncertain' : ''}
                      >
                        <td>
                          <input
                            aria-label={`Include row ${index + 1}`}
                            type="checkbox"
                            checked={row.include}
                            disabled={busy}
                            onChange={(event) => patch(index, { include: event.target.checked })}
                          />
                        </td>
                        <td>
                          <input
                            aria-label={`Date row ${index + 1}`}
                            type="date"
                            value={row.date || ''}
                            disabled={busy}
                            onChange={(event) =>
                              patch(index, { date: event.target.value, reviewed: false })
                            }
                          />
                        </td>
                        <td>
                          <input
                            aria-label={`Description row ${index + 1}`}
                            value={row.description}
                            maxLength={500}
                            disabled={busy}
                            onChange={(event) =>
                              patch(index, { description: event.target.value, reviewed: false })
                            }
                          />
                          <small>
                            {row.reference || 'No reference'}
                            {priorKeys.has(row.importKey) ? ' · Already imported; skipped' : ''}
                            {row.sourcePage ? ` · Page ${row.sourcePage}` : ''}
                          </small>
                          {row.reviewNotes?.map((note, noteIndex) => (
                            <small className="statement-row-note" key={noteIndex}>
                              {note}
                            </small>
                          ))}
                        </td>
                        <td>
                          <input
                            aria-label={`Amount row ${index + 1}`}
                            type="number"
                            min="0.01"
                            step="0.01"
                            value={row.amount}
                            disabled={busy}
                            onChange={(event) =>
                              patch(index, { amount: event.target.value, reviewed: false })
                            }
                          />
                          {row.flow && (
                            <small>{row.flow === 'in' ? 'Money received' : 'Money sent'}</small>
                          )}
                        </td>
                        <td>
                          <select
                            aria-label={`Type row ${index + 1}`}
                            value={row.type}
                            disabled={busy}
                            onChange={(event) =>
                              patch(index, {
                                type: event.target.value,
                                categoryId: '',
                                method: event.target.value.startsWith('transfer')
                                  ? 'transfer'
                                  : 'uncategorized',
                                reviewed: false,
                              })
                            }
                          >
                            {['unknown', 'expense', 'income', 'transfer_in', 'transfer_out'].map(
                              (type) => (
                                <option key={type} value={type}>
                                  {type.replace('_', ' ')}
                                </option>
                              ),
                            )}
                          </select>
                          {row.type === 'unknown' && (
                            <small>Choose the purpose before including this entry.</small>
                          )}
                        </td>
                        <td>
                          {row.type.startsWith('transfer') ? (
                            <span>Transfer — no category needed</span>
                          ) : (
                            <>
                              <select
                                aria-label={`Category row ${index + 1}`}
                                value={row.categoryId || ''}
                                disabled={busy || row.type === 'unknown'}
                                onChange={(event) =>
                                  patch(index, {
                                    categoryId: event.target.value,
                                    method: event.target.value ? 'manual' : 'uncategorized',
                                    reviewed: false,
                                  })
                                }
                              >
                                <option value="">Uncategorized</option>
                                {data.categories
                                  .filter((category) => category.type === row.type)
                                  .map((category) => (
                                    <option key={category.id} value={category.id}>
                                      {category.name}
                                    </option>
                                  ))}
                              </select>
                              <small>{methodLabels[row.method] || 'Choose a category'}</small>
                            </>
                          )}
                        </td>
                        <td>
                          <label>
                            <input
                              type="checkbox"
                              checked={row.reviewed}
                              disabled={busy}
                              onChange={(event) => patch(index, { reviewed: event.target.checked })}
                            />{' '}
                            Reviewed
                          </label>
                          {hasSimilarStatementRow(data, account, row) && (
                            <label>
                              <input
                                type="checkbox"
                                checked={row.allowSimilar}
                                disabled={busy}
                                onChange={(event) =>
                                  patch(index, { allowSimilar: event.target.checked })
                                }
                              />{' '}
                              Similar entry exists; record another only if distinct
                            </label>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {confirming && plan.newRows > 0 && (
                <section className="statement-card" aria-label="Confirm monthly account update">
                  <h3>Confirm this account update</h3>
                  <p>
                    {importWallet?.name}: {plan.start} to {plan.end}. Only included entries in this
                    period will be imported.
                  </p>
                  <div className="statement-summary">
                    <p>
                      Recorded opening<strong>{showMoney(plan.opening)}</strong>
                    </p>
                    <p>
                      New money received<strong>{showMoney(plan.moneyReceived)}</strong>
                    </p>
                    <p>
                      New money sent, including fees<strong>{showMoney(plan.moneySent)}</strong>
                    </p>
                    <p>
                      Projected recorded balance<strong>{showMoney(plan.projectedClosing)}</strong>
                    </p>
                  </div>
                  <p>
                    Opening balances and transfers affect account funds. Only income and expenses
                    feed those report totals and spending budgets. Fees are already included in
                    money sent and are not subtracted twice.
                  </p>
                  {plan.sourceClosing !== null ? (
                    <p>
                      Last printed transaction balance as of {plan.comparisonDate}:{' '}
                      {showMoney(plan.sourceClosing)}. Difference from the recorded projection:{' '}
                      {showMoney(plan.difference)}.
                    </p>
                  ) : (
                    <p>
                      No supported closing balance was supplied for this period. Check the account
                      starting balance against your statement.
                    </p>
                  )}
                  {plan.balanceMismatch && (
                    <label className="statement-inline-checkbox">
                      <input
                        type="checkbox"
                        checked={acceptDifference}
                        disabled={busy}
                        onChange={(event) => setAcceptDifference(event.target.checked)}
                      />
                      I checked the starting balance, excluded entries and overlaps. Import the
                      selected activity despite this balance difference.
                    </label>
                  )}
                  <p>
                    The printed balance does not overwrite your account balance. Already imported
                    references will be skipped again when saving.
                  </p>
                </section>
              )}
              <div id="statement-confirm-help" role="status">
                {allAlreadyImported ? (
                  <p>Nothing new to import. These entries are already recorded for this account.</p>
                ) : plan.newRows === 0 ? (
                  <p>Select at least one new entry in this period to update the account.</p>
                ) : (
                  <>
                    {problem && <p>{problem}</p>}
                    {plan.conflicts > 0 && (
                      <p>
                        Resolve {plan.conflicts} conflicting references or exclude those entries
                        before confirming.
                      </p>
                    )}
                    {plan.similar > 0 && (
                      <p>
                        Check {plan.similar} possible duplicate entries. Exclude them, or mark each
                        as distinct only if it is a separate transaction.
                      </p>
                    )}
                    {confirming && plan.balanceMismatch && !acceptDifference && (
                      <p>
                        The recorded balance differs from the statement. Check the figures above,
                        then acknowledge the difference if you want to import this activity.
                      </p>
                    )}
                  </>
                )}
              </div>
              <div className="statement-controls">
                <button
                  className="button button-primary"
                  aria-describedby="statement-confirm-help"
                  disabled={
                    busy ||
                    plan.newRows === 0 ||
                    (confirming && !!problem) ||
                    plan.conflicts > 0 ||
                    plan.similar > 0 ||
                    (confirming && plan.balanceMismatch && !acceptDifference)
                  }
                  onClick={() => {
                    if (!confirming) {
                      setConfirming(true)
                      setAcceptDifference(false)
                      return
                    }
                    run(async () => {
                      const result = await saveStatement(requireSupabase(), {
                        walletId: account,
                        epoch: data.epoch,
                        currency: data.currency,
                        rows: newImportRows,
                        categories: data.categories,
                      })
                      if (!live.current) return
                      setSuccess({ saved: result.saved, skipped: result.skipped + plan.duplicates })
                      setRows([])
                      setConfirming(false)
                      setNotice('')
                      try {
                        await refresh()
                      } catch {
                        setError(
                          'The update was saved, but refreshed balances could not be loaded. Reload the page to see them.',
                        )
                      }
                    })
                  }}
                >
                  {allAlreadyImported
                    ? 'Nothing new to import'
                    : confirming
                      ? 'Confirm account update'
                      : 'Review monthly update'}
                </button>
                <button
                  className="button button-outline"
                  disabled={busy}
                  onClick={() => {
                    setRows([])
                    setConfirming(false)
                    setOverview(null)
                    setPriorImports([])
                    setWarnings([])
                    setSearch('')
                    setBulkCategory('')
                    setOnlyUncategorized(true)
                    setReviewFilter('all')
                    setError('')
                    setNotice('Preview discarded without importing its entries.')
                  }}
                >
                  Discard preview
                </button>
              </div>
            </section>
          )}
        </>
      )}
    </section>
  )
}
