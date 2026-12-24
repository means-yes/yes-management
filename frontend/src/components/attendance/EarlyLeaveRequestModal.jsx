import { useEffect, useId, useRef, useState } from 'react'
import { toMappedError } from '../../api/attendance.js'
import { createEarlyLeaveRequest } from '../../api/earlyLeave.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { DateInput, ErrorMessage, FormField } from '../common/index.js'

/**
 * ฟอร์มยื่นคำขอออกก่อนเวลา (16 ธ.ค. 2569) · ยื่นล่วงหน้าหรือย้อนหลังได้
 * workOutTime ใช้แสดงคำแนะนำเท่านั้น Backend ตรวจว่าเวลาที่ขอต้องก่อนเวลาเลิกงานของบริษัทเสมอ
 */
export default function EarlyLeaveRequestModal({ open, defaultDate, workOutTime, onClose, onSubmitted }) {
  const { t } = useLang()
  const titleId = useId()
  const dateId = useId()
  const timeId = useId()
  const reasonId = useId()

  const closeBtnRef = useRef(null)
  const previousFocusRef = useRef(null)

  const [workDate, setWorkDate] = useState(defaultDate || '')
  const [leaveTime, setLeaveTime] = useState('')
  const [reason, setReason] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [submitError, setSubmitError] = useState(null)

  useBodyScrollLock(open)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return undefined
    previousFocusRef.current = document.activeElement
    closeBtnRef.current?.focus()

    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !submitting) onClose?.()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      previousFocusRef.current?.focus?.()
    }
  }, [open, submitting, onClose])

  if (!open) return null

  async function handleSubmit(event) {
    event.preventDefault()
    const nextErrors = {}
    if (!workDate) nextErrors.work_date = t('earlyLeave.errDate')
    if (!leaveTime) nextErrors.leave_time = t('earlyLeave.errTime')
    else if (workOutTime && leaveTime >= workOutTime) nextErrors.leave_time = t('earlyLeave.errTimeAfterEnd', { time: workOutTime })
    if (!reason.trim()) nextErrors.reason = t('earlyLeave.errReason')
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors)
      return
    }

    setFieldErrors({})
    setSubmitError(null)
    setSubmitting(true)
    try {
      const res = await createEarlyLeaveRequest({ work_date: workDate, leave_time: leaveTime, reason })
      onSubmitted?.(res)
      onClose?.()
    } catch (err) {
      const mapped = toMappedError(err)
      setSubmitError(mapped)
      if (mapped.errors && Object.keys(mapped.errors).length > 0) setFieldErrors(mapped.errors)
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
      <div className="att-modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="att-modal__handle" aria-hidden="true" />
        <div className="att-modal__header">
          <h2 id={titleId} className="att-modal__title">
            {t('earlyLeave.formTitle')}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="dialog-panel__close"
            disabled={submitting}
            onClick={onClose}
            aria-label={t('common.close')}
            title={t('common.close')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="att-modal__body">
            {submitError && <ErrorMessage error={submitError} showCode />}

            <p className="att-card__desc">
              {workOutTime ? t('earlyLeave.formHint', { time: workOutTime }) : t('earlyLeave.formHintNoTime')}
            </p>

            <div className="att-form-row-2">
              <FormField label={t('earlyLeave.dateLabel')} htmlFor={dateId} required error={fieldErrors.work_date}>
                <DateInput
                  id={dateId}
                  value={workDate}
                  disabled={submitting}
                  onChange={(e) => setWorkDate(e.target.value)}
                />
              </FormField>

              <FormField label={t('earlyLeave.timeLabel')} htmlFor={timeId} required error={fieldErrors.leave_time}>
                <input
                  id={timeId}
                  type="time"
                  className="att-input"
                  value={leaveTime}
                  disabled={submitting}
                  onChange={(e) => setLeaveTime(e.target.value)}
                />
              </FormField>
            </div>

            <FormField label={t('earlyLeave.reasonLabel')} htmlFor={reasonId} required error={fieldErrors.reason}>
              <textarea
                id={reasonId}
                className="att-textarea"
                value={reason}
                maxLength={1000}
                disabled={submitting}
                placeholder={t('earlyLeave.reasonPlaceholder')}
                onChange={(e) => setReason(e.target.value)}
              />
            </FormField>
          </div>

          <div className="att-modal__footer">
            <button type="submit" className="att-btn att-btn--primary" disabled={submitting}>
              {submitting ? t('earlyLeave.submitting') : t('earlyLeave.submitBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
