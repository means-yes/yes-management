import { useLang } from '../../contexts/languageContextValue.js'
import './common.css'

export default function ErrorMessage({
  error,
  title,
  onRetry,
  onDismiss,
  showCode = false,
}) {
  const { t } = useLang()
  if (!error) return null

  const resolvedTitle = title === undefined ? t('common.actionFailed') : title
  const message =
    typeof error === 'string' ? error : error.message || t('common.unexpectedError')
  const code = typeof error === 'object' ? error.code : null

  return (
    <div className="error-banner" role="alert" aria-live="assertive">
      <div className="error-banner__content">
        {resolvedTitle && <p className="error-banner__title">{resolvedTitle}</p>}
        <p className="error-banner__message">{message}</p>
        {showCode && code && (
          <span className="error-banner__code">{t('common.refCode', { code })}</span>
        )}
      </div>

      {(onRetry || onDismiss) && (
        <div className="error-banner__actions">
          {onRetry && (
            <button type="button" className="btn btn-secondary" onClick={onRetry}>
              {t('common.retry')}
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onDismiss}
              aria-label={t('common.close')}
            >
              {t('common.close')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
