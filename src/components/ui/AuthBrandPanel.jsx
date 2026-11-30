import Brand from './Brand.jsx'
import Icon from './Icon.jsx'

export default function AuthBrandPanel({ recovery = false }) {
  return (
    <aside className="auth-brand-panel" aria-label="Welcome to SpendWise">
      <Brand />
      {recovery ? (
        <div className="auth-brand-copy recovery-brand-copy">
          <div className="recovery-hero-art">
            <Icon name="shield" size={61} />
          </div>
          <p className="public-eyebrow">YOUR PLANS ARE STILL YOURS.</p>
          <h2>
            A new password.
            <br />
            The same progress.
          </h2>
          <p>
            A simple reset to get you back to your everyday money and everything you’re working
            toward.
          </p>
        </div>
      ) : (
        <div className="auth-brand-copy">
          <p className="public-eyebrow">A CLEARER VIEW. A LITTLE MORE ROOM.</p>
          <h2>
            Good plans.
            <br />A fuller life.
          </h2>
          <p>A thoughtful space for your everyday money and the things you’re moving toward.</p>
          <div className="auth-progress-card">
            <span className="auth-progress-icon">
              <Icon name="goals" size={25} />
            </span>
            <div>
              <small>ONE STEP AT A TIME</small>
              <strong>A little progress, every day.</strong>
            </div>
            <div className="auth-progress-track">
              <span />
            </div>
            <p>Make a plan. Build a habit. Keep going.</p>
          </div>
        </div>
      )}
      <p className="auth-brand-footer">Spend intentionally. Live generously.</p>
    </aside>
  )
}
