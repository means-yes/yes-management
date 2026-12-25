import { useEffect, useRef } from 'react'
import { useLang } from '../../contexts/languageContextValue.js'

/**
 * คอมโพเนนต์กลาง Toast Notification / Snackbar (ADR-0005)
 * ค่าเริ่มต้น: ลอยมุมขวาล่างบน Desktop และเหนือแถบ Bottom Nav บน Mobile (<= 767px)
 * รองรับ position="top" เพื่อแสดงด้านบนกลางจอ และ prominent เพื่อให้เด่นชัดขึ้น (เช่น แจ้งเตือนเข้า-ออกงานสำเร็จ)
 */
export default function Toast({
  message,
  variant = 'success',
  onClose,
  duration = 4000,
  closeLabel,
  position = 'bottom',
  prominent = false,
}) {
  const { t } = useLang()
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!message || !onCloseRef.current || duration <= 0) return undefined
    const timer = setTimeout(() => onCloseRef.current?.(), duration)
    return () => clearTimeout(timer)
  }, [message, duration])

  if (!message) return null

  const tone = ['success', 'info', 'warning', 'danger'].includes(variant) ? variant : 'success'
  const posClass = position === 'top' ? ' toast-snackbar--top' : ''
  const prominentClass = prominent ? ' toast-snackbar--prominent' : ''

  return (
    <div
      className={`toast-snackbar toast-snackbar--${tone}${posClass}${prominentClass}`}
      role="status"
      aria-live="polite"
    >
      {prominent ? (
        <span className="toast-snackbar__icon" aria-hidden="true">
          <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            {tone === 'danger' ? (
              <>
                <line x1="6" y1="6" x2="14" y2="14" />
                <line x1="14" y1="6" x2="6" y2="14" />
              </>
            ) : tone === 'warning' ? (
              <>
                <line x1="10" y1="5" x2="10" y2="11" />
                <circle cx="10" cy="14.5" r="0.8" fill="currentColor" stroke="none" />
              </>
            ) : (
              <polyline points="4.5 10.5 8.5 14.5 15.5 6.5" />
            )}
          </svg>
        </span>
      ) : (
        <span className="toast-snackbar__dot" aria-hidden="true" />
      )}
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
