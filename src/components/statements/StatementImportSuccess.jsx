import { useEffect, useRef } from 'react'

export default function StatementImportSuccess({ result, onDismiss }) {
  const panel = useRef(null)
  useEffect(() => {
    panel.current?.focus({ preventScroll: true })
    panel.current?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
      block: 'center',
    })
  }, [])
  return (
    <section
      ref={panel}
      tabIndex={-1}
      className="statement-save-success"
      aria-label="Statement save confirmation"
    >
      <div className="statement-save-check" aria-hidden="true">
        <svg viewBox="0 0 64 64" fill="none">
          <circle cx="32" cy="32" r="29" />
          <path d="m19 33 9 9 18-20" />
        </svg>
      </div>
      <div role="status" aria-live="polite" aria-atomic="true">
        <p className="eyebrow">{result.saved ? 'ALL SAVED' : 'UP TO DATE'}</p>
        <h2>{result.saved ? 'Statement saved!' : 'Your statement is already up to date'}</h2>
        <p>
          {result.saved} new {result.saved === 1 ? 'entry' : 'entries'} added
          {result.skipped
            ? ` · ${result.skipped} already imported ${result.skipped === 1 ? 'entry' : 'entries'} skipped`
            : ''}
          .
        </p>
        <p>
          Your confirmed activity is recorded. You can upload another statement whenever you’re
          ready.
        </p>
      </div>
      <button
        type="button"
        className="button button-outline"
        onClick={onDismiss}
        aria-label="Dismiss statement save confirmation"
      >
        Done
      </button>
    </section>
  )
}
