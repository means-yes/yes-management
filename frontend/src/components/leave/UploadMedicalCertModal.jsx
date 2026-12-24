import { useEffect, useId, useState } from 'react'
import { mapLeaveError, uploadLeaveMedicalCert } from '../../api/leaves.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { ErrorMessage, FormField } from '../common/index.js'
import './leave-quota.css'

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'application/pdf']
const MAX_BYTES = 5 * 1024 * 1024

/**
 * Popup แนบใบรับรองแพทย์เพิ่มเติมเข้าใบลาป่วยเดิม (Branch 3 · เตรียม UI พร้อมต่อ POST /v1/leaves/{id}/attachments)
 */
export default function UploadMedicalCertModal(props) {
  if (!props.open || !props.leave) return null
  return <UploadMedicalCertModalContent {...props} />
}

function UploadMedicalCertModalContent({ leave, onClose, onUploaded }) {
  const { t } = useLang()
  const titleId = useId()
  const fileInputId = useId()
  useBodyScrollLock(true)

  const [file, setFile] = useState(null)
  const [fieldError, setFieldError] = useState('')
  const [submitError, setSubmitError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !submitting) {
        onClose?.()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [submitting, onClose])

  function handleFileChange(event) {
    const selected = event.target.files?.[0] || null
    let err = ''
    if (selected && !ALLOWED_TYPES.includes(selected.type)) {
      err = t('leave.medCertModal.errType')
    } else if (selected && selected.size > MAX_BYTES) {
      err = t('leave.medCertModal.errSize')
    }
    if (err) event.target.value = ''
    setFile(err ? null : selected)
    setFieldError(err)
    setSubmitError(null)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!file) {
      setFieldError(t('leave.medCertModal.errRequired'))
      return
    }
    if (submitting) return

    setSubmitting(true)
    setFieldError('')
    setSubmitError(null)
    try {
      const res = await uploadLeaveMedicalCert(leave.id, file)
      onUploaded?.(res?.data || null, res?.message || t('leave.medCertModal.savedFallback'))
    } catch (err) {
      setSubmitError(mapLeaveError(err))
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
              {t('leave.medCertModal.title')}
            </h2>
            <p className="lq-modal__sub">
              {leave.leave_type_name} · {formatDate(leave.start_date)}
              {leave.end_date && leave.end_date !== leave.start_date
                ? ` – ${formatDate(leave.end_date)}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            className="dialog-panel__close"
            onClick={onClose}
            disabled={submitting}
            aria-label={t('common.close')}
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="lq-modal__body">
            {submitError && (
              <ErrorMessage
                title={t('leave.medCertModal.errorTitle')}
                error={submitError}
                showCode
                onDismiss={() => setSubmitError(null)}
              />
            )}

            <FormField
              label={t('leave.medCertModal.fileLabel')}
              htmlFor={fileInputId}
              required
              helperText={t('leave.medCertModal.fileHint')}
              error={fieldError}
            >
              <input
                id={fileInputId}
                type="file"
                accept=".jpg,.jpeg,.png,.pdf"
                className="input-control lq-file-input"
                disabled={submitting}
                onChange={handleFileChange}
              />
            </FormField>

            <div className="lq-banner lq-banner--info" role="note">
              {t('leave.medCertModal.pendingApiNote')}
            </div>
          </div>

          <div className="lq-modal__foot">
            <button
              type="submit"
              className="btn btn-primary lq-touch-btn"
              disabled={submitting || !file}
            >
              {submitting ? t('leave.medCertModal.saving') : t('leave.medCertModal.submit')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
