import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { requireSupabase } from '../../lib/supabaseClient.js'
import {
  DEFAULT_CAPTURE_PREFERENCES,
  getCapturePreferences,
  saveCapturePreferences,
} from '../../../shared/expenseCaptureStorage.js'
import { localDate } from '../../../shared/expenseCapture.js'
import { postponeReminder, reminderDue } from '../../services/expenseCaptureBrowser.js'
import './ExpenseCapture.css'

export function ExpenseReminderBanner({ userId }) {
  const [due, setDue] = useState(false)
  useEffect(() => {
    let active = true
    let prefs = DEFAULT_CAPTURE_PREFERENCES
    let notified = false
    const check = () => {
      if (!active) return
      const show = reminderDue(prefs, userId)
      setDue(show)
      if (
        show &&
        !notified &&
        document.visibilityState === 'hidden' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        notified = true
        const notification = new Notification('SpendWise daily check-in', {
          body: 'Anything to add today?',
          tag: `spendwise-check-in-${localDate()}`,
        })
        notification.onclick = () => {
          window.focus()
          window.location.assign('/dashboard/transactions?capture=quick')
          notification.close()
        }
      }
    }
    const load = () =>
      getCapturePreferences(requireSupabase(), userId)
        .then((value) => {
          if (active) {
            prefs = value
            check()
          }
        })
        .catch(() => {})
    load()
    const interval = window.setInterval(check, 30_000)
    window.addEventListener('spendwise-capture-preferences', load)
    window.addEventListener('visibilitychange', check)
    return () => {
      active = false
      window.clearInterval(interval)
      window.removeEventListener('spendwise-capture-preferences', load)
      window.removeEventListener('visibilitychange', check)
    }
  }, [userId])
  if (!due) return null
  return (
    <aside className="capture-reminder" aria-label="Daily expense reminder">
      <div>
        <strong>Anything to add today?</strong>
        <p>Take a moment to catch up on your expenses.</p>
      </div>
      <div className="capture-actions">
        <Link to="/dashboard/transactions?capture=quick">Add expenses</Link>
        <button
          type="button"
          onClick={() => {
            postponeReminder(userId, 30)
            setDue(false)
          }}
        >
          Snooze 30 min
        </button>
        <button
          type="button"
          onClick={() => {
            postponeReminder(userId)
            setDue(false)
          }}
        >
          Done for today
        </button>
      </div>
    </aside>
  )
}

export function ExpenseReminderSettings({ userId }) {
  const [preferences, setPreferences] = useState(DEFAULT_CAPTURE_PREFERENCES)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let active = true
    getCapturePreferences(requireSupabase(), userId)
      .then((value) => {
        if (active) setPreferences(value)
      })
      .catch((failure) => {
        if (active) setError(failure.message)
      })
    return () => {
      active = false
    }
  }, [userId])
  async function save(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      // Reload shortcuts to avoid overwriting a shortcut added on another screen.
      const latest = await getCapturePreferences(requireSupabase(), userId)
      await saveCapturePreferences(requireSupabase(), userId, {
        ...latest,
        reminderEnabled: preferences.reminderEnabled,
        reminderTime: preferences.reminderTime,
      })
      window.dispatchEvent(new Event('spendwise-capture-preferences'))
      setNotice('Reminder preferences saved.')
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="capture-reminder-settings">
      <h3>Daily catch-up reminder</h3>
      <p className="capture-hint">
        Web reminders appear while SpendWise is open. The mobile app can remind you when it is
        closed.
      </p>
      <form onSubmit={save}>
        <div className="capture-toolbar">
          <label className="capture-checkbox">
            <input
              type="checkbox"
              checked={preferences.reminderEnabled}
              onChange={(event) =>
                setPreferences((current) => ({ ...current, reminderEnabled: event.target.checked }))
              }
            />
            Remind me to review my day
          </label>
          <label className="data-field">
            <span>Your local time</span>
            <input
              type="time"
              required
              value={preferences.reminderTime}
              onChange={(event) =>
                setPreferences((current) => ({ ...current, reminderTime: event.target.value }))
              }
            />
          </label>
          <button type="submit" className="button button-outline" disabled={busy}>
            {busy ? 'Saving…' : 'Save reminder'}
          </button>
          {'Notification' in window && Notification.permission === 'default' && (
            <button
              className="button button-outline"
              type="button"
              onClick={() =>
                Notification.requestPermission().then((permission) =>
                  setNotice(
                    permission === 'granted'
                      ? 'Browser notifications enabled while SpendWise is open.'
                      : 'Your in-app check-in remains available.',
                  ),
                )
              }
            >
              Enable browser notifications
            </button>
          )}
        </div>
      </form>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="inline-notice" role="status">
          {notice}
        </p>
      )}
    </section>
  )
}
