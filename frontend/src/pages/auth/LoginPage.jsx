import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { ErrorMessage, FormField } from '../../components/common/index.js'
import { getDefaultRouteForRole } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import './auth.css'

const DEV_SAMPLE_ACCOUNTS = [
  { label: 'Super Admin', email: 'sa.demo@example.com' },
  { label: 'Admin', email: 'admin.demo@example.com' },
  { label: 'HR', email: 'hr.demo@example.com' },
  { label: 'Lead', email: 'lead.demo@example.com' },
  { label: 'Employee', email: 'emp.demo@example.com' },
]

function getErrorTitleByCode(code) {
  switch (code) {
    case 'ACCOUNT_LOCKED':
      return 'Account Temporarily Locked'
    case 'ACCOUNT_INACTIVE':
      return 'Account Deactivated'
    case 'EMAIL_NOT_VERIFIED':
      return 'Email Not Verified'
    case 'INVALID_CREDENTIALS':
      return 'Sign-in Failed'
    default:
      return 'Unable to Sign In'
  }
}

export default function LoginPage() {
  const { isAuthenticated, role, isDevMode, login } = useAuth()
  const navigate = useNavigate()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  if (isAuthenticated) {
    return <Navigate to={getDefaultRouteForRole(role)} replace />
  }

  const fieldErrors = error?.errors || {}

  async function handleSubmit(event) {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const nextUser = await login({ email: email.trim(), password, remember })
      navigate(getDefaultRouteForRole(nextUser?.role), { replace: true })
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="login-heading">
        <div className="auth-brand">
          <div className="brand-mark brand-mark--lg">
            <img src="/logo.svg" alt="Yes Web" />
          </div>
          <div>
            <h1 className="auth-brand__title">Yes Web Management</h1>
            <p className="auth-brand__subtitle">Internal HR Management System</p>
          </div>
        </div>

        <h2 id="login-heading" className="auth-heading">
          Sign In
        </h2>
        <p className="auth-lead">Please enter your company email and password to continue.</p>

        {error && (
          <div className="auth-alert-wrap">
            <ErrorMessage
              title={getErrorTitleByCode(error.code)}
              error={error}
              showCode
              onDismiss={() => setError(null)}
            />
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <FormField
            label="Company Email"
            htmlFor="login-email"
            required
            error={fieldErrors.email}
          >
            <input
              id="login-email"
              type="email"
              autoComplete="username"
              className="input-control"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@company.com"
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.email)}
            />
          </FormField>

          <FormField
            label="Password"
            htmlFor="login-password"
            required
            error={fieldErrors.password}
          >
            <div className="auth-password-wrap">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                className="input-control"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Enter your password"
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.password)}
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowPassword((prev) => !prev)}
                disabled={submitting}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </FormField>

          <label
            htmlFor="login-remember"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              minHeight: '44px',
              marginBottom: '8px',
              fontSize: '14px',
              color: 'var(--text-primary)',
              cursor: 'pointer',
            }}
          >
            <input
              id="login-remember"
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
              disabled={submitting}
            />
            <span>Remember me</span>
          </label>

          <button type="submit" className="btn btn-primary auth-submit" disabled={submitting}>
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div className="auth-links">
          <Link to="/forgot-password">Forgot password?</Link>
          <Link to="/verify-email">First-time email verification</Link>
        </div>

        {isDevMode && (
          <div className="auth-dev-box">
            <strong>Dev Mock Mode:</strong> Select a sample account to prefill credentials.
            <div className="auth-dev-box__list">
              {DEV_SAMPLE_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  className="auth-dev-chip"
                  onClick={() => {
                    setEmail(account.email)
                    setPassword('Demo1234')
                    setError(null)
                  }}
                >
                  {account.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    </main>
  )
}
