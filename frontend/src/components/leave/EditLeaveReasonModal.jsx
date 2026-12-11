import { useEffect, useId, useState } from 'react'
import { editLeaveReason, mapLeaveError } from '../../api/leaves.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { ErrorMessage } from '../common/index.js'
import './leave-quota.css'

/**
 * Modal แก้ไขเหตุผลการลาเมื่อผู้มีอำนาจขอเหตุผลเพิ่มเติม (status === 'need_reason')
 * จำกัดจำนวนครั้งตาม reasonEditLimit จาก API · รองรับ Escape และ Mobile Bottom Sheet
 */
export default function EditLeaveReasonModal(props) {
  if (!props.open || !props.leave) return null
  return <EditLeaveReasonModalContent {...props} />
}

function EditLeaveReasonModalContent({
  leave,
  reasonEditLimit = 1,
  onClose,
  onSaved,
}) {
  const { t } = useLang()
  const textareaId = useId()
  const titleId = useId()

  const [reason, setReason] = useState(leave.reason || '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  const usedEdits = Number(leave.edit_count || 0)
  const remainingEdits = Math.max(0, Number(reasonEditLimit) - usedEdits)

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !submitting) {
        onClose?.()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [submitting, onClose])

  async function handleSubmit(event) {
    event.preventDefault()
    const trimmed = reason.trim()
    if (!trimmed || remainingEdits <= 0 || submitting) return

    setSubmitting(true)
    setError(null)
    try {
      const res = await editLeaveReason(leave.id, { reason: trimmed })
      onSaved?.(res?.data || null, res?.message || t('leave.editReason.savedFallback'))
    } catch (err) {
      setError(mapLeaveError(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="lq-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose?.()
      }}
    >
      <div
        className="lq-modal lq-modal--sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="lq-modal__head">
          <div>
            <h2 id={titleId} className="lq-modal__title">
              {t('leave.editReason.title')}
            </h2>
            <p className="lq-modal__sub">
              {leave.leave_type_name} · {formatDate(leave.start_date)}
              {leave.end_date && leave.end_date !== leave.start_date
                ? ` – ${formatDate(leave.end_date)}`
                : ''}{' '}
              {t('leave.editReason.remaining', { count: remainingEdits })}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm lq-touch-btn"
            onClick={onClose}
            disabled={submitting}
            aria-label={t('leave.editReason.closeAria')}
          >
            {t('leave.editReason.close')}
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="lq-modal__body">
            {leave.ceo_comment && (
              <div className="lq-banner lq-banner--warning" role="note">
                <strong>{t('leave.editReason.reviewerComment')}</strong> {leave.ceo_comment}
              </div>
            )}

            {error && (
              <ErrorMessage
                title={t('leave.editReason.errorTitle')}
                error={error}
                showCode
                onDismiss={() => setError(null)}
              />
            )}

            <div className="lq-field">
              <label htmlFor={textareaId} className="lq-field__label">
                {t('leave.editReason.reasonLabel')} <span className="lq-req">*</span>
              </label>
              <textarea
                id={textareaId}
                className="input-control lq-textarea"
                rows={4}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('leave.editReason.placeholder')}
                disabled={submitting || remainingEdits <= 0}
                required
              />
            </div>
          </div>

          <div className="lq-modal__foot">
            <button
              type="button"
              className="btn btn-secondary lq-touch-btn"
              onClick={onClose}
              disabled={submitting}
            >
              {t('leave.editReason.cancel')}
            </button>
            <button
              type="submit"
              className="btn btn-primary lq-touch-btn"
              disabled={submitting || remainingEdits <= 0 || !reason.trim()}
            >
              {submitting ? t('leave.editReason.saving') : t('leave.editReason.submit')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
