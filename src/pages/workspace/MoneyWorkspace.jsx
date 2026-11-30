import Skeleton from '../../components/ui/Skeleton.jsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../../context/useAuth.js'
import { requireSupabase } from '../../lib/supabaseClient.js'
import { formatCurrency } from '../../lib/formatCurrency.js'
import { getProfile } from '../../services/profileService.js'
import { listCategories } from '../../services/categoryService.js'
import { listSavingsGoals } from '../../services/savingsGoalService.js'
import { getMonthlyCashflow } from '../../services/analyticsService.js'
import { usePredictiveBudgeting } from '../../hooks/usePredictiveBudgeting.js'
import { localDate, newExpenseDraft } from '../../../shared/expenseCapture.js'
import { estimatePurchasePlan } from '../../../shared/moneyPlanning.js'
import {
  createWallet,
  deleteWallet,
  loadMoneyData,
  reconcileWallet,
  transferWallets,
  updateWallet,
} from '../../../shared/moneyService.js'
import './MoneyWorkspace.css'

const blankOperation = () => ({
  requestId: newExpenseDraft().id,
  date: localDate(),
  amount: '',
  fee: '0',
  feeCategoryId: '',
  fromWalletId: '',
  toWalletId: '',
})
function Field({ label, children }) {
  return (
    <label className="data-field">
      <span>{label}</span>
      {children}
    </label>
  )
}
function MoneyInput({ value, onChange, ...props }) {
  return (
    <input
      type="number"
      inputMode="decimal"
      min="0"
      max="9999999999.99"
      step="0.01"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      {...props}
    />
  )
}

export default function MoneyWorkspace() {
  const { user } = useAuth()
  return user ? <MoneyContent key={user.id} userId={user.id} /> : null
}

function MoneyContent({ userId }) {
  const [tab, setTab] = useState('wallets')
  const [data, setData] = useState({ wallets: [], debts: [], plans: [], epoch: null })
  const [profile, setProfile] = useState({ currency: 'GHS' })
  const [categories, setCategories] = useState([])
  const [goals, setGoals] = useState([])
  const [goalsError, setGoalsError] = useState('')
  const [cashflow, setCashflow] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [wallet, setWallet] = useState({
    id: newExpenseDraft().id,
    name: '',
    kind: 'cash',
    openingBalance: '0',
  })
  const [editingWallet, setEditingWallet] = useState(false)
  const [transfer, setTransfer] = useState(blankOperation)
  const [correction, setCorrection] = useState({
    requestId: newExpenseDraft().id,
    walletId: '',
    actualBalance: '',
    note: '',
    date: localDate(),
  })
  const [history, setHistory] = useState(null)
  const [purchase, setPurchase] = useState({
    name: '',
    cost: '',
    saved: '0',
    contribution: '',
    frequency: 'weekly',
    startDate: localDate(),
    monthlyIncome: '',
    monthlyExpenses: '',
    buffer: '0',
    otherGoalAllocations: '0',
    paydayIntervalDays: '30',
  })
  const [purchaseResult, setPurchaseResult] = useState(null)
  const [version, setVersion] = useState(0)
  const alive = useRef(true)
  const inFlight = useRef(false)
  const month = localDate().slice(0, 7)
  const outlook = usePredictiveBudgeting(userId, month, version)
  const client = requireSupabase()
  const money = (amount) => formatCurrency(amount, profile.currency)
  const balance = data.wallets.reduce((sum, item) => sum + Number(item.balance), 0)
  const expenseCategories = categories.filter((item) => item.type === 'expense')
  const purchaseForecast = useMemo(() => {
    const rows = outlook.forecast?.categories || []
    const predicted = rows.filter((row) => row.forecast !== null)
    return {
      total: predicted.reduce((sum, row) => sum + Number(row.forecast), 0),
      count: predicted.length,
      learned: predicted.some((row) => row.method === 'gradient-boosting'),
      complete:
        predicted.length > 0 &&
        expenseCategories.every((category) =>
          predicted.some((row) => row.categoryId === category.id),
        ),
    }
  }, [outlook.forecast, expenseCategories])

  useEffect(() => {
    alive.current = true
    setLoading(true)
    setError('')
    Promise.all([
      loadMoneyData(client, userId, { includePlanning: false }),
      getProfile(userId),
      listCategories(userId),
      getMonthlyCashflow(userId, month, 4),
      listSavingsGoals(userId)
        .then((rows) => ({ rows, error: '' }))
        .catch(() => ({
          rows: [],
          error: 'Savings goals could not be loaded. You can still enter a purchase plan manually.',
        })),
    ])
      .then(([finance, prefs, cats, trend, savings]) => {
        if (!alive.current) return
        setData(finance)
        setProfile(prefs)
        setCategories(cats)
        setCashflow(trend)
        setGoals(savings.rows)
        setGoalsError(savings.error)
      })
      .catch((failure) => {
        if (alive.current) setError(failure.message || 'Could not load money planning.')
      })
      .finally(() => {
        if (alive.current) setLoading(false)
      })
    return () => {
      alive.current = false
    }
  }, [userId, version, client, month])

  async function action(fn, success) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await fn()
      if (alive.current) {
        setNotice(success)
        setVersion((value) => value + 1)
      }
    } catch (failure) {
      if (alive.current) setError(failure.message || 'Could not complete this operation.')
    } finally {
      inFlight.current = false
      if (alive.current) setBusy(false)
    }
  }
  function walletSelect(value, onChange, label = 'Choose wallet', optional = false) {
    return (
      <select required={!optional} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{label}</option>
        {data.wallets.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name} · {money(item.balance)}
          </option>
        ))}
      </select>
    )
  }
  async function viewWallet(id) {
    setError('')
    const [entries, transactions] = await Promise.all([
      client
        .from('wallet_entries')
        .select('*')
        .eq('user_id', userId)
        .eq('wallet_id', id)
        .order('entry_date', { ascending: false })
        .limit(100),
      client
        .from('transactions')
        .select('*')
        .eq('user_id', userId)
        .eq('wallet_id', id)
        .order('transaction_date', { ascending: false })
        .limit(100),
    ])
    if (!alive.current) return
    if (entries.error || transactions.error) {
      setError('Could not load this wallet’s history.')
      return
    }
    setHistory({
      id,
      rows: [
        ...entries.data.map((item) => ({
          id: item.id,
          date: item.entry_date,
          label: item.note || item.kind,
          amount: Number(item.amount),
        })),
        ...transactions.data.map((item) => ({
          id: item.id,
          date: item.transaction_date,
          label: item.description || item.type,
          amount: Number(item.amount) * (item.type === 'expense' ? -1 : 1),
        })),
      ].sort((a, b) => b.date.localeCompare(a.date)),
    })
  }
  function estimatePurchase() {
    try {
      const hasEstimates = purchase.monthlyIncome !== '' && purchase.monthlyExpenses !== ''
      setPurchaseResult(
        estimatePurchasePlan({
          ...purchase,
          reserved: '0',
          ...(hasEstimates ? {} : { monthlyIncome: undefined, monthlyExpenses: undefined }),
        }),
      )
      setError('')
    } catch (failure) {
      setError(failure.message)
    }
  }
  function useHistory() {
    const completeMonths = cashflow.filter((item) => item.month?.slice(0, 7) < month)
    if (!completeMonths.length) {
      setError('There are no completed months yet. Enter your own income and expense estimates.')
      return
    }
    const avg = (key) =>
      (
        completeMonths.reduce((sum, item) => sum + Number(item[key]), 0) / completeMonths.length
      ).toFixed(2)
    setPurchase((current) => ({
      ...current,
      monthlyIncome: avg('income'),
      monthlyExpenses: avg('expenses'),
    }))
    setNotice(
      `Loaded averages from ${completeMonths.length} completed months. Review them for missing entries and upcoming commitments.`,
    )
  }

  return (
    <section className="finance-page money-page">
      <div className="transactions-heading">
        <div>
          <p className="eyebrow">GIVE EVERY CEDI A PURPOSE</p>
          <h1>Your money, planned</h1>
          <p className="transactions-description">
            Track your accounts and plan affordable purchases from your spending history.
          </p>
        </div>
        <Link className="button button-primary" to="/dashboard/transactions?capture=quick">
          Add expenses
        </Link>
      </div>
      {error && (
        <p className="inline-error" role="alert">
          {error}
          <button
            type="button"
            className="row-action"
            onClick={() => setVersion((value) => value + 1)}
          >
            Reload
          </button>
        </p>
      )}
      {notice && (
        <p className="inline-notice" role="status">
          {notice}
        </p>
      )}
      <div className="money-metrics">
        <article>
          <span>Wallet balances</span>
          <strong>{money(balance)}</strong>
          <small>{data.wallets.length} wallets · one currency</small>
        </article>
      </div>
      <div className="money-tabs" aria-label="Money planning sections">
        {[
          ['wallets', 'Wallets'],
          ['purchase', 'Purchase planner'],
        ].map(([id, label]) => (
          <button
            type="button"
            key={id}
            aria-pressed={tab === id}
            className={tab === id ? 'active' : ''}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {loading && <Skeleton label="Loading your money records…" />}
      {!loading && tab === 'wallets' && (
        <>
          <div className="money-card-grid">
            {data.wallets.map((item) => (
              <article className="money-card" key={item.id}>
                <span className="eyebrow">
                  {item.kind === 'momo' ? 'MOBILE MONEY' : item.kind.toUpperCase()}
                </span>
                <h2>{item.name}</h2>
                <strong className="money-balance">{money(item.balance)}</strong>
                <p>Opening balance {money(item.opening_balance)}</p>
                <div className="capture-actions">
                  <button type="button" className="row-action" onClick={() => viewWallet(item.id)}>
                    History
                  </button>
                  <button
                    type="button"
                    className="row-action"
                    onClick={() => {
                      setWallet({ ...item })
                      setEditingWallet(true)
                    }}
                  >
                    Edit name
                  </button>
                  <button
                    type="button"
                    className="row-action"
                    onClick={() =>
                      setCorrection((current) => ({
                        ...current,
                        walletId: item.id,
                        actualBalance: String(item.balance),
                      }))
                    }
                  >
                    Check balance
                  </button>
                  <button
                    type="button"
                    className="row-action row-action-delete"
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Delete the empty wallet “${item.name}”? Wallets with financial history cannot be deleted.`,
                        )
                      )
                        action(() => deleteWallet(client, userId, item.id), 'Wallet deleted.')
                    }}
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </div>
          {!data.wallets.length && (
            <p className="money-empty">
              Start with a Cash, Bank or Mobile Money wallet. Existing transactions stay unassigned
              until you choose their wallet.
            </p>
          )}
          <div className="money-two-columns">
            <form
              className="money-panel money-form"
              onSubmit={(event) => {
                event.preventDefault()
                action(async () => {
                  if (editingWallet) await updateWallet(client, userId, wallet)
                  else await createWallet(client, userId, wallet)
                  setWallet({
                    id: newExpenseDraft().id,
                    name: '',
                    kind: 'cash',
                    openingBalance: '0',
                  })
                  setEditingWallet(false)
                }, 'Wallet saved.')
              }}
            >
              <h2>{editingWallet ? 'Edit wallet' : 'Add a wallet'}</h2>
              <Field label="Wallet name">
                <input
                  required
                  maxLength={80}
                  value={wallet.name}
                  onChange={(event) =>
                    setWallet((current) => ({ ...current, name: event.target.value }))
                  }
                  placeholder="e.g. MTN MoMo"
                />
              </Field>
              <Field label="Wallet type">
                <select
                  value={wallet.kind}
                  onChange={(event) =>
                    setWallet((current) => ({ ...current, kind: event.target.value }))
                  }
                >
                  <option value="cash">Cash</option>
                  <option value="bank">Bank</option>
                  <option value="momo">Mobile Money</option>
                  <option value="other">Other</option>
                </select>
              </Field>
              {!editingWallet && (
                <Field label={`Opening balance (${profile.currency})`}>
                  <MoneyInput
                    min="-9999999999.99"
                    value={wallet.openingBalance}
                    onChange={(value) =>
                      setWallet((current) => ({ ...current, openingBalance: value }))
                    }
                  />
                </Field>
              )}
              <p className="capture-hint">
                Opening balances and corrections affect wallet balances. They are separate from
                earned income.
              </p>
              <button type="submit" className="button button-primary" disabled={busy}>
                Save wallet
              </button>
            </form>
            <form
              className="money-panel money-form"
              onSubmit={(event) => {
                event.preventDefault()
                action(async () => {
                  await transferWallets(client, userId, transfer)
                  setTransfer(blankOperation())
                }, 'Transfer recorded. Only its fee counts as spending.')
              }}
            >
              <h2>Move money between wallets</h2>
              <Field label="From">
                {walletSelect(transfer.fromWalletId, (value) =>
                  setTransfer((current) => ({ ...current, fromWalletId: value })),
                )}
              </Field>
              <Field label="To">
                {walletSelect(transfer.toWalletId, (value) =>
                  setTransfer((current) => ({ ...current, toWalletId: value })),
                )}
              </Field>
              <div className="money-form-row">
                <Field label="Amount">
                  <MoneyInput
                    required
                    min="0.01"
                    value={transfer.amount}
                    onChange={(value) => setTransfer((current) => ({ ...current, amount: value }))}
                  />
                </Field>
                <Field label="Transfer fee">
                  <MoneyInput
                    value={transfer.fee}
                    onChange={(value) => setTransfer((current) => ({ ...current, fee: value }))}
                  />
                </Field>
              </div>
              {Number(transfer.fee) > 0 && (
                <Field label="Fee category">
                  <select
                    required
                    value={transfer.feeCategoryId}
                    onChange={(event) =>
                      setTransfer((current) => ({ ...current, feeCategoryId: event.target.value }))
                    }
                  >
                    <option value="">Choose category</option>
                    {expenseCategories.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Date">
                <input
                  required
                  type="date"
                  value={transfer.date}
                  onChange={(event) =>
                    setTransfer((current) => ({ ...current, date: event.target.value }))
                  }
                />
              </Field>
              <button
                type="submit"
                className="button button-primary"
                disabled={busy || data.wallets.length < 2}
              >
                Record transfer
              </button>
            </form>
          </div>
          <form
            className="money-panel money-form"
            onSubmit={(event) => {
              event.preventDefault()
              action(async () => {
                await reconcileWallet(client, userId, correction)
                setCorrection({
                  requestId: newExpenseDraft().id,
                  walletId: '',
                  actualBalance: '',
                  note: '',
                  date: localDate(),
                })
              }, 'Balance correction recorded with an audit entry.')
            }}
          >
            <h2>Check a wallet balance</h2>
            <p className="capture-hint">
              Compare your actual balance with your recorded balance. Investigate missing expenses
              before recording a correction.
            </p>
            <div className="money-form-row">
              <Field label="Wallet">
                {walletSelect(correction.walletId, (value) =>
                  setCorrection((current) => ({ ...current, walletId: value })),
                )}
              </Field>
              <Field label="Actual balance">
                <MoneyInput
                  required
                  min="-9999999999.99"
                  value={correction.actualBalance}
                  onChange={(value) =>
                    setCorrection((current) => ({ ...current, actualBalance: value }))
                  }
                />
              </Field>
              <Field label="Reason">
                <input
                  required
                  maxLength={500}
                  value={correction.note}
                  onChange={(event) =>
                    setCorrection((current) => ({ ...current, note: event.target.value }))
                  }
                />
              </Field>
            </div>
            <button
              type="submit"
              className="button button-outline"
              disabled={busy || !data.wallets.length}
            >
              Record correction
            </button>
          </form>
          {history && (
            <div className="money-panel">
              <div className="capture-review-heading">
                <h2>{data.wallets.find((item) => item.id === history.id)?.name} history</h2>
                <button type="button" className="row-action" onClick={() => setHistory(null)}>
                  Close
                </button>
              </div>
              <p className="capture-hint">
                Recent transactions and wallet movements, up to 100 of each. Opening balance is
                shown on the wallet card.
              </p>
              <div className="money-history">
                {history.rows.map((item) => (
                  <article key={item.id}>
                    <span>{item.date}</span>
                    <strong>{item.label}</strong>
                    <span>
                      {item.amount >= 0 ? '+' : '−'}
                      {money(Math.abs(item.amount))}
                    </span>
                  </article>
                ))}
                {!history.rows.length && <p>No recorded activity for this wallet yet.</p>}
              </div>
            </div>
          )}
        </>
      )}
      {!loading && tab === 'purchase' && (
        <div className="money-two-columns">
          <div className="money-panel money-form">
            <h2>When could you afford it?</h2>
            <p className="capture-hint">
              Estimate a contribution schedule using your own income, expenses and commitments.
              Saved money is separate from projected contributions.
            </p>
            <Field label="Purchase or goal">
              <input
                maxLength={80}
                value={purchase.name}
                onChange={(event) =>
                  setPurchase((current) => ({ ...current, name: event.target.value }))
                }
                placeholder="e.g. Laptop"
              />
            </Field>
            {goalsError && (
              <p className="capture-hint" role="status">
                {goalsError}
              </p>
            )}
            {goals.length > 0 && (
              <Field label="Or start from a savings goal">
                <select
                  defaultValue=""
                  onChange={(event) => {
                    const goal = goals.find((item) => item.id === event.target.value)
                    if (goal)
                      setPurchase((current) => ({
                        ...current,
                        name: goal.name,
                        cost: String(goal.target_amount),
                        saved: String(goal.saved_amount),
                      }))
                  }}
                >
                  <option value="">Choose goal</option>
                  {goals.map((goal) => (
                    <option key={goal.id} value={goal.id}>
                      {goal.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <div className="money-form-row">
              <Field label="Purchase cost">
                <MoneyInput
                  value={purchase.cost}
                  onChange={(value) => setPurchase((current) => ({ ...current, cost: value }))}
                />
              </Field>
              <Field label="Already saved">
                <MoneyInput
                  value={purchase.saved}
                  onChange={(value) => setPurchase((current) => ({ ...current, saved: value }))}
                />
              </Field>
            </div>
            <div className="money-form-row">
              <Field label="Expected monthly income">
                <MoneyInput
                  value={purchase.monthlyIncome}
                  onChange={(value) =>
                    setPurchase((current) => ({ ...current, monthlyIncome: value }))
                  }
                />
              </Field>
              <Field label="Expected monthly expenses">
                <MoneyInput
                  value={purchase.monthlyExpenses}
                  onChange={(value) =>
                    setPurchase((current) => ({ ...current, monthlyExpenses: value }))
                  }
                />
              </Field>
            </div>
            <div className="capture-actions">
              <button className="row-action" type="button" onClick={useHistory}>
                Use completed-month averages
              </button>
              {purchaseForecast.complete && (
                <button
                  className="row-action"
                  type="button"
                  onClick={() =>
                    setPurchase((current) => ({
                      ...current,
                      monthlyExpenses: purchaseForecast.total.toFixed(2),
                    }))
                  }
                >
                  Use {purchaseForecast.learned ? 'learned' : 'recent'} spending outlook
                </button>
              )}
            </div>
            {purchaseForecast.count > 0 && !purchaseForecast.complete && (
              <p className="capture-hint">
                The spending outlook covers {purchaseForecast.count} categories. Enter a full
                expense estimate so uncovered spending is included.
              </p>
            )}
            <div className="money-form-row">
              <Field label="Monthly buffer">
                <MoneyInput
                  value={purchase.buffer}
                  onChange={(value) => setPurchase((current) => ({ ...current, buffer: value }))}
                />
              </Field>
              <Field label="Monthly debts & other goal commitments">
                <MoneyInput
                  value={purchase.otherGoalAllocations}
                  onChange={(value) =>
                    setPurchase((current) => ({ ...current, otherGoalAllocations: value }))
                  }
                />
              </Field>
            </div>
            <div className="money-form-row">
              <Field label="Contribution frequency">
                <select
                  value={purchase.frequency}
                  onChange={(event) =>
                    setPurchase((current) => ({ ...current, frequency: event.target.value }))
                  }
                >
                  {['daily', 'weekly', 'monthly', 'payday'].map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </Field>
              <Field label="Chosen contribution (optional)">
                <MoneyInput
                  value={purchase.contribution}
                  onChange={(value) =>
                    setPurchase((current) => ({ ...current, contribution: value }))
                  }
                />
              </Field>
            </div>
            <Field label="First contribution date">
              <input
                type="date"
                value={purchase.startDate}
                onChange={(event) =>
                  setPurchase((current) => ({ ...current, startDate: event.target.value }))
                }
              />
            </Field>
            {purchase.frequency === 'payday' && (
              <Field label="Days between paydays">
                <input
                  type="number"
                  min="1"
                  max="366"
                  value={purchase.paydayIntervalDays}
                  onChange={(event) =>
                    setPurchase((current) => ({
                      ...current,
                      paydayIntervalDays: event.target.value,
                    }))
                  }
                />
              </Field>
            )}
            <button type="button" className="button button-primary" onClick={estimatePurchase}>
              Estimate completion date
            </button>
          </div>
          <div className="money-panel">
            {purchaseResult ? (
              <>
                <span className="eyebrow">YOUR SAVINGS SCENARIO</span>
                <h2>{purchase.name || 'Your purchase'}</h2>
                <strong className="money-balance">
                  {purchaseResult.estimatedCompletionDate || 'Plan needs adjustment'}
                </strong>
                <p>{purchaseResult.explanation}</p>
                <p className="capture-hint">
                  Remaining {money(purchaseResult.remaining)} · Contribution{' '}
                  {money(purchaseResult.contribution)} {purchaseResult.frequency}
                  {purchaseResult.monthlySurplus !== null
                    ? ` · Monthly surplus ${money(purchaseResult.monthlySurplus)}`
                    : ''}
                </p>
                {purchaseResult.warnings.map((warning, index) => (
                  <p className="capture-hint" key={index}>
                    {warning}
                  </p>
                ))}
                <div className="money-history">
                  {purchaseResult.schedule.slice(0, 16).map((item) => (
                    <article key={item.date}>
                      <span>{item.date}</span>
                      <strong>{money(item.amount)}</strong>
                      <span>{money(item.savedAfter)} projected saved</span>
                    </article>
                  ))}
                </div>
                {purchaseResult.schedule.length > 16 && (
                  <p className="capture-hint">
                    Showing the first 16 contributions of {purchaseResult.contributionsRequired}.
                  </p>
                )}
                <p className="capture-hint">
                  Change the contribution, cost or spending assumptions and recalculate to compare
                  scenarios. Estimates depend on complete records and when money actually arrives.
                </p>
              </>
            ) : (
              <>
                <h2>A plan that fits your circumstances</h2>
                <p className="capture-hint">
                  Choose a purchase, enter the amount already saved, and review the money left after
                  expenses and commitments. If there is no surplus, the planner will explain the
                  shortfall.
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
