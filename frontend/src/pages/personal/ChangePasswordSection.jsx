import { useState } from 'react'
import { changePassword } from '../../api/auth.js'
import { ErrorMessage, FormField } from '../../components/common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import '../admin/users.css'

export default function ChangePasswordSection() {
  const { user } = useAuth()
  const { t } = useLang()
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
      setSuccessMessage(response?.message || t('changePassword.successFallback'))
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
          {t('changePassword.title')}
        </h3>
        <div className="mut">{t('changePassword.sub')}</div>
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
              label={t('changePassword.currentLabel')}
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
                placeholder={t('changePassword.currentPlaceholder')}
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.current_password)}
              />
            </FormField>
          </div>

          <FormField
            label={t('changePassword.newLabel')}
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
              placeholder={t('changePassword.newPlaceholder')}
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.password)}
            />
          </FormField>

          <FormField
            label={t('changePassword.confirmLabel')}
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
              placeholder={t('changePassword.confirmPlaceholder')}
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.password_confirmation)}
            />
          </FormField>
        </div>

        <div className="pw-rules" aria-label={t('changePassword.rulesAria')}>
          <div className={passMinLength ? 'pw-rule--pass' : ''}>
            {passMinLength ? '✓' : '○'} {t('changePassword.ruleMinLength')}
          </div>
          <div className={passAlphanumeric ? 'pw-rule--pass' : ''}>
            {passAlphanumeric ? '✓' : '○'} {t('changePassword.ruleAlphanumeric')}
          </div>
          <div className={passNotEmail ? 'pw-rule--pass' : ''}>
            {passNotEmail ? '✓' : '○'} {t('changePassword.ruleNotEmail')}
          </div>
          <div className={passMatches ? 'pw-rule--pass' : ''}>
            {passMatches ? '✓' : '○'} {t('changePassword.ruleMatches')}
          </div>
        </div>

        <div className="row-actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={submitting}>
            {submitting ? t('changePassword.savingBtn') : t('changePassword.saveBtn')}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleClear}
            disabled={submitting}
          >
            {t('changePassword.clearBtn')}
          </button>
        </div>
      </form>
    </div>
  )
}
