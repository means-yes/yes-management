import { useEffect, useRef } from 'react'

// กล่องยืนยันก่อนทำรายการสำคัญ เช่น ปิดบัญชี เปลี่ยน role (ADR-0005)
export default function ConfirmDialog({ open, title, message, confirmLabel = 'ยืนยัน', danger, busy, onConfirm, onCancel, children }) {
  const confirmRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    confirmRef.current?.focus()
    const onKey = (event) => event.key === 'Escape' && !busy && onCancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, busy, onCancel])

  if (!open) return null

  return (
    <div className="dialog-backdrop">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 id="confirm-title">{title}</h2>
        <p>{message}</p>
        {children}
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onCancel} disabled={busy}>
            ยกเลิก
          </button>
          <button
            type="button"
            ref={confirmRef}
            className={`button ${danger ? 'danger' : ''}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'กำลังดำเนินการ' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
