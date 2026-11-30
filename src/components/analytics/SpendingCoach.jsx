import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import Icon from '../ui/Icon.jsx'
import { formatCurrency, formatTransactionDate } from '../../lib/formatCurrency.js'
import { loadSpendingPatterns, saveInsightFeedback } from '../../services/spendingPatternService.js'
import './SpendingCoach.css'

export default function SpendingCoach({ userId, currency = 'GHS', refreshVersion = 0 }) {
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState('')
  const [expanded, setExpanded] = useState('')
  const [retryVersion, setRetryVersion] = useState(0)
  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    loadSpendingPatterns(userId)
      .then((value) => {
        if (active) setResult(value)
      })
      .catch((failure) => {
        if (active) setError(failure.message || 'Could not load spending patterns.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [userId, refreshVersion, retryVersion])
  const transactions = useMemo(
    () => new Map((result?.transactions || []).map((item) => [item.id, item])),
    [result?.transactions],
  )
  async function rate(insight, kind, verdict) {
    const key = kind === 'pattern' ? insight.id : insight.kind
    setSaving(`${kind}:${key}`)
    try {
      await saveInsightFeedback(userId, { insightKey: key, kind, verdict })
      setRetryVersion((value) => value + 1)
    } catch (failure) {
      setError(failure.message || 'Could not save your feedback.')
    } finally {
      setSaving('')
    }
  }
  return (
    <section className="spending-coach" aria-labelledby="spending-coach-title" aria-busy={loading}>
      <div className="spending-coach-heading">
        <div>
          <p className="eyebrow">PERSONALISED REVIEW</p>
          <h2 id="spending-coach-title">Spending patterns & coaching</h2>
          <p>
            Flags are based on your recorded entries. They are prompts to review, never fraud claims
            or proof that spending was unwanted.
          </p>
        </div>
        <Link to="/dashboard/transactions?capture=bulk">
          Catch up on entries <Icon name="arrow-right" size={15} />
        </Link>
      </div>
      {loading && (
        <p className="spending-coach-empty" role="status">
          <span className="auth-spinner" aria-hidden="true" />
          Checking recorded patterns…
        </p>
      )}
      {!loading && error && (
        <div className="spending-coach-empty" role="alert">
          <p>{error}</p>
          <button
            className="row-action"
            type="button"
            onClick={() => setRetryVersion((value) => value + 1)}
          >
            Try again
          </button>
        </div>
      )}
      {!loading && !error && result && (
        <>
          <div className="spending-coach-status">
            <span>
              {result.source === 'local-checks'
                ? 'Checks use recorded patterns'
                : 'Model-assisted patterns'}
            </span>
            <p>
              {result.historyCount
                ? `${result.historyCount} expenses from the last 180 days were reviewed as of ${result.asOf}.`
                : 'Add a few expenses to start building a review.'}
            </p>
          </div>
          <div className="spending-coach-grid">
            <div>
              <h3>Review flags</h3>
              {result.patterns.length ? (
                <ul className="pattern-list">
                  {result.patterns.map((pattern) => (
                    <li key={pattern.id}>
                      <div className="pattern-heading">
                        <span className={`pattern-severity ${pattern.severity}`} aria-hidden="true">
                          {pattern.severity === 'review' ? '!' : <Icon name="chart" size={15} />}
                        </span>
                        <div>
                          <strong>{pattern.title}</strong>
                          <p>{pattern.description}</p>
                        </div>
                      </div>
                      {typeof pattern.amount === 'number' && (
                        <span className="pattern-amount">
                          {formatCurrency(pattern.amount, currency)}
                        </span>
                      )}
                      <div className="pattern-actions">
                        <button
                          type="button"
                          className="row-action"
                          aria-expanded={expanded === pattern.id}
                          onClick={() =>
                            setExpanded((value) => (value === pattern.id ? '' : pattern.id))
                          }
                        >
                          {expanded === pattern.id
                            ? 'Hide entries'
                            : `Show ${pattern.transactionIds.length} entries`}
                        </button>
                        <button
                          type="button"
                          className="row-action"
                          disabled={saving === `pattern:${pattern.id}`}
                          onClick={() => rate(pattern, 'pattern', 'expected')}
                        >
                          {saving === `pattern:${pattern.id}` ? 'Saving…' : 'Expected activity'}
                        </button>
                      </div>
                      {expanded === pattern.id && (
                        <ul className="pattern-evidence">
                          {pattern.transactionIds.map((id) => {
                            const row = transactions.get(id)
                            return row ? (
                              <li key={id}>
                                <span>{formatTransactionDate(row.transaction_date)}</span>
                                <strong>
                                  {row.description || row.category?.name || 'Expense'}
                                </strong>
                                <span>{formatCurrency(row.amount, currency)}</span>
                              </li>
                            ) : null
                          })}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="spending-coach-empty">
                  No review flags yet. This can mean recent entries fit their earlier pattern, or
                  that more history is needed.
                </p>
              )}
            </div>
            <div>
              <h3>One small next step</h3>
              {result.coaching.length ? (
                <ul className="coach-list">
                  {result.coaching.map((coach) => (
                    <li key={coach.id}>
                      <strong>{coach.title}</strong>
                      <p>{coach.description}</p>
                      <small>{coach.reason}</small>
                      <div className="pattern-actions">
                        <button
                          type="button"
                          className="row-action"
                          disabled={saving === `coaching:${coach.kind}`}
                          onClick={() => rate(coach, 'coaching', 'helpful')}
                        >
                          {saving === `coaching:${coach.kind}` ? 'Saving…' : 'Helpful'}
                        </button>
                        <button
                          type="button"
                          className="row-action"
                          disabled={saving === `coaching:${coach.kind}`}
                          onClick={() => rate(coach, 'coaching', 'not_useful')}
                        >
                          Not useful
                        </button>
                      </div>
                      {coach.method === 'feedback-ranked' && (
                        <span className="coach-method">
                          Ordered using your prior usefulness ratings
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="spending-coach-empty">
                  Add more recorded activity to receive a personalised suggestion.
                </p>
              )}
            </div>
          </div>
          <p className="spending-coach-footnote">
            When you mark a flag as expected, it disappears from this review. Helpful and not-useful
            ratings only change the order of future coaching suggestions of the same type.
          </p>
        </>
      )}
    </section>
  )
}
