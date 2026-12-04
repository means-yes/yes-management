import { useEffect, useId, useRef, useState } from 'react'
import FormField from './FormField.jsx'
import './common.css'

/**
 * หน้าต่างยืนยันการดำเนินการ (ADR-0005)
 * รองรับการปิดด้วยปุ่ม Escape และช่องกรอกเหตุผลเสริม (เช่น ปฏิเสธ/ยกเว้นสาย/ปิดบัญชี)
 */
export default function ConfirmDialog(props) {
  if (!props.open) return null
  return <ConfirmDialogContent {...props} />
}

function ConfirmDialogContent({
  title,
  description,
  confirmLabel = 'ยืนยัน',
  cancelLabel = 'ยกเลิก',
  variant = 'primary',
  showReason = false,
  requireReason = false,
  reasonLabel = 'เหตุผลประกอบ',
  reasonPlaceholder = 'กรุณาระบุเหตุผล...',
  loading = false,
  onConfirm,
  onCancel,
}) {
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState('')
  const titleId = useId()
  const reasonId = useId()
  const cancelBtnRef = useRef(null)

  useEffect(() => {
    cancelBtnRef.current?.focus()

    function handleKeyDown(event) {
      if (event.key === 'Escape' && !loading) {
        onCancel?.()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [loading, onCancel])

  function handleConfirm() {
    const trimmed = reason.trim()
    if ((showReason || requireReason) && requireReason && !trimmed) {
      setReasonError('กรุณาระบุเหตุผลประกอบก่อนยืนยัน')
      return
    }
    setReasonError('')
    onConfirm?.(trimmed)
  }

  const confirmClass = variant === 'danger' ? 'btn btn-danger' : 'btn btn-primary'

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !loading) {
          onCancel?.()
        }
      }}
    >
      <div
        className="dialog-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h2 id={titleId} className="dialog-panel__title">
          {title}
        </h2>

        {description && <p className="dialog-panel__description">{description}</p>}

        {(showReason || requireReason) && (
          <FormField
            label={reasonLabel}
            htmlFor={reasonId}
            required={requireReason}
            error={reasonError}
          >
            <textarea
              id={reasonId}
              className="input-control"
              value={reason}
              onChange={(event) => {
                setReason(event.target.value)
                if (reasonError) setReasonError('')
              }}
              placeholder={reasonPlaceholder}
              disabled={loading}
              aria-invalid={Boolean(reasonError)}
            />
          </FormField>
        )}

        <div className="dialog-panel__actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={loading}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={confirmClass}
            onClick={handleConfirm}
            disabled={loading}
          >
            {loading ? 'กำลังดำเนินการ...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
