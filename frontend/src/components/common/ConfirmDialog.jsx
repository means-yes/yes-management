import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import FormField from './FormField.jsx'
import './common.css'

export default function ConfirmDialog(props) {
  if (!props.open) return null
  return <ConfirmDialogContent {...props} />
}

function ConfirmDialogContent({
  title,
  description,
  confirmLabel,
  cancelLabel,
  variant = 'primary',
  showReason = false,
  requireReason = false,
  reasonLabel,
  reasonPlaceholder,
  loading = false,
  onConfirm,
  onCancel,
}) {
  const { t } = useLang()
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState('')
  const titleId = useId()
  const reasonId = useId()
  const cancelBtnRef = useRef(null)

  useBodyScrollLock(true)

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
      setReasonError(t('common.reasonRequired'))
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
      <div className="dialog-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="dialog-panel__head">
          <h2 id={titleId} className="dialog-panel__title">
            {title}
          </h2>
          <button
            ref={cancelBtnRef}
            type="button"
            className="dialog-panel__close"
            onClick={onCancel}
            disabled={loading}
            aria-label={cancelLabel ?? t('common.cancel')}
            title={cancelLabel ?? t('common.cancel')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {description && <p className="dialog-panel__description">{description}</p>}

        {(showReason || requireReason) && (
          <FormField
            label={reasonLabel ?? t('common.reason')}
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
              placeholder={reasonPlaceholder ?? t('common.reasonPlaceholder')}
              disabled={loading}
              aria-invalid={Boolean(reasonError)}
            />
          </FormField>
        )}

        <div className="dialog-panel__actions">
          <button
            type="button"
            className={confirmClass}
            onClick={handleConfirm}
            disabled={loading}
          >
            {loading ? t('common.processing') : (confirmLabel ?? t('common.confirm'))}
          </button>
        </div>
      </div>
    </div>
  )
}
