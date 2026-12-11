import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { verifyEmailAndSetPassword } from '../../api/auth.js'
import { ErrorMessage, FormField, LanguageSwitcher } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import './auth.css'

export default function VerifyEmailPage() {
  const { t } = useLang()
  const [searchParams] = useSearchParams()
  const [token, setToken] = useState(searchParams.get('token') || '')
  const [email, setEmail] = useState(searchParams.get('email') || '')
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const [successMessage, setSuccessMessage] = useState('')

  const hasTokenFromUrl = Boolean(searchParams.get('token'))
  const fieldErrors = error?.errors || {}

  async function handleSubmit(event) {
    event.preventDefault()
    setError(null)
    setSuccessMessage('')
    setSubmitting(true)
    try {
      const response = await verifyEmailAndSetPassword({
        token: token.trim(),
        email: email.trim(),
        password,
        password_confirmation: passwordConfirmation,
      })
      setSuccessMessage(response?.message || t('auth.verifySuccessFallback'))
      setPassword('')
      setPasswordConfirmation('')
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="verify-heading">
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

        <h2 id="verify-heading" className="auth-heading">
          {t('auth.verifyTitle')}
        </h2>
        <p className="auth-lead">{t('auth.verifyLead')}</p>

        {error && (
          <div className="auth-alert-wrap">
            <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />
          </div>
        )}

        {successMessage ? (
          <div>
            <div className="auth-success-box" role="status">
              <p className="auth-success-box__title">{t('auth.verifySuccessTitle')}</p>
              <p style={{ margin: 0 }}>{successMessage}</p>
            </div>
            <Link to="/login" className="btn btn-primary auth-submit">
              {t('auth.goToSignIn')}
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <ul className="auth-rules">
              <li>{t('auth.rules.minLength')}</li>
              <li>{t('auth.rules.alphanumeric')}</li>
              <li>{t('auth.rules.notEmail')}</li>
            </ul>

            {!hasTokenFromUrl && (
              <FormField
                label={t('auth.verifyTokenLabel')}
                htmlFor="verify-token"
                required
                helperText={t('auth.verifyTokenHelper')}
                error={fieldErrors.token}
              >
                <input
                  id="verify-token"
                  type="text"
                  className="input-control"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.token)}
                />
              </FormField>
            )}

            <FormField
              label={t('auth.companyEmail')}
              htmlFor="verify-email"
              required
              error={fieldErrors.email}
            >
              <input
                id="verify-email"
                type="email"
                autoComplete="email"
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
              htmlFor="verify-password"
              required
              error={fieldErrors.password}
            >
              <input
                id="verify-password"
                type="password"
                autoComplete="new-password"
                className="input-control"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.password)}
              />
            </FormField>

            <FormField
              label={t('auth.confirmPassword')}
              htmlFor="verify-password-confirm"
              required
              error={fieldErrors.password_confirmation}
            >
              <input
                id="verify-password-confirm"
                type="password"
                autoComplete="new-password"
                className="input-control"
                value={passwordConfirmation}
                onChange={(event) => setPasswordConfirmation(event.target.value)}
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.password_confirmation)}
              />
            </FormField>

            <button type="submit" className="btn btn-primary auth-submit" disabled={submitting}>
              {submitting ? t('auth.verifying') : t('auth.verifySubmit')}
            </button>
          </form>
        )}

        <div className="auth-links">
          <Link to="/login">{t('auth.backToSignIn')}</Link>
        </div>
      </section>
    </main>
  )
}
