import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import Brand from '../../components/ui/Brand.jsx'
import Icon from '../../components/ui/Icon.jsx'
import AuthBrandPanel from '../../components/ui/AuthBrandPanel.jsx'
import { useAuth } from '../../context/useAuth.js'
import { readableAuthError } from '../../lib/authErrors.js'
import { passwordChecks } from '../../../shared/passwordRecovery.js'
import '../../styles/public.css'
import './ResetPassword.css'

function PasswordInput({ label, value, onChange, disabled, name }) {
  const [visible, setVisible] = useState(false)
  return (
    <label className="form-field">
      <span>{label}</span>
      <span className="recovery-password-input">
        <input
          name={name}
          type={visible ? 'text' : 'password'}
          autoComplete="new-password"
          minLength={8}
          required
          disabled={disabled}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={
            name === 'password' ? 'At least 8 characters' : 'Enter your new password again'
          }
        />
        <button
          type="button"
          disabled={disabled}
          aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
          aria-pressed={visible}
          onClick={() => setVisible(!visible)}
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      </span>
    </label>
  )
}

export default function ResetPassword() {
  const { user, loading, passwordRecovery, isConfigured, updatePassword, resetPassword, signOut } =
    useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [complete, setComplete] = useState(false)
  const [sent, setSent] = useState(false)
  const [invalid, setInvalid] = useState(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1))
    const query = new URLSearchParams(window.location.search)
    return (
      hash.has('error') || query.has('error') || hash.has('error_code') || query.has('error_code')
    )
  })
  const ready = user && passwordRecovery && !invalid
  const checks = passwordChecks(password, confirmation)
  const stage = complete
    ? 'success'
    : loading
      ? 'loading'
      : sent
        ? 'sent'
        : ready
          ? 'password'
          : 'link'

  async function save(event) {
    event.preventDefault()
    if (busy || !ready || !checks.length || !checks.matches) return
    setBusy(true)
    setError('')
    try {
      await updatePassword(password)
      setPassword('')
      setConfirmation('')
      setComplete(true)
      window.history.replaceState(window.history.state, '', '/reset-password')
    } catch (failure) {
      setError(readableAuthError(failure, 'We couldn’t update your password. Please try again.'))
      if (
        failure.status === 401 ||
        /session.*(missing|expired)|refresh token/i.test(failure.message || '')
      ) {
        setInvalid(true)
        setPassword('')
        setConfirmation('')
      }
    } finally {
      setBusy(false)
    }
  }

  async function requestLink(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await resetPassword(email.trim())
      setSent(true)
    } catch (failure) {
      setError(readableAuthError(failure, 'We couldn’t send a reset link. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  async function leave() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (passwordRecovery) await signOut()
      navigate(user && !passwordRecovery ? '/dashboard' : '/login', { replace: true })
    } catch (failure) {
      setError(readableAuthError(failure, 'Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  const copy = {
    loading: ['Checking your link', 'We’re opening your secure password reset session.'],
    password: [
      'A fresh start.',
      'Choose a new password for your SpendWise account. Your plans and progress stay with you.',
    ],
    success: ['You’re all set.', 'Your password has been updated. You can get back to your plans.'],
    sent: [
      'Check your inbox.',
      'If an account uses that address, a new reset link is on its way. Open the most recent email to continue.',
    ],
    link: [
      invalid ? 'Let’s get a fresh link.' : 'Reset your password.',
      invalid
        ? 'This link has expired or is no longer available. Request a new one to continue.'
        : 'Open the reset link in your email, or enter your email below to request a new one.',
    ],
  }[stage]

  return (
    <main className="premium-auth recovery-page">
      <AuthBrandPanel recovery />
      <div className="auth-form-panel">
        <div className="auth-panel-top">
          <Brand compact />
          <Link to="/">
            Back to home <Icon name="arrow-up-right" size={15} />
          </Link>
        </div>
        <section className="auth-card" aria-labelledby="recovery-title" aria-busy={busy || loading}>
          <div className={`recovery-symbol ${complete ? 'is-complete' : ''}`}>
            <Icon name={complete ? 'check' : sent ? 'mail' : 'shield'} size={30} />
          </div>
          <p className="eyebrow auth-eyebrow">A LITTLE RESET. A FRESH START.</p>
          <h1 id="recovery-title" tabIndex={-1}>
            {copy[0]}
          </h1>
          <p className="auth-description">{copy[1]}</p>
          {stage === 'password' && (
            <ol className="recovery-steps" aria-label="Password reset progress">
              <li className="is-done">
                <Icon name="check" size={14} />
                Link verified
              </li>
              <li className="is-current" aria-current="step">
                <span>2</span>New password
              </li>
            </ol>
          )}
          {error && (
            <div className="form-alert form-alert-error" role="alert">
              {error}
            </div>
          )}
          {!isConfigured && (
            <div className="form-alert form-alert-error" role="alert">
              Password recovery is currently unavailable. Please try again later.
            </div>
          )}
          {stage === 'loading' && (
            <div className="recovery-loading" role="status">
              <span className="auth-spinner" aria-hidden="true" />
              Verifying reset link…
            </div>
          )}
          {stage === 'password' && (
            <form className="auth-form" onSubmit={save}>
              <PasswordInput
                label="New password"
                name="password"
                value={password}
                onChange={setPassword}
                disabled={busy}
              />
              <PasswordInput
                label="Confirm new password"
                name="confirmation"
                value={confirmation}
                onChange={setConfirmation}
                disabled={busy}
              />
              <ul className="recovery-requirements" aria-live="polite">
                <li className={checks.length ? 'is-met' : ''}>
                  <Icon name={checks.length ? 'check' : 'shield'} size={14} />
                  At least 8 characters
                </li>
                <li className={checks.matches ? 'is-met' : ''}>
                  <Icon name={checks.matches ? 'check' : 'shield'} size={14} />
                  Both passwords match
                </li>
              </ul>
              <button
                className="button button-primary auth-submit"
                disabled={busy || !checks.length || !checks.matches}
              >
                {busy ? 'Updating password…' : 'Save new password'}
                <Icon name="arrow-right" size={17} />
              </button>
            </form>
          )}
          {stage === 'link' && (
            <form className="auth-form" onSubmit={requestLink}>
              <label className="form-field">
                <span>Email address</span>
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  disabled={busy}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                />
              </label>
              <button
                className="button button-primary auth-submit"
                disabled={busy || !isConfigured}
              >
                {busy ? 'Sending link…' : 'Send a new reset link'}
                <Icon name="arrow-right" size={17} />
              </button>
            </form>
          )}
          {stage === 'sent' && (
            <div className="recovery-inbox-note" role="status">
              <Icon name="mail" size={20} />
              <p>
                Check your spam folder too. For your privacy, this message doesn’t confirm whether
                an account exists.
              </p>
            </div>
          )}
          {stage === 'success' && (
            <Link
              className="button button-primary auth-submit recovery-continue"
              to={user ? '/dashboard' : '/login'}
            >
              Continue to SpendWise
              <Icon name="arrow-right" size={17} />
            </Link>
          )}
          {stage !== 'loading' && stage !== 'success' && (
            <p className="auth-switch">
              <button className="auth-inline-link" type="button" disabled={busy} onClick={leave}>
                {user && !passwordRecovery ? 'Back to SpendWise' : 'Back to sign in'}
              </button>
            </p>
          )}
        </section>
        <p className="auth-panel-footer">
          <Icon name="shield" size={14} /> Your next step starts here.
        </p>
      </div>
    </main>
  )
}
