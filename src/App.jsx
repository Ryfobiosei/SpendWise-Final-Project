import { lazy, Suspense } from 'react'
import Skeleton from './components/ui/Skeleton.jsx'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router'
import { useAuth } from './context/useAuth.js'
import DashboardLayout from './components/layout/DashboardLayout.jsx'
import Landing from './pages/public/Landing.jsx'
import Login from './pages/auth/Login.jsx'
import ProtectedRoute from './components/layout/ProtectedRoute.jsx'
import AppErrorBoundary from './components/layout/AppErrorBoundary.jsx'
import Register from './pages/auth/Register.jsx'
import AuthCallback from './pages/auth/AuthCallback.jsx'
import ResetPassword from './pages/auth/ResetPassword.jsx'
import './App.css'
import './styles/workspace-pages.css'
import './styles/premium.css'
import './styles/ui-consistency.css'

const StatementImports = lazy(() => import('./pages/workspace/StatementImports.jsx'))
const Transactions = lazy(() => import('./pages/workspace/Transactions.jsx'))
const Categories = lazy(() => import('./pages/workspace/Categories.jsx'))
const Budgets = lazy(() => import('./pages/workspace/Budgets.jsx'))
const Dashboard = lazy(() => import('./pages/workspace/Dashboard.jsx'))
const Analytics = lazy(() => import('./pages/workspace/Analytics.jsx'))
const Settings = lazy(() => import('./pages/workspace/Settings.jsx'))
const SavingsGoals = lazy(() => import('./pages/workspace/SavingsGoals.jsx'))
const Recurring = lazy(() => import('./pages/workspace/Recurring.jsx'))
const MoneyWorkspace = lazy(() => import('./pages/workspace/MoneyWorkspace.jsx'))

function RouteLoading() {
  return <Skeleton label="Loading this page…" />
}

function NotFound() {
  return (
    <main className="not-found page-container">
      <span className="eyebrow">404 · PAGE NOT FOUND</span>
      <h1>This page isn’t in your plan.</h1>
      <p>Let’s take you back to a place that exists.</p>
      <Link className="button button-primary" to="/">
        Back to SpendWise
      </Link>
    </main>
  )
}

export default function App() {
  const { loading, passwordRecovery, user } = useAuth()
  const location = useLocation()
  if (
    !loading &&
    passwordRecovery &&
    location.pathname !== '/reset-password' &&
    !(
      location.pathname === '/login' &&
      new URLSearchParams(location.search).get('password-reset') === '1'
    )
  ) {
    return <Navigate to="/reset-password" replace />
  }
  return (
    <AppErrorBoundary>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route path="/reset-password" element={<ResetPassword key={user?.id || 'signed-out'} />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/dashboard" element={<DashboardLayout />}>
            <Route
              index
              element={
                <Suspense fallback={<RouteLoading />}>
                  <Dashboard />
                </Suspense>
              }
            />
            <Route
              path="statements"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <StatementImports key={user?.id} />
                </Suspense>
              }
            />
            <Route
              path="transactions"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <Transactions />
                </Suspense>
              }
            />
            <Route
              path="money"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <MoneyWorkspace />
                </Suspense>
              }
            />
            <Route
              path="categories"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <Categories />
                </Suspense>
              }
            />
            <Route
              path="budgets"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <Budgets />
                </Suspense>
              }
            />
            <Route
              path="analytics"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <Analytics />
                </Suspense>
              }
            />
            <Route
              path="goals"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <SavingsGoals />
                </Suspense>
              }
            />
            <Route path="weekly-summary" element={<Navigate to="/dashboard/analytics" replace />} />
            <Route
              path="recurring"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <Recurring />
                </Suspense>
              }
            />
            <Route
              path="settings"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <Settings />
                </Suspense>
              }
            />
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </AppErrorBoundary>
  )
}
