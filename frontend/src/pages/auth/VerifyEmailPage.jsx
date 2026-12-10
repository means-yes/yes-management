import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { verifyEmailAndSetPassword } from '../../api/auth.js'
import { ErrorMessage, FormField } from '../../components/common/index.js'
import './auth.css'

export default function VerifyEmailPage() {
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
      setSuccessMessage(
        response?.message || 'Email verified and password set successfully. You can now sign in.',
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
      <section className="auth-card" aria-labelledby="verify-heading">
        <div className="auth-brand">
          <div className="brand-mark brand-mark--lg">
            <img src="/logo.svg" alt="Yes Web" />
          </div>
          <div>
            <h1 className="auth-brand__title">Yes Web Management</h1>
            <p className="auth-brand__subtitle">Internal HR Management System</p>
          </div>
        </div>

        <h2 id="verify-heading" className="auth-heading">
          Verify Email &amp; Set Password
        </h2>
        <p className="auth-lead">
          For new employees, please set your password to activate your account and sign in.
        </p>

        {error && (
          <div className="auth-alert-wrap">
            <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />
          </div>
        )}

        {successMessage ? (
          <div>
            <div className="auth-success-box" role="status">
              <p className="auth-success-box__title">Email Verified</p>
              <p style={{ margin: 0 }}>{successMessage}</p>
            </div>
            <Link to="/login" className="btn btn-primary auth-submit">
              Go to Sign In
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <ul className="auth-rules">
              <li>At least 8 characters long</li>
              <li>Contains both letters and numbers</li>
              <li>Must not match your email address</li>
            </ul>

            {!hasTokenFromUrl && (
              <FormField
                label="Verification Token"
                htmlFor="verify-token"
                required
                helperText="Usually filled automatically when opened from your verification email."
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
              label="Company Email"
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
                placeholder="name@company.com"
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.email)}
              />
            </FormField>

            <FormField
              label="Password"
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
              label="Confirm Password"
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
              {submitting ? 'Verifying...' : 'Verify Email & Set Password'}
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
