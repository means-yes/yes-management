import { useEffect, useId, useRef } from 'react'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'

/**
 * Modal Popup มาตรฐานกลางสำหรับฟอร์มเพิ่ม / แก้ไขทั้งระบบ
 * - size: 'sm' (480px) | 'md' (640px) | 'lg' (860px) | 'xl' (1040px)
 * - busy / loading: ล็อกไม่ให้ปิดด้วย Backdrop, ปุ่ม Escape หรือปุ่ม × ขณะบันทึก
 * - มีปุ่ม × (Cancel/Close) มุมขวาบนเป็นมาตรฐานกลางของระบบ
 */
export default function FormModal({
  open,
  title,
  description,
  size = 'md',
  busy = false,
  loading = false,
  className = '',
  onClose,
  children,
}) {
  if (!open) return null
  return (
    <FormModalContent
      title={title}
      description={description}
      size={size}
      busy={busy || loading}
      className={className}
      onClose={onClose}
    >
      {children}
    </FormModalContent>
  )
}

function FormModalContent({ title, description, size, busy, className, onClose, children }) {
  const { t } = useLang()
  const titleId = useId()
  const panelRef = useRef(null)
  const pressedOnBackdropRef = useRef(false)
  const busyRef = useRef(busy)
  const onCloseRef = useRef(onClose)

  useBodyScrollLock(true)

  useEffect(() => {
    busyRef.current = busy
    onCloseRef.current = onClose
  }, [busy, onClose])

  useEffect(() => {
    panelRef.current
      ?.querySelector('input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea')
      ?.focus()
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !busyRef.current) onCloseRef.current?.()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        pressedOnBackdropRef.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        const pressedOnBackdrop = pressedOnBackdropRef.current
        pressedOnBackdropRef.current = false
        if (pressedOnBackdrop && event.target === event.currentTarget && !busy) onClose?.()
      }}
    >
      <div
        ref={panelRef}
        className={`dialog-panel form-modal form-modal--${size} ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
      >
        <div className="dialog-panel__head">
          {title ? (
            <h2 id={titleId} className="dialog-panel__title">
              {title}
            </h2>
          ) : (
            <span />
          )}
          <button
            type="button"
            className="dialog-panel__close"
            onClick={onClose}
            disabled={busy}
            aria-label={t('common.close')}
            title={t('common.close')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
        {description && <p className="dialog-panel__description">{description}</p>}
        {children}
      </div>
    </div>
  )
}
