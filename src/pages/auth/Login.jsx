import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import Brand from '../../components/ui/Brand.jsx'
import Icon from '../../components/ui/Icon.jsx'
import AuthBrandPanel from '../../components/ui/AuthBrandPanel.jsx'
import { useAuth } from '../../context/useAuth.js'
import { readableAuthError } from '../../lib/authErrors.js'
import '../../styles/public.css'
import ResetPassword from './ResetPassword.jsx'

export default function Login() {
  const [searchParams] = useSearchParams()
  const { user } = useAuth()
  return searchParams.get('password-reset') === '1' ? (
    <ResetPassword key={user?.id || 'signed-out'} />
  ) : (
    <LoginForm />
  )
}

function LoginForm() {
  const {
    signIn,
    resendSignupConfirmation,
    resetPassword,
    user,
    isConfigured,
    configurationError,
  } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [mode, setMode] = useState('sign-in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [canResendConfirmation, setCanResendConfirmation] = useState(false)

  useEffect(() => {
    if (user) navigate('/dashboard', { replace: true })
  }, [navigate, user])

  const changeMode = (nextMode) => {
    setMode(nextMode)
    setError('')
    setMessage('')
    setCanResendConfirmation(false)
  }

  async function handleResendConfirmation() {
    setBusy(true)
    setError('')
    setMessage('')

    try {
      if (!email.trim()) throw new Error('Enter your email address first.')
      await resendSignupConfirmation(email.trim())
      setMessage(
        'If this account still needs confirmation, a new email is on its way. Check your spam folder too.',
      )
      setCanResendConfirmation(false)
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

  async function handleSubmit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')

    try {
      if (!isConfigured)
        throw new Error(configurationError || 'The account service is temporarily unavailable.')

      if (mode === 'forgot') {
        await resetPassword(email.trim())
        setMessage('If an account uses that email, a password reset link is on its way.')
      } else {
        await signIn({ email: email.trim(), password })
        const destination = location.state?.from
        navigate(
          destination
            ? `${destination.pathname}${destination.search || ''}${destination.hash || ''}`
            : '/dashboard',
          { replace: true },
        )
      }
    } catch (submitError) {
      setCanResendConfirmation(
        mode === 'sign-in' && /email not confirmed/i.test(submitError?.message || ''),
      )
      setError(readableAuthError(submitError))
    } finally {
      setBusy(false)
    }
  }

  const title = mode === 'forgot' ? 'Reset your password' : 'Welcome back.'
  const description =
    mode === 'forgot'
      ? 'Enter your account email and we’ll send a reset link if it matches an account.'
      : 'Sign in to pick up where you left off.'

  return (
    <main className="premium-auth">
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
            <Icon name={mode === 'sign-in' ? 'wallet' : 'shield'} size={25} />
          </span>
          <p className="eyebrow auth-eyebrow">
            {mode === 'sign-in' ? 'YOUR NEXT CHAPTER STARTS HERE' : 'LET’S GET YOU BACK IN'}
          </p>
          <h1 id="auth-title">{title}</h1>
          <p className="auth-description">{description}</p>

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
          {canResendConfirmation && mode === 'sign-in' && (
            <button
              type="button"
              className="auth-inline-link"
              onClick={handleResendConfirmation}
              disabled={busy}
            >
              {busy ? 'Sending…' : 'Resend confirmation email'}
            </button>
          )}

          <form className="auth-form" onSubmit={handleSubmit}>
            {
              <label className="form-field">
                <span>Email address</span>
                <input
                  type="email"
                  name="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value)
                    setCanResendConfirmation(false)
                  }}
                  placeholder="you@example.com"
                />
              </label>
            }
            {mode !== 'forgot' && (
              <label className="form-field">
                <span>Password</span>
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  minLength={8}
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="At least 8 characters"
                />
              </label>
            )}
            {mode === 'sign-in' && (
              <button
                type="button"
                className="auth-inline-link"
                onClick={() => changeMode('forgot')}
              >
                Forgot password?
              </button>
            )}
            <button
              className="button button-primary auth-submit"
              type="submit"
              disabled={busy || !isConfigured}
            >
              {busy ? 'Please wait…' : mode === 'forgot' ? 'Send reset link' : 'Sign in'}
              {!busy && <Icon name="arrow-right" size={17} />}
            </button>
          </form>

          <p className="auth-switch">
            {mode === 'sign-in' ? (
              <>
                New to SpendWise? <Link to="/register">Create an account</Link>
              </>
            ) : (
              <button
                type="button"
                className="auth-inline-link"
                onClick={() => changeMode('sign-in')}
              >
                Back to sign in
              </button>
            )}
          </p>
        </section>
        <p className="auth-panel-footer">
          <Icon name="wallet" size={14} /> A little more clarity, every day.
        </p>
      </div>
    </main>
  )
}
