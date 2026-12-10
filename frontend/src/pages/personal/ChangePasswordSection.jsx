import { useState } from 'react'
import { changePassword } from '../../api/auth.js'
import { ErrorMessage, FormField } from '../../components/common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import '../admin/users.css'

export default function ChangePasswordSection() {
  const { user } = useAuth()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const [successMessage, setSuccessMessage] = useState('')

  const fieldErrors = error?.errors || {}

  const passMinLength = newPassword.length >= 8
  const passAlphanumeric = /[A-Za-z]/.test(newPassword) && /\d/.test(newPassword)
  const passNotEmail =
    Boolean(newPassword) &&
    (!user?.email || newPassword.toLowerCase() !== user.email.toLowerCase())
  const passMatches = Boolean(newPassword) && newPassword === confirmPassword

  function handleClear() {
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setError(null)
    setSuccessMessage('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError(null)
    setSuccessMessage('')
    setSubmitting(true)
    try {
      const response = await changePassword({
        current_password: currentPassword,
        password: newPassword,
        password_confirmation: confirmPassword,
      })
      setSuccessMessage(
        response?.message ||
          'Password changed successfully. Other active sessions have been signed out.',
      )
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="sub-card" aria-labelledby="change-password-heading">
      <div>
        <h3 id="change-password-heading" className="h3">
          Change Password
        </h3>
        <div className="mut">Existing sessions will be revoked automatically after updating.</div>
      </div>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      {successMessage && (
        <div className="notice-banner--success" role="status">
          <span>{successMessage}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate>
        <div className="pw-form-grid">
          <div className="pw-form-grid__full">
            <FormField
              label="Current Password"
              htmlFor="current-password"
              required
              error={fieldErrors.current_password}
            >
              <input
                id="current-password"
                type="password"
                autoComplete="current-password"
                className="input-control"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                placeholder="Enter your current password"
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.current_password)}
              />
            </FormField>
          </div>

          <FormField
            label="New Password"
            htmlFor="new-password"
            required
            error={fieldErrors.password}
          >
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              className="input-control"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="At least 8 characters"
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.password)}
            />
          </FormField>

          <FormField
            label="Confirm New Password"
            htmlFor="confirm-new-password"
            required
            error={fieldErrors.password_confirmation}
          >
            <input
              id="confirm-new-password"
              type="password"
              autoComplete="new-password"
              className="input-control"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Re-enter your new password"
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.password_confirmation)}
            />
          </FormField>
        </div>

        <div className="pw-rules" aria-label="Password requirements">
          <div className={passMinLength ? 'pw-rule--pass' : ''}>
            {passMinLength ? '✓' : '○'} At least 8 characters long
          </div>
          <div className={passAlphanumeric ? 'pw-rule--pass' : ''}>
            {passAlphanumeric ? '✓' : '○'} Contains both letters and numbers
          </div>
          <div className={passNotEmail ? 'pw-rule--pass' : ''}>
            {passNotEmail ? '✓' : '○'} Must not match your email address
          </div>
          <div className={passMatches ? 'pw-rule--pass' : ''}>
            {passMatches ? '✓' : '○'} New passwords match
          </div>
        </div>

        <div className="row-actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={submitting}>
            {submitting ? 'Saving...' : 'Save New Password'}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleClear}
            disabled={submitting}
          >
            Clear
          </button>
        </div>
      </form>
    </div>
  )
}
