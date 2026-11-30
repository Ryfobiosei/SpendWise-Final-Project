import { Link, Navigate } from 'react-router'
import Brand from '../../components/ui/Brand.jsx'
import Icon from '../../components/ui/Icon.jsx'
import { useAuth } from '../../context/useAuth.js'
import '../../styles/public.css'

const features = [
  {
    number: '01',
    icon: 'transactions',
    title: 'Everyday money, organized.',
    description:
      'Give every transaction a place. Keep your income and spending together, with the details that matter.',
  },
  {
    number: '02',
    icon: 'budgets',
    title: 'A plan that feels like you.',
    description:
      'Build budgets around your real life, and see how much room you have before your next purchase.',
  },
  {
    number: '03',
    icon: 'goals',
    title: 'Make your next thing happen.',
    description:
      'Turn the things you’re saving for into visible goals. Follow your progress, one contribution at a time.',
  },
]

function ProductPreview() {
  return (
    <div className="product-preview-wrap">
      <div
        className="product-preview"
        role="img"
        aria-label="Illustrative SpendWise dashboard with a balance, cash flow chart, and recent activity. The figures are sample data."
      >
        <div className="preview-rail" aria-hidden="true">
          <span className="preview-logo">
            <Icon name="wallet" size={20} />
          </span>
          {['overview', 'transactions', 'budgets', 'goals', 'analytics'].map((name, index) => (
            <span className={index === 0 ? 'selected' : ''} key={name}>
              <Icon name={name} size={17} />
            </span>
          ))}
          <span className="preview-rail-settings">
            <Icon name="settings" size={17} />
          </span>
        </div>
        <div className="preview-workspace">
          <div className="preview-topbar">
            <span>Personal workspace</span>
            <span className="preview-avatar">AM</span>
          </div>
          <div className="preview-content">
            <div className="preview-greeting">
              <div>
                <span>YOUR MONEY, IN VIEW</span>
                <h3>A little more clarity.</h3>
              </div>
              <span className="preview-period">This month</span>
            </div>
            <div className="preview-summary">
              <div className="preview-balance">
                <span>
                  Available balance <Icon name="wallet" size={15} />
                </span>
                <strong>
                  GHS 12,480<span>.00</span>
                </strong>
                <small>A clear view of what’s yours.</small>
              </div>
              <div className="preview-income">
                <span>
                  Monthly income <Icon name="arrow-down-left" size={15} />
                </span>
                <strong>GHS 8,500</strong>
                <small>Income recorded this month</small>
              </div>
            </div>
            <div className="preview-cashflow">
              <div>
                <strong>Your cash flow</strong>
                <span>
                  <i /> Income <i /> Expenses
                </span>
              </div>
              <div className="preview-bars">
                {[
                  [42, 27],
                  [57, 37],
                  [48, 30],
                  [73, 44],
                  [65, 35],
                  [88, 51],
                ].map(([income, expense], index) => (
                  <div key={index}>
                    <div>
                      <i style={{ height: `${income}%` }} />
                      <i style={{ height: `${expense}%` }} />
                    </div>
                    <span>{['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'][index]}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="preview-activity">
              <strong>Recent activity</strong>
              <div>
                <span className="preview-activity-icon">
                  <Icon name="transactions" size={15} />
                </span>
                <span>
                  <b>Weekly groceries</b>
                  <small>Food & groceries</small>
                </span>
                <b>− GHS 280.00</b>
              </div>
              <div>
                <span className="preview-activity-icon income">
                  <Icon name="arrow-down-left" size={15} />
                </span>
                <span>
                  <b>Monthly salary</b>
                  <small>Income</small>
                </span>
                <b className="preview-positive">+ GHS 8,500.00</b>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="preview-goal-note">
        <span>
          <Icon name="goals" size={21} />
        </span>
        <div>
          <strong>Little steps. Real progress.</strong>
          <p>Your next goal is getting closer.</p>
        </div>
        <Icon name="check" size={18} />
      </div>
      <p className="preview-caption">A glimpse of SpendWise · Illustrative figures</p>
    </div>
  )
}

export default function Landing() {
  const { user, loading } = useAuth()
  if (loading)
    return (
      <main className="auth-state">
        <div className="auth-spinner" aria-hidden="true" />
        <p>Checking your session…</p>
      </main>
    )
  if (user) return <Navigate to="/dashboard" replace />

  return (
    <div className="premium-landing">
      <header className="public-header public-container">
        <Brand />
        <nav className="public-nav" aria-label="Main navigation">
          <a href="#features">The essentials</a>
          <a href="#about">Our approach</a>
        </nav>
        <div className="public-header-actions">
          <Link className="public-signin" to="/login">
            Sign in
          </Link>
          <Link className="button button-primary button-small" to="/register">
            Get started <Icon name="arrow-up-right" size={15} />
          </Link>
        </div>
      </header>
      <main>
        <section className="public-hero public-container">
          <div className="public-hero-copy">
            <p className="public-eyebrow">
              <span /> A LITTLE CLARITY GOES A LONG WAY
            </p>
            <h1>
              Your money.
              <br />A clearer
              <br />
              <em>perspective.</em>
            </h1>
            <p className="public-hero-description">
              Less second-guessing. More living. Bring your spending, budgets, and goals into one
              thoughtfully simple space.
            </p>
            <div className="public-hero-actions">
              <Link className="button button-primary" to="/register">
                Find your financial clarity <Icon name="arrow-up-right" size={17} />
              </Link>
              <a className="public-secondary-link" href="#features">
                Take a closer look <Icon name="arrow-right" size={15} />
              </a>
            </div>
            <p className="public-hero-footnote">
              <span>
                <Icon name="check" size={13} />
              </span>{' '}
              Built for everyday life. Made for your money.
            </p>
          </div>
          <ProductPreview />
        </section>
        <section className="public-principles public-container" aria-label="SpendWise essentials">
          <span>
            One space.
            <br />
            <strong>A little more in control.</strong>
          </span>
          <p>
            <Icon name="wallet" size={20} /> All your everyday finances
          </p>
          <p>
            <Icon name="chart" size={20} /> Insights you can understand
          </p>
          <p>
            <Icon name="goals" size={20} /> Goals worth moving toward
          </p>
        </section>
        <section className="public-features public-container" id="features">
          <div className="public-section-heading">
            <div>
              <p className="public-eyebrow">THE EVERYDAY ESSENTIALS</p>
              <h2>
                A home for every part
                <br />
                of your money.
              </h2>
            </div>
            <p>
              No complicated routines. Just useful tools that help your good intentions become
              everyday habits.
            </p>
          </div>
          <div className="public-feature-grid">
            {features.map((feature) => (
              <article className="public-feature" key={feature.number}>
                <div>
                  <span className="public-feature-icon">
                    <Icon name={feature.icon} size={24} />
                  </span>
                  <span className="public-feature-number">{feature.number}</span>
                </div>
                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="public-about public-container" id="about">
          <div className="public-about-art" aria-hidden="true">
            <div className="about-goal">
              <span className="about-goal-icon">
                <Icon name="goals" size={25} />
              </span>
              <p>Something to look forward to.</p>
              <h3>Your next adventure</h3>
              <div className="about-goal-amount">
                <strong>GHS 3,600</strong>
                <span>of GHS 5,000</span>
              </div>
              <div className="about-goal-track">
                <span />
              </div>
              <small>72% of the way there</small>
            </div>
            <span className="about-art-caption">Small steps add up.</span>
          </div>
          <div className="public-about-copy">
            <p className="public-eyebrow">YOUR LIFE, WITH A LITTLE MORE ROOM</p>
            <h2>
              A good money routine
              <br />
              should feel <em>lighter.</em>
            </h2>
            <p>
              You don’t need to have it all figured out. Start with where you are, notice your
              patterns, and make a plan that leaves room for what matters to you.
            </p>
            <Link className="public-secondary-link" to="/register">
              Start your next chapter <Icon name="arrow-right" size={17} />
            </Link>
          </div>
        </section>
        <section className="public-cta public-container">
          <div>
            <p className="public-eyebrow">MAKE ROOM FOR WHAT MATTERS</p>
            <h2>A clearer view starts here.</h2>
            <p>Your money. Your pace. Your next step.</p>
          </div>
          <Link className="button" to="/register">
            Create your account <Icon name="arrow-up-right" size={17} />
          </Link>
        </section>
      </main>
      <footer className="public-footer public-container">
        <Brand compact />
        <p>Spend intentionally. Live generously.</p>
        <span>© {new Date().getFullYear()} SpendWise</span>
      </footer>
    </div>
  )
}
