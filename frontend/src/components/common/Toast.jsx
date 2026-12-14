import { useEffect } from 'react'
import { useLang } from '../../contexts/languageContextValue.js'

/**
 * คอมโพเนนต์กลาง Toast Notification / Snackbar (ADR-0005)
 * ลอยมุมขวาล่างบน Desktop และเหนือแถบ Bottom Nav บน Mobile (<= 767px)
 */
export default function Toast({
  message,
  variant = 'success',
  onClose,
  duration = 4000,
  closeLabel,
}) {
  const { t } = useLang()

  useEffect(() => {
    if (!message || !onClose || duration <= 0) return undefined
    const timer = setTimeout(() => onClose(), duration)
    return () => clearTimeout(timer)
  }, [message, onClose, duration])

  if (!message) return null

  const tone = ['success', 'info', 'warning', 'danger'].includes(variant) ? variant : 'success'

  return (
    <div
      className={`toast-snackbar toast-snackbar--${tone}`}
      role="status"
      aria-live="polite"
    >
      <span className="toast-snackbar__dot" aria-hidden="true" />
      <span className="toast-snackbar__message">{message}</span>
      {onClose && (
        <button
          type="button"
          className="toast-snackbar__close"
          onClick={onClose}
          aria-label={closeLabel || t('common.close')}
        >
          ×
        </button>
      )}
    </div>
  )
}
