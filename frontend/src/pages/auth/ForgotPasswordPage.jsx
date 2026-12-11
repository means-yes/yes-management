import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { requestPasswordReset, resetPassword } from '../../api/auth.js'
import { ErrorMessage, FormField, LanguageSwitcher } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import './auth.css'

export default function ForgotPasswordPage() {
  const { t } = useLang()
  const [searchParams] = useSearchParams()
  const initialToken = searchParams.get('token') || ''
  const initialEmail = searchParams.get('email') || ''
  const isResetMode = Boolean(initialToken)

  const [email, setEmail] = useState(initialEmail)
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const [successMessage, setSuccessMessage] = useState('')

  const fieldErrors = error?.errors || {}

  async function handleRequestLink(event) {
    event.preventDefault()
    setError(null)
    setSuccessMessage('')
    setSubmitting(true)
    try {
      const response = await requestPasswordReset({ email: email.trim() })
      setSuccessMessage(response?.message || t('auth.forgotSuccessFallback'))
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleResetPassword(event) {
    event.preventDefault()
    setError(null)
    setSuccessMessage('')
    setSubmitting(true)
    try {
      const response = await resetPassword({
        token: initialToken,
        email: email.trim(),
        password,
        password_confirmation: passwordConfirmation,
      })
      setSuccessMessage(response?.message || t('auth.resetSuccessFallback'))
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
      <section className="auth-card" aria-labelledby="forgot-heading">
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

        <h2 id="forgot-heading" className="auth-heading">
          {isResetMode ? t('auth.resetTitle') : t('auth.forgotTitle')}
        </h2>
        <p className="auth-lead">{isResetMode ? t('auth.resetLead') : t('auth.forgotLead')}</p>

        {error && (
          <div className="auth-alert-wrap">
            <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />
          </div>
        )}

        {successMessage && (
          <div className="auth-success-box" role="status">
            <p className="auth-success-box__title">{t('auth.successTitle')}</p>
            <p style={{ margin: 0 }}>{successMessage}</p>
          </div>
        )}

        {!isResetMode ? (
          <form onSubmit={handleRequestLink} noValidate>
            <FormField
              label={t('auth.companyEmail')}
              htmlFor="forgot-email"
              required
              error={fieldErrors.email}
            >
              <input
                id="forgot-email"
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

            <button type="submit" className="btn btn-primary auth-submit" disabled={submitting}>
              {submitting ? t('auth.sendingLink') : t('auth.sendResetLink')}
            </button>
          </form>
        ) : (
          <form onSubmit={handleResetPassword} noValidate>
            <ul className="auth-rules">
              <li>{t('auth.rules.minLength')}</li>
              <li>{t('auth.rules.alphanumeric')}</li>
              <li>{t('auth.rules.notEmail')}</li>
            </ul>

            <FormField
              label={t('auth.companyEmail')}
              htmlFor="reset-email"
              required
              error={fieldErrors.email}
            >
              <input
                id="reset-email"
                type="email"
                className="input-control"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.email)}
              />
            </FormField>

            <FormField
              label={t('auth.newPassword')}
              htmlFor="reset-password"
              required
              error={fieldErrors.password}
            >
              <input
                id="reset-password"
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
              label={t('auth.confirmNewPassword')}
              htmlFor="reset-password-confirm"
              required
              error={fieldErrors.password_confirmation}
            >
              <input
                id="reset-password-confirm"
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
              {submitting ? t('auth.saving') : t('auth.saveNewPassword')}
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
