import { useEffect, useId, useRef } from 'react'

/**
 * Modal Popup มาตรฐานกลางสำหรับฟอร์มเพิ่ม / แก้ไขทั้งระบบ
 * - size: 'sm' (480px) | 'md' (640px) | 'lg' (860px) | 'xl' (1040px)
 * - busy / loading: ล็อกไม่ให้ปิดด้วย Backdrop หรือปุ่ม Escape ขณะบันทึก
 * - ไม่มีปุ่ม Close / ✕ มุมขวาบน (ใช้ปุ่ม Cancel ใน Footer, ปุ่ม Esc หรือคลิก Backdrop แทน)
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
  const titleId = useId()
  const panelRef = useRef(null)
  const pressedOnBackdropRef = useRef(false)
  const busyRef = useRef(busy)
  const onCloseRef = useRef(onClose)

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
        {title && (
          <h2 id={titleId} className="dialog-panel__title">
            {title}
          </h2>
        )}
        {description && <p className="dialog-panel__description">{description}</p>}
        {children}
      </div>
    </div>
  )
}
