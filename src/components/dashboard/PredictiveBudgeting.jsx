import { useId } from 'react'
import { Link } from 'react-router'
import { usePredictiveBudgeting } from '../../hooks/usePredictiveBudgeting.js'
import { formatCurrency } from '../../lib/formatCurrency.js'
import './PredictiveBudgeting.css'

const RISK_ORDER = { 'over-budget': 0, 'at-risk': 1, learning: 2, 'within-budget': 3 }
const METHOD_LABELS = {
  'gradient-boosting': 'Learned forecast',
  'recent-average': 'Recent spending estimate',
  'budget-only': 'Learning your pattern',
}

function isAmount(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function riskLabel(row) {
  if (row.risk === 'over-budget') return 'Budget exceeded'
  if (row.risk === 'at-risk') return 'May exceed budget'
  if (row.risk === 'within-budget') return 'Projected within budget'
  return 'Building your outlook'
}

function ForecastCategory({ row, currency }) {
  const hasForecast = isAmount(row.forecast)
  const hasRange =
    hasForecast && isAmount(row.lower) && isAmount(row.upper) && row.upper > row.lower
  const targetDays = Math.min(7, Math.max(0, row.daysRemaining || 0))
  const percent = row.limit > 0 ? Math.min(100, Math.max(0, (row.spent / row.limit) * 100)) : 0
  const projectedExtra = hasForecast ? Math.max(0, row.forecast - row.limit) : 0

  return (
    <li className={'spending-outlook-category risk-' + row.risk}>
      <div className="spending-outlook-category-heading">
        <div>
          <h3>{row.categoryName || 'Expense category'}</h3>
          <span className="spending-outlook-method">
            {METHOD_LABELS[row.method] || 'Learning your pattern'}
          </span>
        </div>
        <span className="spending-outlook-risk">{riskLabel(row)}</span>
      </div>

      <div className="spending-outlook-values">
        <div>
          <span>Recorded so far</span>
          <strong>{formatCurrency(row.spent, currency)}</strong>
          <small>of {formatCurrency(row.limit, currency)} budget</small>
        </div>
        <div>
          <span>Expected month-end spending</span>
          <strong>
            {hasForecast ? formatCurrency(row.forecast, currency) : 'More history needed'}
          </strong>
          <small>
            {hasRange
              ? 'Estimated range: ' +
                formatCurrency(row.lower, currency) +
                '–' +
                formatCurrency(row.upper, currency)
              : hasForecast
                ? 'Based on your recorded activity'
                : 'Keep recording expenses to build a pattern'}
          </small>
        </div>
        {isAmount(row.weeklyTarget) && targetDays > 0 && (
          <div className="spending-outlook-target">
            <span>
              {targetDays === 1
                ? 'Today’s budget target'
                : 'Budget target · next ' + targetDays + ' days'}
            </span>
            <strong>{formatCurrency(row.weeklyTarget, currency)}</strong>
            <small>From {formatCurrency(row.remaining, currency)} left this month</small>
          </div>
        )}
      </div>

      <div
        className="spending-outlook-track"
        role="img"
        aria-label={
          Math.round(row.limit > 0 ? (row.spent / row.limit) * 100 : 0) +
          '% of this category budget recorded'
        }
      >
        <span style={{ width: percent + '%' }} />
      </div>
      {row.risk === 'over-budget' ? (
        <p className="spending-outlook-warning">
          Recorded spending is {formatCurrency(Math.max(0, row.spent - row.limit), currency)} over
          your limit. Review upcoming expenses before spending more in this category.
        </p>
      ) : row.risk === 'at-risk' ? (
        <p className="spending-outlook-warning">
          Your current pattern points to about {formatCurrency(projectedExtra, currency)} above your
          limit. Use the budget target to plan the days ahead.
        </p>
      ) : null}
    </li>
  )
}

export default function PredictiveBudgeting({
  userId,
  month,
  currency = 'GHS',
  refreshVersion = 0,
  compact = false,
  onCreateBudget,
}) {
  const headingId = useId()
  const { forecast, loading, error, retry } = usePredictiveBudgeting(userId, month, refreshVersion)
  const categories = [...(forecast?.categories || [])].sort(
    (a, b) => (RISK_ORDER[a.risk] ?? 4) - (RISK_ORDER[b.risk] ?? 4),
  )
  const rows = compact ? categories.slice(0, 3) : categories
  const isCurrent = forecast?.status === 'ready'
  const predictedCount = categories.filter((row) => isAmount(row.forecast)).length
  const learnedCount = categories.filter((row) => row.method === 'gradient-boosting').length
  const warningCount = categories.filter(
    (row) => row.risk === 'at-risk' || row.risk === 'over-budget',
  ).length
  const usesEstimates = predictedCount > 0 && learnedCount === 0

  return (
    <section
      className={'spending-outlook' + (compact ? ' is-compact' : '')}
      aria-labelledby={headingId}
      aria-busy={loading}
    >
      <div className="spending-outlook-heading">
        <div>
          <p className="eyebrow">PLAN AHEAD</p>
          <h2 id={headingId}>Spending outlook</h2>
          <p>Spot possible overspending early and plan what comes next.</p>
        </div>
        {compact && (
          <Link to="/dashboard/budgets">
            Review budgets <span aria-hidden="true">→</span>
          </Link>
        )}
      </div>

      {loading && (
        <div className="spending-outlook-empty" role="status">
          <span className="auth-spinner" aria-hidden="true" />
          <p>Looking at your recorded spending…</p>
        </div>
      )}

      {!loading && error && (
        <div className="spending-outlook-empty" role="alert">
          <p>{error}</p>
          <button className="row-action" type="button" onClick={retry}>
            Try again
          </button>
        </div>
      )}

      {!loading && !error && forecast && !isCurrent && (
        <div className="spending-outlook-empty">
          <strong>
            {forecast.status === 'historical'
              ? 'This month has finished'
              : 'This month has not started'}
          </strong>
          <p>
            Choose the current month for spending forecasts, early warnings, and weekly budget
            targets.
          </p>
        </div>
      )}

      {!loading && !error && isCurrent && categories.length === 0 && (
        <div className="spending-outlook-empty">
          <strong>Give your spending a plan</strong>
          <p>
            Set a monthly category budget to get spending targets and start building your outlook.
          </p>
          {onCreateBudget ? (
            <button className="row-action" type="button" onClick={onCreateBudget}>
              Create a budget
            </button>
          ) : compact ? (
            <Link to="/dashboard/budgets">Set up a budget →</Link>
          ) : (
            <Link to="/dashboard/categories">Add an expense category →</Link>
          )}
        </div>
      )}

      {!loading && !error && isCurrent && categories.length > 0 && (
        <>
          <div
            className={'spending-outlook-status' + (warningCount ? ' has-warning' : '')}
            role="status"
          >
            <span className="spending-outlook-status-dot" aria-hidden="true" />
            <p>
              {warningCount > 0
                ? warningCount +
                  (warningCount === 1 ? ' category needs' : ' categories need') +
                  ' a closer look.'
                : predictedCount > 0
                  ? 'Your outlook will update as you record expenses.'
                  : 'Your budget targets are ready. More spending history will help build forecasts.'}
              {usesEstimates && <span> Using recent spending estimates.</span>}
            </p>
          </div>
          <ul className="spending-outlook-list">
            {rows.map((row) => (
              <ForecastCategory
                row={row}
                currency={currency}
                key={row.budgetId || row.categoryId}
              />
            ))}
          </ul>
          {compact && categories.length > rows.length && (
            <Link className="spending-outlook-more" to="/dashboard/budgets">
              View all {categories.length} budget outlooks →
            </Link>
          )}
          <div className="spending-outlook-footnote">
            <p>
              Based on recorded expenses, which may be incomplete. Targets spread the remaining
              category budget across the days left, so upcoming bills must fit within them. Targets
              do not measure available cash.
            </p>
            <details>
              <summary>How this outlook works</summary>
              <p>
                A learned forecast is used when it performs better than recent spending averages in
                checks against later recorded expenses. Otherwise, we use a recent spending estimate
                when there is enough history. Categories with little history show budget targets
                while their pattern builds. Estimated ranges reflect past prediction errors; actual
                spending can fall outside them.
              </p>
              <Link to="/dashboard/transactions">Keep your transactions up to date →</Link>
            </details>
          </div>
        </>
      )}
    </section>
  )
}
