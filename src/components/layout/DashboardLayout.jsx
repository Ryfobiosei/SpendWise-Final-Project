import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import Brand from '../ui/Brand.jsx'
import Icon from '../ui/Icon.jsx'
import { useAuth } from '../../context/useAuth.js'
import { useTheme } from '../../context/ThemeContext.jsx'
import { ExpenseReminderBanner } from '../transactions/ExpenseReminders.jsx'

const navigation = [
  {
    label: 'Your money',
    items: [
      { to: '/dashboard', label: 'Overview', icon: 'overview', end: true },
      { to: '/dashboard/transactions', label: 'Transactions', icon: 'transactions' },
      { to: '/dashboard/statements', label: 'Statement Imports', icon: 'reports' },
      { to: '/dashboard/analytics', label: 'Analytics', icon: 'analytics' },
    ],
  },
  {
    label: 'Plan ahead',
    items: [
      { to: '/dashboard/money', label: 'Wallets & planning', icon: 'wallet' },
      { to: '/dashboard/budgets', label: 'Budgets', icon: 'budgets' },
      { to: '/dashboard/goals', label: 'Savings goals', icon: 'goals' },
      { to: '/dashboard/recurring', label: 'Recurring reminders', icon: 'recurring' },
    ],
  },
  {
    label: 'Your workspace',
    items: [
      { to: '/dashboard/categories', label: 'Categories', icon: 'categories' },
      { to: '/dashboard/settings', label: 'Settings', icon: 'settings' },
    ],
  },
]

export default function DashboardLayout() {
  const { signOut, user } = useAuth()
  const { theme, setTheme } = useTheme()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [signOutError, setSignOutError] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const sidebarRef = useRef(null)
  const menuButtonRef = useRef(null)
  const currentPage =
    navigation.flatMap((group) => group.items).find((item) => item.to === pathname)?.label ||
    'Workspace'
  const accountName = user?.user_metadata?.full_name?.trim() || 'Personal account'
  const initials =
    accountName === 'Personal account'
      ? user?.email?.slice(0, 1) || 'S'
      : accountName
          .split(/\s+/)
          .slice(0, 2)
          .map((part) => part[0])
          .join('')

  useEffect(() => {
    if (!menuOpen) return undefined
    const previouslyFocused = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusable = () =>
      Array.from(sidebarRef.current?.querySelectorAll('a, button') || []).filter(
        (element) => element.getClientRects().length > 0,
      )
    const frame = window.requestAnimationFrame(() => focusable()[0]?.focus())
    function onKeyDown(event) {
      if (event.key === 'Escape') setMenuOpen(false)
      if (event.key === 'Tab') {
        const elements = focusable()
        const first = elements[0]
        const last = elements[elements.length - 1]
        if (!sidebarRef.current?.contains(document.activeElement)) {
          event.preventDefault()
          first?.focus()
          return
        }
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last?.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first?.focus()
        }
      }
    }
    const desktop = window.matchMedia('(min-width: 1001px)')
    const closeOnDesktop = () => {
      if (desktop.matches) setMenuOpen(false)
    }
    desktop.addEventListener('change', closeOnDesktop)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.cancelAnimationFrame(frame)
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', onKeyDown)
      desktop.removeEventListener('change', closeOnDesktop)
      previouslyFocused?.focus()
    }
  }, [menuOpen])

  async function handleSignOut() {
    if (signingOut) return
    setSigningOut(true)
    setSignOutError('')
    try {
      await signOut()
      navigate('/login', { replace: true })
    } catch (error) {
      setSignOutError(error?.message || 'Could not sign out. Please try again.')
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <div className={`workspace-shell premium-workspace${menuOpen ? ' navigation-open' : ''}`}>
      <a className="workspace-skip-link" href="#workspace-content">
        Skip to content
      </a>
      {menuOpen && (
        <button
          className="sidebar-backdrop"
          type="button"
          onClick={() => setMenuOpen(false)}
          aria-label="Close navigation"
          tabIndex={-1}
        />
      )}
      <aside
        className="sidebar"
        id="workspace-navigation"
        ref={sidebarRef}
        aria-label="Workspace sidebar"
        onTransitionEnd={(event) => {
          if (
            menuOpen &&
            event.target === event.currentTarget &&
            !event.currentTarget.contains(document.activeElement)
          )
            event.currentTarget.querySelector('.sidebar-close')?.focus()
        }}
      >
        <div className="sidebar-brand-row">
          <Brand to="/dashboard" onClick={() => setMenuOpen(false)} />
          <button
            className="icon-button sidebar-close"
            type="button"
            onClick={() => setMenuOpen(false)}
            aria-label="Close navigation"
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="workspace-switcher">
          <span className="workspace-switcher-symbol">
            <Icon name="wallet" size={18} />
          </span>
          <div>
            <strong>My finances</strong>
          </div>
          <span className="workspace-switcher-dot" />
        </div>
        <nav className="sidebar-nav" aria-label="Dashboard navigation">
          {navigation.map((group) => (
            <div className="sidebar-group" key={group.label}>
              <p className="sidebar-label">{group.label}</p>
              {group.items.map(({ to, label, icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) => `sidebar-link${isActive ? ' active' : ''}`}
                >
                  <Icon name={icon} size={19} />
                  <span>{label}</span>
                  <span className="sidebar-active-dot" />
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <Link className="sidebar-note" to="/dashboard/goals" onClick={() => setMenuOpen(false)}>
          <span className="note-mark">
            <Icon name="goals" size={23} />
          </span>
          <div>
            <strong>Savings goals</strong>
            <span>
              View goals <Icon name="arrow-right" size={14} />
            </span>
          </div>
        </Link>
        <div className="sidebar-account">
          <Link
            to="/dashboard/settings"
            className="sidebar-profile"
            onClick={() => setMenuOpen(false)}
          >
            <span className="account-avatar">{initials.toUpperCase()}</span>
            <span className="sidebar-account-copy">
              <strong>{accountName}</strong>
              <span className="sidebar-user" title={user?.email}>
                {user?.email || 'Your account'}
              </span>
            </span>
          </Link>
          <button
            className="sidebar-signout"
            type="button"
            onClick={handleSignOut}
            aria-label={signingOut ? 'Signing out…' : 'Sign out'}
            aria-busy={signingOut}
            disabled={signingOut}
            title={signingOut ? 'Signing out…' : 'Sign out'}
          >
            {signingOut ? (
              <span className="auth-spinner" aria-hidden="true" />
            ) : (
              <Icon name="logout" size={18} />
            )}
          </button>
        </div>
      </aside>
      <main className="workspace-main" inert={menuOpen ? true : undefined}>
        <header className="workspace-topbar">
          <div className="workspace-breadcrumb">
            <button
              className="icon-button workspace-menu"
              ref={menuButtonRef}
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-expanded={menuOpen}
              aria-controls="workspace-navigation"
              aria-label="Open navigation"
            >
              <Icon name="menu" />
            </button>
            <span className="breadcrumb-parent">Workspace</span>
            <span className="breadcrumb-separator">/</span>
            <strong>{currentPage}</strong>
          </div>
          <div className="topbar-actions">
            <button
              className="topbar-theme icon-button"
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label={
                theme === 'dark' ? 'Switch to light appearance' : 'Switch to dark appearance'
              }
              title="Change appearance"
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
            </button>
            <Link
              className="account-avatar topbar-avatar"
              to="/dashboard/settings"
              aria-label="Account settings"
            >
              {initials.toUpperCase()}
            </Link>
          </div>
        </header>
        {signOutError && (
          <p className="signout-error" role="alert">
            {signOutError}
          </p>
        )}
        <div className="workspace-content" id="workspace-content" tabIndex={-1}>
          <ExpenseReminderBanner key={user?.id} userId={user?.id} />
          <Outlet />
        </div>
      </main>
    </div>
  )
}
