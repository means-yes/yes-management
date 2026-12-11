import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { ErrorMessage, FormField, LanguageSwitcher } from '../../components/common/index.js'
import { getDefaultRouteForRole } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import './auth.css'

const DEV_SAMPLE_ACCOUNTS = [
  { label: 'Super Admin', email: 'sa.demo@example.com' },
  { label: 'Admin', email: 'admin.demo@example.com' },
  { label: 'HR', email: 'hr.demo@example.com' },
  { label: 'Lead', email: 'lead.demo@example.com' },
  { label: 'Employee', email: 'emp.demo@example.com' },
]

export default function LoginPage() {
  const { isAuthenticated, role, isDevMode, login } = useAuth()
  const { t } = useLang()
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

  function getErrorTitleByCode(code) {
    const key = `auth.errors.${code}`
    const translated = t(key)
    return translated !== key ? translated : t('auth.errors.DEFAULT')
  }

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
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div className="auth-brand">
            <div className="brand-mark brand-mark--lg">
              <img src="/logo.svg" alt="Yes Web" />
            </div>
            <div>
              <h1 className="auth-brand__title">Yes Web Management</h1>
              <p className="auth-brand__subtitle">{t('auth.brandSubtitle')}</p>
            </div>
          </div>
          <LanguageSwitcher />
        </div>

        <h2 id="login-heading" className="auth-heading">
          {t('auth.signIn')}
        </h2>
        <p className="auth-lead">{t('auth.signInLead')}</p>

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
            label={t('auth.companyEmail')}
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
              placeholder={t('auth.emailPlaceholder')}
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.email)}
            />
          </FormField>

          <FormField
            label={t('auth.password')}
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
                placeholder={t('auth.passwordPlaceholder')}
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.password)}
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowPassword((prev) => !prev)}
                disabled={submitting}
                aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
              >
                {showPassword ? t('auth.hide') : t('auth.show')}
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
            <span>{t('auth.rememberMe')}</span>
          </label>

          <button type="submit" className="btn btn-primary auth-submit" disabled={submitting}>
            {submitting ? t('auth.signingIn') : t('auth.signIn')}
          </button>
        </form>

        <div className="auth-links">
          <Link to="/forgot-password">{t('auth.forgotPasswordLink')}</Link>
          <Link to="/verify-email">{t('auth.verifyEmailLink')}</Link>
        </div>

        {isDevMode && (
          <div className="auth-dev-box">
            <strong>{t('auth.devMockTitle')}</strong> {t('auth.devMockDesc')}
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
