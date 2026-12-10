import './common.css'

/**
 * Standard error banner (ADR-0004)
 * Supports ApiError ({ message, code, status, errors }) and plain strings.
 */
export default function ErrorMessage({
  error,
  title = 'Action Failed',
  onRetry,
  onDismiss,
  showCode = false,
}) {
  if (!error) return null

  const message =
    typeof error === 'string'
      ? error
      : error.message || 'An unexpected error occurred. Please try again.'
  const code = typeof error === 'object' ? error.code : null

  return (
    <div className="error-banner" role="alert" aria-live="assertive">
      <div className="error-banner__content">
        {title && <p className="error-banner__title">{title}</p>}
        <p className="error-banner__message">{message}</p>
        {showCode && code && <span className="error-banner__code">Ref code: {code}</span>}
      </div>

      {(onRetry || onDismiss) && (
        <div className="error-banner__actions">
          {onRetry && (
            <button type="button" className="btn btn-secondary" onClick={onRetry}>
              Retry
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onDismiss}
              aria-label="Dismiss error message"
            >
              Close
            </button>
          )}
        </div>
      )}
    </div>
  )
}
