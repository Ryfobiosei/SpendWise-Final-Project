import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from '../../context/useAuth.js'

export default function ProtectedRoute() {
  const { user, loading, passwordRecovery, isConfigured, configurationError } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <main className="auth-state">
        <div className="auth-spinner" aria-hidden="true" />
        <p>Checking your session…</p>
      </main>
    )
  }

  if (!isConfigured) {
    return (
      <main className="auth-state">
        <section className="auth-config-card">
          <h1>SpendWise is unavailable</h1>
          <p>{configurationError}</p>
        </section>
      </main>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  if (passwordRecovery) return <Navigate to="/reset-password" replace />

  return <Outlet />
}
