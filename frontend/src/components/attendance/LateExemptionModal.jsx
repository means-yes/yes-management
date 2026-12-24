import { useEffect, useId, useRef, useState } from 'react'
import { exemptLate, toMappedError } from '../../api/attendance.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { EmployeeAvatar, ErrorMessage, FormField, InternTag, StatusBadge } from '../common/index.js'

// ชื่อสถานะอ่านจาก i18n attendance.status.<status>
const STATUS_VARIANTS = { late: 'warning', absent_half_morning: 'orange' }

export default function LateExemptionModal({ open, record, onClose, onExempted }) {
  const { t } = useLang()
  const titleId = useId()
  const reasonId = useId()

  const closeBtnRef = useRef(null)
  const previousFocusRef = useRef(null)
  useBodyScrollLock(Boolean(open && record))

  const [reason, setReason] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [submitError, setSubmitError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return undefined
    previousFocusRef.current = document.activeElement
    closeBtnRef.current?.focus()

    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !submitting) {
        onClose?.()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      previousFocusRef.current?.focus?.()
    }
  }, [open, submitting, onClose])

  if (!open || !record) return null

  const isReasonRequired = Boolean(record.is_after_cutoff)
  const statusKey = STATUS_VARIANTS[record.status] ? record.status : 'late'
  const statusInfo = { variant: STATUS_VARIANTS[statusKey], label: t(`attendance.status.${statusKey}`) }

  async function handleSubmit(event) {
    event.preventDefault()
    if (isReasonRequired && !reason.trim()) {
      setFieldError(t('lateExemption.errReason'))
      return
    }

    setFieldError('')
    setSubmitError(null)
    setSubmitting(true)
    try {
      const res = await exemptLate(record.id, { reason: reason.trim() })
      onExempted?.(res)
      onClose?.()
    } catch (err) {
      const mapped = toMappedError(err)
      if (mapped.code === 'EXEMPTION_REASON_REQUIRED') {
        setFieldError(mapped.message)
      } else {
        setSubmitError(mapped)
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="att-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose?.()
      }}
    >
      <div
        className="att-modal att-modal--narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="att-modal__handle" aria-hidden="true" />
        <div className="att-modal__header">
          <h2 id={titleId} className="att-modal__title">
            {t('lateExemption.title')}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="dialog-panel__close"
            disabled={submitting}
            onClick={onClose}
            aria-label={t('common.close')}
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="att-modal__body">
            {submitError && <ErrorMessage error={submitError} showCode />}

            <div className="att-readonly-box">
              <span>
                <strong>{t('lateExemption.employee')}</strong>{' '}
                <EmployeeAvatar code={record.employee_code} name={record.full_name} size="sm" />
                {record.employee_code} · {record.full_name}
                <InternTag code={record.employee_code} />
              </span>
              <span>
                <strong>{t('lateExemption.date')}</strong> {formatDate(record.work_date)}
              </span>
              <span>
                <strong>{t('lateExemption.checkIn')}</strong> {record.check_in_at || '-'}
              </span>
              <span>
                <strong>{t('lateExemption.currentStatus')}</strong>{' '}
                <StatusBadge variant={statusInfo.variant} label={statusInfo.label} />
              </span>
            </div>

            <FormField
              label={isReasonRequired ? t('lateExemption.reasonForceMajeure') : t('lateExemption.reasonLabel')}
              htmlFor={reasonId}
              required={isReasonRequired}
              helperText={
                isReasonRequired
                  ? t('lateExemption.helperRequired')
                  : t('lateExemption.helperOptional')
              }
              error={fieldError}
            >
              <textarea
                id={reasonId}
                className="att-textarea"
                value={reason}
                disabled={submitting}
                placeholder={t('lateExemption.placeholder')}
                onChange={(e) => setReason(e.target.value)}
              />
            </FormField>

            <div className="att-banner att-banner--info">
              <span>
                {t('lateExemption.noticePrefix')}
                <strong>Audit Log</strong>
                {t('lateExemption.noticeSuffix')}
              </span>
            </div>
          </div>

          <div className="att-modal__footer">
            <button type="submit" className="att-btn att-btn--primary" disabled={submitting}>
              {submitting ? t('lateExemption.saving') : t('lateExemption.confirm')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
