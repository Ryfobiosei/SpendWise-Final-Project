import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import Brand from '../../components/ui/Brand.jsx'
import Icon from '../../components/ui/Icon.jsx'
import AuthBrandPanel from '../../components/ui/AuthBrandPanel.jsx'
import { useAuth } from '../../context/useAuth.js'
import { readableAuthError } from '../../lib/authErrors.js'
import '../../styles/public.css'

export default function Register() {
  const { signUp, resendSignupConfirmation, isConfigured, configurationError, user } = useAuth()
  const navigate = useNavigate()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [confirmationPending, setConfirmationPending] = useState(false)

  useEffect(() => {
    if (user) navigate('/dashboard', { replace: true })
  }, [navigate, user])

  async function handleSubmit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    setConfirmationPending(false)

    try {
      if (!isConfigured)
        throw new Error(configurationError || 'The account service is temporarily unavailable.')
      if (password.length < 8) throw new Error('Choose a password with at least 8 characters.')
      if (password !== confirmation) throw new Error('The passwords do not match.')
      const normalizedName = fullName.trim()
      if (!normalizedName || normalizedName.length > 80)
        throw new Error('Enter a name between 1 and 80 characters.')
      const { session } = await signUp({ email: email.trim(), password, fullName: normalizedName })
      if (session) navigate('/dashboard', { replace: true })
      else {
        setConfirmationPending(true)
        setMessage(
          'Check your inbox for a confirmation link. After you confirm, SpendWise will open your dashboard.',
        )
      }
    } catch (submitError) {
      setError(
        readableAuthError(submitError, 'We could not create your account. Please try again.'),
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleResendConfirmation() {
    setBusy(true)
    setError('')
    setMessage('')

    try {
      if (!email.trim()) throw new Error('Enter your email address first.')
      await resendSignupConfirmation(email.trim())
      setConfirmationPending(true)
      setMessage(
        'If this account still needs confirmation, a new email is on its way. Check your spam folder too.',
      )
    } catch (resendError) {
      setError(
        readableAuthError(
          resendError,
          'We could not resend the confirmation email. Please try again.',
        ),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="premium-auth premium-auth-register">
      <AuthBrandPanel />
      <div className="auth-form-panel">
        <div className="auth-panel-top">
          <Brand compact />
          <Link to="/">
            Back to home <Icon name="arrow-up-right" size={15} />
          </Link>
        </div>
        <section className="auth-card" aria-labelledby="auth-title">
          <span className="auth-welcome-icon">
            <Icon name="user" size={25} />
          </span>
          <p className="eyebrow auth-eyebrow">A CLEARER MONEY ROUTINE</p>
          <h1 id="auth-title">Make room for more.</h1>
          <p className="auth-description">
            Create your account and bring your finances into focus.
          </p>

          {!isConfigured && (
            <div className="form-alert form-alert-error" role="alert">
              {configurationError}
            </div>
          )}
          {error && (
            <div className="form-alert form-alert-error" role="alert">
              {error}
            </div>
          )}
          {message && (
            <div className="form-alert form-alert-success" role="status">
              {message}
            </div>
          )}
          {confirmationPending && (
            <button
              className="auth-inline-link"
              type="button"
              onClick={handleResendConfirmation}
              disabled={busy}
            >
              {busy ? 'Sending…' : 'Resend confirmation email'}
            </button>
          )}

          <form className="auth-form" onSubmit={handleSubmit}>
            <label className="form-field">
              <span>Your name</span>
              <input
                type="text"
                name="name"
                autoComplete="name"
                required
                maxLength={80}
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                placeholder="Ama Mensah"
              />
            </label>
            <label className="form-field">
              <span>Email address</span>
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
              />
            </label>
            <label className="form-field">
              <span>Password</span>
              <input
                type="password"
                name="password"
                autoComplete="new-password"
                minLength={8}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 8 characters"
              />
            </label>
            <label className="form-field">
              <span>Confirm password</span>
              <input
                type="password"
                name="password-confirmation"
                autoComplete="new-password"
                minLength={8}
                required
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                placeholder="Enter it again"
              />
            </label>
            <button
              className="button button-primary auth-submit"
              type="submit"
              disabled={busy || !isConfigured}
            >
              {busy ? 'Creating account…' : 'Create account'}
              {!busy && <Icon name="arrow-right" size={17} />}
            </button>
          </form>

          <p className="auth-switch">
            Already have an account? <Link to="/login">Sign in</Link>
          </p>
        </section>
        <p className="auth-panel-footer">
          <Icon name="wallet" size={14} /> A little more clarity, every day.
        </p>
      </div>
    </main>
  )
}
