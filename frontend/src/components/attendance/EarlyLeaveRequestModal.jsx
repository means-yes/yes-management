import { useEffect, useId, useRef, useState } from 'react'
import { evidenceErrorKey, toMappedError } from '../../api/attendance.js'
import { createEarlyLeaveRequest, editEarlyLeaveRequest } from '../../api/earlyLeave.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { DateInput, FormField } from '../common/index.js'
import '../leave/leave-quota.css'

/**
 * ฟอร์มยื่นคำขอออกก่อนเวลา (16 ธ.ค. 2569) · ยื่นล่วงหน้าหรือย้อนหลังได้
 * workOutTime ใช้แสดงคำแนะนำเท่านั้น Backend ตรวจว่าเวลาที่ขอต้องก่อนเวลาเลิกงานของบริษัทเสมอ
 * ส่ง request มาเมื่อแก้คำขอเดิม (25 ธ.ค. 2569): วันที่แก้ไม่ได้ · รูปประกอบไม่บังคับทั้งตอนยื่นและตอนแก้
 * onError(error): ให้หน้าที่ใช้แสดง Toast · ข้อความของแต่ละช่องยังอยู่ใต้ช่อง
 */
export default function EarlyLeaveRequestModal({ open, request = null, defaultDate, workOutTime, onClose, onSubmitted, onError }) {
  const { t } = useLang()
  const titleId = useId()
  const dateId = useId()
  const timeId = useId()
  const reasonId = useId()
  const evidenceId = useId()

  const closeBtnRef = useRef(null)
  const previousFocusRef = useRef(null)

  const isEdit = Boolean(request)
  const currentFile = request?.attachments?.[0]?.name || ''

  const [workDate, setWorkDate] = useState(request?.work_date || defaultDate || '')
  const [leaveTime, setLeaveTime] = useState(request?.leave_time || '')
  const [reason, setReason] = useState(request?.reason || '')
  const [evidence, setEvidence] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})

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

  // ไฟล์ที่ไม่ผ่านถูกล้างออกจากช่อง ชื่อไฟล์บนหน้าจอจึงตรงกับไฟล์ที่จะส่งเสมอ
  function handleEvidenceChange(event) {
    const file = event.target.files?.[0] || null
    const errorKey = evidenceErrorKey(file)
    if (errorKey) event.target.value = ''
    setEvidence(errorKey ? null : file)
    setFieldErrors((prev) => {
      const next = { ...prev }
      delete next.evidence
      return errorKey ? { ...next, evidence: t(errorKey) } : next
    })
  }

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
    setSubmitting(true)
    try {
      const form = { leave_time: leaveTime, reason, evidence }
      const res = isEdit
        ? await editEarlyLeaveRequest(request.id, form)
        : await createEarlyLeaveRequest({ ...form, work_date: workDate })
      onSubmitted?.(res)
      onClose?.()
    } catch (err) {
      const mapped = toMappedError(err)
      if (mapped.errors && Object.keys(mapped.errors).length > 0) setFieldErrors(mapped.errors)
      onError?.(mapped)
    } finally {
      setSubmitting(false)
    }
  }

  let submitLabel = submitting ? t('earlyLeave.submitting') : t('earlyLeave.submitBtn')
  if (isEdit) submitLabel = submitting ? t('requestEdit.saving') : t('requestEdit.save')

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
            {isEdit ? t('earlyLeave.editTitle') : t('earlyLeave.formTitle')}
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
            <p className="att-card__desc">
              {workOutTime ? t('earlyLeave.formHint', { time: workOutTime }) : t('earlyLeave.formHintNoTime')}
            </p>

            <div className="att-form-row-2">
              <FormField label={t('earlyLeave.dateLabel')} htmlFor={dateId} required error={fieldErrors.work_date}>
                <DateInput
                  id={dateId}
                  value={workDate}
                  disabled={isEdit || submitting}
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

            <FormField
              label={t('requestEdit.imageLabel')}
              htmlFor={evidenceId}
              helperText={t(currentFile ? 'requestEdit.imageReplaceHint' : 'requestEdit.imageOptionalHint')}
              error={fieldErrors.evidence}
            >
              <input
                id={evidenceId}
                type="file"
                accept=".jpg,.jpeg,.png"
                className="input-control lq-file-input"
                disabled={submitting}
                onChange={handleEvidenceChange}
              />
              {currentFile && <p className="form-field__helper">{t('requestEdit.currentFile', { name: currentFile })}</p>}
            </FormField>
          </div>

          <div className="att-modal__footer">
            <button type="submit" className="att-btn att-btn--primary" disabled={submitting}>
              {submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
