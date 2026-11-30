import Skeleton from '../../components/ui/Skeleton.jsx'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import MonthlyCashflowChart from '../../components/dashboard/MonthlyCashflowChart.jsx'
import PredictiveBudgeting from '../../components/dashboard/PredictiveBudgeting.jsx'
import Icon from '../../components/ui/Icon.jsx'
import { useAuth } from '../../context/useAuth.js'
import { formatCurrency, formatTransactionDate } from '../../lib/formatCurrency.js'
import { getProfile } from '../../services/profileService.js'
import { getBudgetSpending, listBudgets } from '../../services/budgetService.js'
import {
  getCategorySpending,
  getDailySpending,
  getFinancialTotals,
  getMonthlyCashflow,
  listRecentTransactions,
} from '../../services/analyticsService.js'
import { buildSpendingInsights } from '../../services/insightService.js'
import { listCategories } from '../../services/categoryService.js'
import { createTransaction } from '../../services/transactionService.js'
import { listSavingsGoals } from '../../services/savingsGoalService.js'
import { completeOnboarding } from '../../services/onboardingService.js'
import { listRecurringItems, recordRecurringOccurrence } from '../../services/recurringService.js'
import { getRecordedAccountFunds } from '../../services/accountFundsService.js'

function currentMonth() {
  const now = new Date()
  return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0')
}

function previousMonth(month) {
  const date = new Date(month + '-01T12:00:00')
  date.setMonth(date.getMonth() - 1)
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0')
}

function monthLabel(month) {
  return new Intl.DateTimeFormat('en-GH', { month: 'long', year: 'numeric' }).format(
    new Date(month + '-01T12:00:00'),
  )
}

function todayAsInputValue() {
  const now = new Date()
  const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
  return localDate.toISOString().slice(0, 10)
}

function blankQuickAdd() {
  return {
    type: 'expense',
    amount: '',
    categoryId: '',
    walletId: '',
    description: '',
    transactionDate: todayAsInputValue(),
  }
}

export default function Dashboard() {
  const { user } = useAuth()
  const latestMonth = currentMonth()
  const [month, setMonth] = useState(latestMonth)
  const [currency, setCurrency] = useState('GHS')
  const [profile, setProfile] = useState(null)
  const [totals, setTotals] = useState(null)
  const [recentTransactions, setRecentTransactions] = useState([])
  const [cashflow, setCashflow] = useState([])
  const [categorySpending, setCategorySpending] = useState([])
  const [previousCategorySpending, setPreviousCategorySpending] = useState([])
  const [dailySpending, setDailySpending] = useState([])
  const [budgets, setBudgets] = useState([])
  const [spendingByCategory, setSpendingByCategory] = useState({})
  const [categories, setCategories] = useState([])
  const [goals, setGoals] = useState([])
  const [goalsUnavailable, setGoalsUnavailable] = useState(false)
  const [goalsError, setGoalsError] = useState('')
  const [accountFunds, setAccountFunds] = useState(null)
  const [recurringItems, setRecurringItems] = useState([])
  const [recurringNotice, setRecurringNotice] = useState('')
  const [recurringError, setRecurringError] = useState('')
  const [savingRecurringId, setSavingRecurringId] = useState('')
  const [quickAdd, setQuickAdd] = useState(blankQuickAdd)
  const [quickAddOpen, setQuickAddOpen] = useState(false)
  const [savingQuickAdd, setSavingQuickAdd] = useState(false)
  const [quickAddError, setQuickAddError] = useState('')
  const [quickAddNotice, setQuickAddNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)

  useEffect(() => {
    if (!quickAddOpen) return undefined
    const frame = window.requestAnimationFrame(() =>
      document.getElementById('dashboard-quick-add-amount')?.focus(),
    )
    return () => window.cancelAnimationFrame(frame)
  }, [quickAddOpen, loading])

  useEffect(() => {
    if (!user?.id) return undefined
    let active = true
    Promise.all([
      getProfile(user.id),
      getFinancialTotals(user.id, month),
      listRecentTransactions(user.id, 5),
      getMonthlyCashflow(user.id, month, 6),
      getCategorySpending(user.id, month),
      getCategorySpending(user.id, previousMonth(month)),
      listBudgets(user.id, month),
      getBudgetSpending(user.id, month),
      getDailySpending(user.id, month).catch(() => []),
      listCategories(user.id).catch(() => []),
      listSavingsGoals(user.id)
        .then((rows) => ({ rows, error: '' }))
        .catch((loadError) => ({
          rows: [],
          error: loadError?.message || 'Could not load savings goal transfers.',
        })),
      listRecurringItems(user.id).catch(() => []),
      getRecordedAccountFunds(user.id).catch(() => null),
    ])
      .then(
        ([
          profileRow,
          totalRows,
          transactionRows,
          cashflowRows,
          categoryRows,
          previousRows,
          budgetRows,
          spending,
          dailyRows,
          categoryList,
          goalResult,
          recurringRows,
          funds,
        ]) => {
          if (!active) return
          setProfile(profileRow)
          setCurrency(profileRow.currency || 'GHS')
          setTotals(totalRows)
          setRecentTransactions(transactionRows)
          setCashflow(cashflowRows)
          setCategorySpending(categoryRows)
          setPreviousCategorySpending(previousRows)
          setBudgets(budgetRows)
          setSpendingByCategory(spending)
          setDailySpending(dailyRows)
          setCategories(categoryList)
          setGoals(goalResult.rows)
          setGoalsUnavailable(Boolean(goalResult.error))
          setGoalsError(goalResult.error)
          setRecurringItems(recurringRows)
          setAccountFunds(funds)
        },
      )
      .catch((loadError) => {
        if (active) setError(loadError?.message || 'Could not load your financial overview.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [month, refreshVersion, user?.id])

  const allocatedToGoals = goals.reduce((sum, goal) => sum + Number(goal.saved_amount || 0), 0)
  const balance = goalsUnavailable || !accountFunds ? null : accountFunds.total - allocatedToGoals
  const goalTransfersThisMonthCents = goals.reduce(
    (sum, goal) =>
      sum +
      (goal.movements || [])
        .filter((movement) => movement.movement_date?.slice(0, 7) === month)
        .reduce(
          (goalTotal, movement) =>
            goalTotal +
            (movement.direction === 'contribution' ? 1 : -1) *
              Math.round(Number(movement.amount || 0) * 100),
          0,
        ),
    0,
  )
  const goalTransfersThisMonth = goalTransfersThisMonthCents / 100
  const goalTransfersLabel =
    goalTransfersThisMonthCents === 0
      ? 'No goal transfers this month'
      : `${goalTransfersThisMonthCents < 0 ? 'Net withdrawn' : 'Net moved'} ${formatCurrency(Math.abs(goalTransfersThisMonth), currency)} this month`
  const savings = totals ? totals.monthIncome - totals.monthExpenses : 0
  const savingsRate =
    totals?.monthIncome > 0 ? Math.round((savings / totals.monthIncome) * 100) : null
  const insights = buildSpendingInsights({
    month,
    categorySpending,
    previousCategorySpending,
    budgets,
    spendingByCategory,
    dailySpending,
    currency,
  })
  const budgetAlerts = budgets
    .map((budget) => {
      const spent = spendingByCategory[budget.category_id] ?? 0
      const percent = Number(budget.amount) > 0 ? (spent / Number(budget.amount)) * 100 : 0
      return {
        id: budget.id,
        name: budget.category?.name || 'Expense category',
        spent,
        limit: Number(budget.amount),
        percent,
      }
    })
    .filter((budget) => budget.percent >= 80)
  const categoriesForType = categories.filter((category) => category.type === quickAdd.type)

  function changeMonth(value) {
    if (!value || value > latestMonth) return
    setLoading(true)
    setError('')
    setMonth(value)
  }

  function retryLoading() {
    setLoading(true)
    setError('')
    setRefreshVersion((version) => version + 1)
  }

  async function submitQuickAdd(event) {
    event.preventDefault()
    if (!user?.id) return
    setSavingQuickAdd(true)
    setQuickAddError('')
    setQuickAddNotice('')
    try {
      await createTransaction(user.id, quickAdd)
      setQuickAdd((current) => ({
        ...blankQuickAdd(),
        type: current.type,
        walletId: current.walletId,
      }))
      setQuickAddNotice('Transaction added.')
      setLoading(true)
      setRefreshVersion((version) => version + 1)
    } catch (saveError) {
      setQuickAddError(saveError?.message || 'Could not save this transaction.')
    } finally {
      setSavingQuickAdd(false)
    }
  }

  async function actOnRecurring(item, action) {
    setSavingRecurringId(item.id)
    setRecurringError('')
    setRecurringNotice('')
    try {
      await recordRecurringOccurrence(user.id, item.id, action)
      setRecurringNotice(
        action === 'log' ? `${item.description} logged for today.` : `${item.description} skipped.`,
      )
      setLoading(true)
      setRefreshVersion((version) => version + 1)
    } catch (actionError) {
      setRecurringError(actionError?.message || 'Could not update this reminder.')
    } finally {
      setSavingRecurringId('')
    }
  }

  return (
    <section className="dashboard-page">
      <div className="dashboard-heading">
        <div>
          <h1>
            {profile?.full_name
              ? 'Welcome back, ' + profile.full_name.split(' ')[0]
              : 'Your overview'}
          </h1>
          <p className="dashboard-description">
            Here’s where things stand for {monthLabel(month)}.
          </p>
        </div>
        <div className="dashboard-heading-actions">
          <Link className="button button-primary" to="/dashboard/statements">
            Update from statement
          </Link>
          <Link className="button button-outline" to="/dashboard/transactions?capture=quick">
            Add expenses
          </Link>
          <label className="filter-field analytics-month-field">
            <span>Overview month</span>
            <input
              type="month"
              max={latestMonth}
              value={month}
              onChange={(event) => changeMonth(event.target.value)}
            />
          </label>
          <button
            className="button button-primary"
            type="button"
            aria-expanded={quickAddOpen}
            aria-controls={quickAddOpen ? 'dashboard-quick-add' : undefined}
            onClick={() => setQuickAddOpen((open) => !open)}
          >
            <Icon name={quickAddOpen ? 'close' : 'plus'} size={17} />
            {quickAddOpen ? 'Close quick add' : 'Add transaction'}
          </button>
        </div>
      </div>

      {error && (
        <div className="inline-error dashboard-error" role="alert">
          <span>{error}</span>
          <button className="row-action" type="button" onClick={retryLoading}>
            Try again
          </button>
        </div>
      )}
      {loading && <Skeleton label="Loading your overview…" />}

      {!loading && !error && totals && (
        <>
          {quickAddOpen && (
            <form
              className="dashboard-quick-add"
              id="dashboard-quick-add"
              onSubmit={submitQuickAdd}
            >
              <div className="dashboard-quick-add-copy">
                <div>
                  <strong>A moment to keep things up to date.</strong>
                  <p>Record income or an expense right here.</p>
                </div>
                <button
                  className="icon-button"
                  type="button"
                  onClick={() => setQuickAddOpen(false)}
                  aria-label="Close quick add"
                >
                  <Icon name="close" size={17} />
                </button>
              </div>
              <label className="data-field">
                <span>Type</span>
                <select
                  value={quickAdd.type}
                  onChange={(event) =>
                    setQuickAdd((current) => ({
                      ...current,
                      type: event.target.value,
                      categoryId: '',
                    }))
                  }
                >
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                </select>
              </label>
              <label className="data-field">
                <span>Amount</span>
                <input
                  id="dashboard-quick-add-amount"
                  type="number"
                  min="0.01"
                  max="9999999999.99"
                  step="0.01"
                  inputMode="decimal"
                  required
                  value={quickAdd.amount}
                  onChange={(event) =>
                    setQuickAdd((current) => ({ ...current, amount: event.target.value }))
                  }
                  placeholder="0.00"
                />
              </label>
              <label className="data-field">
                <span>Account</span>
                <select
                  value={quickAdd.walletId}
                  onChange={(event) =>
                    setQuickAdd((current) => ({ ...current, walletId: event.target.value }))
                  }
                >
                  <option value="">Unassigned</option>
                  {accountFunds?.wallets?.map((wallet) => (
                    <option key={wallet.id} value={wallet.id}>
                      {wallet.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="data-field">
                <span>Category</span>
                <select
                  required
                  value={quickAdd.categoryId}
                  onChange={(event) =>
                    setQuickAdd((current) => ({ ...current, categoryId: event.target.value }))
                  }
                >
                  <option value="">Choose a category</option>
                  {categoriesForType.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="data-field">
                <span>Date</span>
                <input
                  type="date"
                  required
                  value={quickAdd.transactionDate}
                  onChange={(event) =>
                    setQuickAdd((current) => ({ ...current, transactionDate: event.target.value }))
                  }
                />
              </label>
              <button
                className="button button-primary"
                type="submit"
                disabled={savingQuickAdd || categoriesForType.length === 0}
              >
                {savingQuickAdd ? 'Saving…' : 'Save'}
              </button>
              {quickAddNotice && (
                <p className="inline-notice dashboard-quick-add-status" role="status">
                  {quickAddNotice}
                </p>
              )}
              {quickAddError && (
                <p className="inline-error dashboard-quick-add-status" role="alert">
                  {quickAddError}
                </p>
              )}
              {categoriesForType.length === 0 && (
                <p className="form-hint dashboard-quick-add-status">
                  Add a {quickAdd.type} category first, then you can save from here.
                </p>
              )}
            </form>
          )}

          {profile?.onboarding_completed === false && (
            <FirstRunSetup
              categories={categories}
              budgets={budgets}
              month={month}
              onQuickAdd={() => setQuickAddOpen(true)}
              onComplete={async (setup) => {
                await completeOnboarding(user.id, setup)
                setProfile((current) => ({ ...current, onboarding_completed: true }))
                setLoading(true)
                setRefreshVersion((version) => version + 1)
              }}
            />
          )}

          <div className="dashboard-summary-grid">
            <article className="dashboard-summary-card dashboard-balance-card">
              <span>
                {accountFunds?.accounts
                  ? 'Current account funds outside goals'
                  : 'Recorded net outside goals'}{' '}
                <i className="summary-icon">
                  <Icon name="wallet" size={18} />
                </i>
              </span>
              <strong>{balance === null ? '—' : formatCurrency(balance, currency)}</strong>
              <small>
                {balance === null
                  ? 'Account or savings data is unavailable · reload to retry'
                  : `${formatCurrency(accountFunds.total, currency)} recorded funds − ${formatCurrency(allocatedToGoals, currency)} in goals · before planned bills; not a live bank balance`}
              </small>
              {accountFunds?.accounts > 0 && accountFunds.unassignedCount > 0 && (
                <small>
                  {accountFunds.unassignedCount}{' '}
                  {accountFunds.unassignedCount === 1 ? 'entry has' : 'entries have'} no account and{' '}
                  {accountFunds.unassignedCount === 1 ? 'is' : 'are'} excluded from this funds
                  figure. Assign them to an account to complete the picture.
                </small>
              )}
            </article>
            <article className="dashboard-summary-card">
              <span>
                Income this month{' '}
                <i className="summary-icon">
                  <Icon name="arrow-down-left" size={18} />
                </i>
              </span>
              <strong>{formatCurrency(totals.monthIncome, currency)}</strong>
              <small>{monthLabel(month)}</small>
            </article>
            <article className="dashboard-summary-card">
              <span>
                Expenses this month{' '}
                <i className="summary-icon is-expense">
                  <Icon name="arrow-up-right" size={18} />
                </i>
              </span>
              <strong>{formatCurrency(totals.monthExpenses, currency)}</strong>
              <small>{monthLabel(month)}</small>
            </article>
            <article className={'dashboard-summary-card' + (savings < 0 ? ' is-negative' : '')}>
              <span>
                Net cash flow this month{' '}
                <i className="summary-icon">
                  <Icon name="chart" size={18} />
                </i>
              </span>
              <strong>{formatCurrency(savings, currency)}</strong>
              <small>
                {savingsRate === null
                  ? 'No income recorded this month'
                  : savingsRate + '% of income · goal transfers are internal'}
              </small>
            </article>
          </div>

          <details className="dashboard-outlook-disclosure">
            <summary>
              <span className="outlook-summary-icon">
                <Icon name="chart" size={21} />
              </span>
              <span className="outlook-summary-copy">
                <strong>Spending outlook</strong>
                <span>See estimated spending for this month.</span>
              </span>
              <span className="outlook-summary-action">
                View outlook <Icon name="chevron-right" size={16} />
              </span>
            </summary>
            <PredictiveBudgeting
              userId={user?.id}
              month={month}
              currency={currency}
              refreshVersion={refreshVersion}
              compact
            />
          </details>

          {budgetAlerts.length > 0 && (
            <section className="dashboard-budget-alerts" aria-label="Budget alerts">
              <div className="dashboard-budget-alert-heading">
                <span aria-hidden="true">!</span>
                <div>
                  <strong>Budget alerts</strong>
                  <small>
                    {budgetAlerts.length}{' '}
                    {budgetAlerts.length === 1 ? 'category is' : 'categories are'} at least 80% of
                    their monthly limit
                  </small>
                </div>
                <Link to="/dashboard/budgets">Review budgets →</Link>
              </div>
              <div className="dashboard-budget-alert-list">
                {budgetAlerts.slice(0, 3).map((budget) => (
                  <div key={budget.id}>
                    <strong>{budget.name}</strong>
                    <span>
                      {budget.percent > 100
                        ? `Over by ${formatCurrency(budget.spent - budget.limit, currency)}`
                        : budget.percent >= 100
                          ? 'Budget limit reached'
                          : `${Math.round(budget.percent)}% used · ${formatCurrency(budget.limit - budget.spent, currency)} left`}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="dashboard-main-grid">
            <section
              className="dashboard-panel dashboard-cashflow-panel"
              aria-labelledby="dashboard-cashflow-title"
            >
              <div className="dashboard-panel-heading">
                <div>
                  <h2 id="dashboard-cashflow-title">Income and expenses</h2>
                  <p>Monthly totals over the last six months</p>
                </div>
                <Link to="/dashboard/analytics">
                  View analytics <Icon name="arrow-right" size={14} />
                </Link>
              </div>
              {cashflow.some((row) => row.income > 0 || row.expenses > 0) ? (
                <MonthlyCashflowChart rows={cashflow} currency={currency} />
              ) : (
                <div className="dashboard-panel-empty">
                  <span className="empty-state-icon">
                    <Icon name="transactions" size={21} />
                  </span>
                  <p>Add a transaction to start your monthly overview.</p>
                </div>
              )}
            </section>

            <section
              className="dashboard-panel dashboard-insights-panel"
              aria-labelledby="dashboard-insights-title"
            >
              <div className="dashboard-panel-heading">
                <div>
                  <h2 id="dashboard-insights-title">Spending insights</h2>
                  <p>Observations from your recorded activity</p>
                </div>
                <Link to="/dashboard/analytics">
                  Explore <Icon name="arrow-right" size={14} />
                </Link>
              </div>
              {insights.length > 0 ? (
                <ul className="dashboard-insight-list">
                  {insights.slice(0, 3).map((insight) => (
                    <li
                      className={
                        'dashboard-insight' + (insight.tone === 'attention' ? ' is-attention' : '')
                      }
                      key={insight.id}
                    >
                      <span aria-hidden="true">
                        {insight.tone === 'attention' ? '!' : <Icon name="chart" size={17} />}
                      </span>
                      <div>
                        <strong>{insight.title}</strong>
                        <p>{insight.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="dashboard-panel-empty">
                  <span className="empty-state-icon">
                    <Icon name="chart" size={21} />
                  </span>
                  <p>Insights will appear as you record more income and expenses.</p>
                </div>
              )}
            </section>

            <section
              className="dashboard-panel dashboard-recent-panel"
              aria-labelledby="dashboard-recent-title"
            >
              <div className="dashboard-panel-heading">
                <div>
                  <h2 id="dashboard-recent-title">Recent transactions</h2>
                  <p>Your latest recorded activity</p>
                </div>
                <Link to="/dashboard/transactions">
                  See all <Icon name="arrow-right" size={14} />
                </Link>
              </div>
              {recentTransactions.length > 0 ? (
                <ul className="dashboard-transaction-list">
                  {recentTransactions.map((transaction) => (
                    <li key={transaction.id}>
                      <span
                        className={'dashboard-transaction-mark type-' + transaction.type}
                        aria-hidden="true"
                      >
                        <Icon
                          name={
                            transaction.type === 'income' ? 'arrow-down-left' : 'arrow-up-right'
                          }
                          size={18}
                        />
                      </span>
                      <div className="dashboard-transaction-copy">
                        <strong>
                          {transaction.description || transaction.category?.name || 'Transaction'}
                        </strong>
                        <span>
                          {formatTransactionDate(transaction.transaction_date)} ·{' '}
                          {transaction.category?.name || 'Category'}
                        </span>
                      </div>
                      <strong className={'dashboard-transaction-amount amount-' + transaction.type}>
                        {transaction.type === 'income' ? '+' : '−'}
                        {formatCurrency(transaction.amount, currency)}
                      </strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="dashboard-panel-empty">
                  <span className="empty-state-icon">
                    <Icon name="transactions" size={21} />
                  </span>
                  <p>No transactions yet. Add an income or expense to begin.</p>
                  <Link to="/dashboard/transactions">Add your first transaction</Link>
                </div>
              )}
            </section>

            <section
              className="dashboard-panel dashboard-budget-panel"
              aria-labelledby="dashboard-budget-title"
            >
              <div className="dashboard-panel-heading">
                <div>
                  <h2 id="dashboard-budget-title">Budget progress</h2>
                  <p>{monthLabel(month)}</p>
                </div>
                <Link to="/dashboard/budgets">
                  Manage <Icon name="arrow-right" size={14} />
                </Link>
              </div>
              {budgets.length > 0 ? (
                <div className="dashboard-budget-list">
                  {budgets.slice(0, 4).map((budget) => {
                    const limit = Number(budget.amount)
                    const spent = spendingByCategory[budget.category_id] ?? 0
                    const percent = limit ? (spent / limit) * 100 : 0
                    return (
                      <div className="dashboard-budget-row" key={budget.id}>
                        <div>
                          <strong>{budget.category?.name || 'Expense category'}</strong>
                          <span>
                            {formatCurrency(spent, currency)} of {formatCurrency(limit, currency)}
                          </span>
                        </div>
                        <div
                          className={
                            'dashboard-budget-track' +
                            (percent >= 100 ? ' is-over' : percent >= 80 ? ' is-near' : '')
                          }
                        >
                          <span style={{ width: Math.min(100, percent) + '%' }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="dashboard-panel-empty">
                  <span className="empty-state-icon">
                    <Icon name="budgets" size={21} />
                  </span>
                  <p>You haven’t set a monthly budget yet.</p>
                  <Link to="/dashboard/budgets">Create a budget</Link>
                </div>
              )}
            </section>

            <section
              className="dashboard-panel dashboard-goals-panel"
              aria-labelledby="dashboard-goals-title"
            >
              <div className="dashboard-panel-heading">
                <div>
                  <h2 id="dashboard-goals-title">Savings goals</h2>
                  <p>
                    {goalsUnavailable
                      ? 'Savings data is unavailable; the cash estimate is hidden.'
                      : `Progress from goal transfers · ${goalTransfersLabel}`}
                  </p>
                </div>
                <Link to="/dashboard/goals">
                  Manage <Icon name="arrow-right" size={14} />
                </Link>
              </div>
              {goalsUnavailable ? (
                <div className="dashboard-panel-empty" role="alert">
                  <span className="empty-state-icon" aria-hidden="true">
                    !
                  </span>
                  <p>{goalsError} The cash estimate stays hidden until this data loads.</p>
                </div>
              ) : goals.length > 0 ? (
                <div className="dashboard-budget-list">
                  {goals.slice(0, 4).map((goal) => {
                    const saved = Number(goal.saved_amount)
                    const target = Number(goal.target_amount)
                    const percent = target ? (saved / target) * 100 : 0
                    return (
                      <div className="dashboard-budget-row" key={goal.id}>
                        <div>
                          <strong>{goal.name}</strong>
                          <span>
                            {formatCurrency(saved, currency)} of {formatCurrency(target, currency)}
                          </span>
                        </div>
                        <div className="dashboard-budget-track">
                          <span style={{ width: Math.min(100, percent) + '%' }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="dashboard-panel-empty">
                  <span className="empty-state-icon">
                    <Icon name="goals" size={21} />
                  </span>
                  <p>Set a savings target to see progress here.</p>
                  <Link to="/dashboard/goals">Create a goal</Link>
                </div>
              )}
            </section>

            <section
              className="dashboard-panel dashboard-recurring-panel"
              aria-labelledby="dashboard-recurring-title"
            >
              <div className="dashboard-panel-heading">
                <div>
                  <h2 id="dashboard-recurring-title">Recurring reminders</h2>
                  <p>Confirm each one before it enters your records</p>
                </div>
                <Link to="/dashboard/recurring">
                  Manage <Icon name="arrow-right" size={14} />
                </Link>
              </div>
              {recurringNotice && (
                <p className="inline-notice recurring-feedback" role="status">
                  {recurringNotice}
                </p>
              )}
              {recurringError && (
                <p className="inline-error recurring-feedback" role="alert">
                  {recurringError}
                </p>
              )}
              {recurringItems.filter((item) => item.is_active).length ? (
                <div className="dashboard-recurring-list">
                  {recurringItems
                    .filter((item) => item.is_active)
                    .slice(0, 4)
                    .map((item) => {
                      const due = item.next_due_date <= todayAsInputValue()
                      return (
                        <article className="dashboard-recurring-row" key={item.id}>
                          <div>
                            <strong>{item.description}</strong>
                            <span>
                              {item.category?.name || 'Category'} ·{' '}
                              {formatCurrency(item.amount, currency)} ·{' '}
                              {due ? 'Due now' : `Due ${formatTransactionDate(item.next_due_date)}`}
                            </span>
                          </div>
                          {due ? (
                            <div className="dashboard-recurring-actions">
                              <button
                                className="row-action"
                                type="button"
                                disabled={savingRecurringId === item.id}
                                onClick={() => actOnRecurring(item, 'log')}
                              >
                                {savingRecurringId === item.id ? 'Saving…' : 'Log today'}
                              </button>
                              <button
                                className="row-action"
                                type="button"
                                disabled={savingRecurringId === item.id}
                                onClick={() => actOnRecurring(item, 'skip')}
                              >
                                Skip
                              </button>
                            </div>
                          ) : null}
                        </article>
                      )
                    })}
                </div>
              ) : (
                <div className="dashboard-panel-empty">
                  <span className="empty-state-icon">
                    <Icon name="recurring" size={21} />
                  </span>
                  <p>Set a reminder for rent, data, salary, or another regular item.</p>
                  <Link to="/dashboard/recurring">Create a reminder</Link>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </section>
  )
}

function FirstRunSetup({ categories, budgets, month, onComplete, onQuickAdd }) {
  const expenseCategories = categories.filter((category) => category.type === 'expense')
  const alreadyBudgeted = new Set(budgets.map((budget) => budget.category_id))
  const availableCategories = expenseCategories.filter(
    (category) => !alreadyBudgeted.has(category.id),
  )
  const [categoryId, setCategoryId] = useState(availableCategories[0]?.id || '')
  const [amount, setAmount] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!availableCategories.some((category) => category.id === categoryId))
      setCategoryId(availableCategories[0]?.id || '')
  }, [categoryId, categories, budgets])

  async function finish(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      await onComplete({
        budgetCategoryId: amount ? categoryId : '',
        budgetAmount: amount,
        budgetMonth: `${month}-01`,
      })
    } catch (finishError) {
      setError(finishError?.message || 'Could not finish setup.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="first-run-setup" aria-labelledby="first-run-title">
      <div>
        <p className="eyebrow">A QUICK START</p>
        <h2 id="first-run-title">Your money workspace is ready</h2>
        <p>
          Your starter categories are here. Begin with an optional monthly budget, then add income
          and expenses as they happen.
        </p>
      </div>
      <form onSubmit={finish}>
        {availableCategories.length > 0 && (
          <>
            <label className="data-field">
              <span>Optional starter budget category</span>
              <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
                <option value="">Choose an expense category</option>
                {availableCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="data-field">
              <span>
                Monthly budget <small>Optional</small>
              </span>
              <input
                type="number"
                min="0.01"
                max="9999999999.99"
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="Leave blank to skip"
              />
            </label>
          </>
        )}
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button className="button button-primary" type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Finish setup'}
          </button>
          <button className="row-action" type="button" onClick={onQuickAdd}>
            Add my first transaction
          </button>
        </div>
      </form>
    </section>
  )
}
