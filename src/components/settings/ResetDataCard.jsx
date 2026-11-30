import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import Icon from '../ui/Icon.jsx'
import { requireSupabase } from '../../lib/supabaseClient.js'
import { resetFinancialData } from '../../../shared/resetFinancialData.js'

export default function ResetDataCard({ userId }) {
  const [expanded, setExpanded] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const inFlight = useRef(false)
  const mounted = useRef(true)
  const passwordInput = useRef(null)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    if (expanded) passwordInput.current?.focus()
  }, [expanded])

  function cancel() {
    if (inFlight.current) return
    setPassword('')
    setConfirmed(false)
    setError('')
    setExpanded(false)
  }

  async function submit(event) {
    event.preventDefault()
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      await resetFinancialData(requireSupabase(), { userId, password, confirmed })
      if (mounted.current) {
        setDone(true)
        setExpanded(false)
        setConfirmed(false)
      }
    } catch (resetError) {
      if (mounted.current) setError(resetError.message || 'Could not reset your data.')
    } finally {
      inFlight.current = false
      if (mounted.current) {
        setPassword('')
        setBusy(false)
      }
    }
  }

  return (
    <section
      className="settings-card settings-data-reset-card"
      aria-labelledby="settings-data-reset-title"
    >
      <div className="settings-card-heading">
        <span className="settings-icon" aria-hidden="true">
          <Icon name="trash" size={21} />
        </span>
        <div>
          <h2 id="settings-data-reset-title">Start fresh</h2>
          <p>Reset your financial records and begin again</p>
        </div>
      </div>
      <p id="data-reset-description" className="data-reset-description">
        Permanently delete all your income and expense transactions, budgets, savings goals and
        transfers, recurring reminders, and custom categories. Starter categories will be restored.
      </p>
      <p className="data-reset-description">
        Your account, name, currency, and sign-in details stay the same. This cannot be undone.
      </p>
      {done ? (
        <div role="status" className="inline-notice">
          Your financial data has been reset.{' '}
          <Link to="/dashboard" reloadDocument>
            Start again on your dashboard
          </Link>
          .
        </div>
      ) : (
        <>
          {!expanded && (
            <button
              type="button"
              className="button data-reset-button"
              onClick={() => setExpanded(true)}
              aria-expanded={false}
            >
              Reset my data
            </button>
          )}
          {expanded && (
            <form
              className="settings-form data-reset-form"
              onSubmit={submit}
              aria-describedby="data-reset-description"
              aria-busy={busy}
            >
              {error && (
                <p className="inline-error" role="alert">
                  {error}
                </p>
              )}
              <label className="data-field">
                <span>Current password</span>
                <input
                  ref={passwordInput}
                  type="password"
                  autoComplete="current-password"
                  required
                  maxLength={1024}
                  disabled={busy}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your sign-in password"
                />
              </label>
              <label className="data-reset-confirmation">
                <input
                  type="checkbox"
                  required
                  checked={confirmed}
                  disabled={busy}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />
                <span>I understand that my financial data will be permanently deleted.</span>
              </label>
              <div className="data-reset-actions">
                <button
                  className="button data-reset-button"
                  type="submit"
                  disabled={busy || !password || !confirmed}
                >
                  {busy ? 'Resetting your data…' : 'Permanently reset my data'}
                </button>
                <button
                  className="button button-secondary"
                  type="button"
                  disabled={busy}
                  onClick={cancel}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  )
}
