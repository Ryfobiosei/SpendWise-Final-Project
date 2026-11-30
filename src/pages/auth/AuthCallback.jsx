import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import Brand from '../../components/ui/Brand.jsx'
import { useAuth } from '../../context/useAuth.js'
import { requireSupabase } from '../../lib/supabaseClient.js'
import { confirmEmailLink } from '../../lib/emailConfirmation.js'

export default function AuthCallback() {
  const { user, loading, passwordRecovery } = useAuth()
  const navigate = useNavigate()
  const [checking, setChecking] = useState(true)
  const [confirmedSession, setConfirmedSession] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function confirm() {
      try {
        const session = await confirmEmailLink(requireSupabase(), window.location.href)
        if (active) {
          setConfirmedSession(session)
          // Remove one-time credentials from the address bar after consumption.
          window.history.replaceState(window.history.state, '', '/auth/callback')
        }
      } catch {
        if (active) setError('Request a new confirmation email from the sign-in page.')
      } finally {
        if (active) setChecking(false)
      }
    }
    void confirm()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!checking && !error && !loading && (user || confirmedSession))
      navigate(passwordRecovery ? '/reset-password' : '/dashboard', { replace: true })
  }, [checking, confirmedSession, error, loading, navigate, user, passwordRecovery])

  if (!error && (checking || loading || user || confirmedSession)) {
    return (
      <main className="auth-state" role="status">
        <span className="auth-spinner" aria-hidden="true" />
        <p>Confirming your email and opening your workspace…</p>
      </main>
    )
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <Brand compact />
        <p className="eyebrow auth-eyebrow">ACCOUNT CONFIRMATION</p>
        <h1 id="auth-title">We couldn’t confirm your email.</h1>
        <p className="auth-description">
          This link may have expired or already been used. If you’ve already confirmed your email,
          sign in to continue.
        </p>
        {error && <p role="alert">{error}</p>}
        <Link className="button button-primary auth-submit" to="/login">
          Go to sign in
        </Link>
        <p className="auth-switch">
          New to SpendWise? <Link to="/register">Create an account</Link>
        </p>
      </section>
    </main>
  )
}
