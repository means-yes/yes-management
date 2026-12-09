import { useEffect, useId, useRef, useState } from 'react'
import { exemptLate, formatThaiDate, toMappedError } from '../../api/attendance.js'
import { ErrorMessage, FormField, StatusBadge } from '../common/index.js'

const STATUS_LABEL_MAP = {
  late: { variant: 'warning', label: 'สาย' },
  absent_half_morning: { variant: 'danger', label: 'ขาดครึ่งเช้า' },
}

export default function LateExemptionModal({ open, record, onClose, onExempted }) {
  const titleId = useId()
  const reasonId = useId()

  const closeBtnRef = useRef(null)
  const previousFocusRef = useRef(null)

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
  const statusInfo = STATUS_LABEL_MAP[record.status] || { variant: 'warning', label: 'สาย' }

  async function handleSubmit(event) {
    event.preventDefault()
    if (isReasonRequired && !reason.trim()) {
      setFieldError('กรุณาระบุเหตุผลเหตุสุดวิสัยสำหรับการยกเว้นการสายรายการนี้')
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
            ยกเว้นการสายรายกรณี
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="att-btn att-btn--secondary att-btn--sm"
            disabled={submitting}
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
          >
            ปิด
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="att-modal__body">
            {submitError && <ErrorMessage error={submitError} showCode />}

            <div className="att-readonly-box">
              <span>
                <strong>พนักงาน:</strong> {record.employee_code} · {record.full_name}
              </span>
              <span>
                <strong>วันที่:</strong> {formatThaiDate(record.work_date)}
              </span>
              <span>
                <strong>เวลาเข้างาน:</strong> {record.check_in_at ? `${record.check_in_at} น.` : '-'}
              </span>
              <span>
                <strong>สถานะปัจจุบัน:</strong>{' '}
                <StatusBadge variant={statusInfo.variant} label={statusInfo.label} />
              </span>
            </div>

            <FormField
              label={isReasonRequired ? 'เหตุผลเหตุสุดวิสัยในการยกเว้นการสาย' : 'เหตุผลในการยกเว้นการสาย'}
              htmlFor={reasonId}
              required={isReasonRequired}
              helperText={
                isReasonRequired
                  ? 'รายการนี้เข้างานหลังเกณฑ์ขาดครึ่งเช้า จำเป็นต้องระบุเหตุผลเหตุสุดวิสัย'
                  : 'ระบุเหตุผลประกอบการบันทึกประวัติการยกเว้น'
              }
              error={fieldError}
            >
              <textarea
                id={reasonId}
                className="att-textarea"
                value={reason}
                disabled={submitting}
                placeholder="เช่น ติดภารกิจพบลูกค้าช่วงเช้า หรือเหตุสุดวิสัยด้านการเดินทาง"
                onChange={(e) => setReason(e.target.value)}
              />
            </FormField>

            <div className="att-banner att-banner--info">
              <span>
                รายการที่ยกเว้นจะไม่นับรวมในโควตาสะสมสายรายปีปฏิทิน และระบบจะบันทึกประวัติการดำเนินการลงใน{' '}
                <strong>Audit Log</strong> อัตโนมัติ
              </span>
            </div>
          </div>

          <div className="att-modal__footer">
            <button
              type="button"
              className="att-btn att-btn--secondary"
              disabled={submitting}
              onClick={onClose}
            >
              ยกเลิก
            </button>
            <button type="submit" className="att-btn att-btn--primary" disabled={submitting}>
              {submitting ? 'กำลังบันทึก...' : 'ยืนยันยกเว้นการสาย'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
