import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { requestPasswordReset, resetPassword } from '../../api/auth.js'
import { ErrorMessage, FormField } from '../../components/common/index.js'
import './auth.css'

export default function ForgotPasswordPage() {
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
      setSuccessMessage(
        response?.message ||
          'If this email is registered, a password reset link has been sent to your inbox.',
      )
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
      setSuccessMessage(
        response?.message || 'Password reset successfully. Please sign in with your new password.',
      )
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
        <div className="auth-brand">
          <div className="brand-mark brand-mark--lg">
            <img src="/logo.svg" alt="Yes Web" />
          </div>
          <div>
            <h1 className="auth-brand__title">Yes Web Management</h1>
            <p className="auth-brand__subtitle">Internal HR Management System</p>
          </div>
        </div>

        <h2 id="forgot-heading" className="auth-heading">
          {isResetMode ? 'Reset Password' : 'Forgot Password'}
        </h2>
        <p className="auth-lead">
          {isResetMode
            ? 'Please set a new password for your account. Once saved, you will be signed out of all devices.'
            : 'Enter your company email to receive a password reset link.'}
        </p>

        {error && (
          <div className="auth-alert-wrap">
            <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />
          </div>
        )}

        {successMessage && (
          <div className="auth-success-box" role="status">
            <p className="auth-success-box__title">Success</p>
            <p style={{ margin: 0 }}>{successMessage}</p>
          </div>
        )}

        {!isResetMode ? (
          <form onSubmit={handleRequestLink} noValidate>
            <FormField
              label="Company Email"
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
                placeholder="name@company.com"
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.email)}
              />
            </FormField>

            <button type="submit" className="btn btn-primary auth-submit" disabled={submitting}>
              {submitting ? 'Sending link...' : 'Send Reset Link'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleResetPassword} noValidate>
            <ul className="auth-rules">
              <li>At least 8 characters long</li>
              <li>Contains both letters and numbers</li>
              <li>Must not match your email address</li>
            </ul>

            <FormField
              label="Company Email"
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
              label="New Password"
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
              label="Confirm New Password"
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
              {submitting ? 'Saving...' : 'Save New Password'}
            </button>
          </form>
        )}

        <div className="auth-links">
          <Link to="/login">Back to Sign In</Link>
        </div>
      </section>
    </main>
  )
}
