import { SelectDropdown } from '../common/index.js'
import { useEffect, useId, useRef, useState } from 'react'
import { createTimeCorrection, editTimeCorrection, evidenceErrorKey, toMappedError } from '../../api/attendance.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { DateInput, FormField } from '../common/index.js'
import '../leave/leave-quota.css'

// ชื่อเหตุผลอ่านจาก i18n timeCorrection.reasons.<value> · ส่งเฉพาะรหัสไป Backend
const REASON_CATEGORIES = ['forgot_checkin', 'wrong_time', 'wifi_gps_issue', 'offsite_work', 'other']

/**
 * ฟอร์มยื่นคำขอแก้เวลา · ส่ง correction มาเมื่อแก้คำขอเดิม (25 ธ.ค. 2569): วันที่แก้ไม่ได้ และรูปไม่บังคับ
 * ช่องเวลาที่คำขอเดิมไม่ได้ขอแก้จะว่างไว้ ไม่เติมเวลาเดิมในระบบให้
 * onError(error): ให้หน้าที่ใช้แสดง Toast · ข้อความของแต่ละช่องยังอยู่ใต้ช่อง
 */
export default function TimeCorrectionModal({ open, record, correction = null, defaultDate, onClose, onSubmitted, onError }) {
  const { t } = useLang()
  const titleId = useId()
  const dateInputId = useId()
  const inTimeId = useId()
  const outTimeId = useId()
  const categoryId = useId()
  const detailId = useId()
  const attachmentId = useId()

  const closeBtnRef = useRef(null)
  const previousFocusRef = useRef(null)

  const isEdit = Boolean(correction)
  const originalIn = isEdit ? correction.original_in_time : record?.check_in_at
  const originalOut = isEdit ? correction.original_out_time : record?.check_out_at
  const currentFile = correction?.attachments?.[0]?.name || ''
  // คำขอเดิมที่ขอแก้เฉพาะเวลาออกไม่ต้องกรอกเวลาเข้า (Backend ตรวจว่าต้องมีอย่างน้อย 1 ช่อง)
  const inRequired = !isEdit || Boolean(correction.requested_in_time)

  const [workDate, setWorkDate] = useState(correction?.work_date || record?.work_date || defaultDate || '')
  const [requestedIn, setRequestedIn] = useState((isEdit ? correction.requested_in_time : record?.check_in_at) || '')
  const [requestedOut, setRequestedOut] = useState((isEdit ? correction.requested_out_time : record?.check_out_at) || '')
  const [reasonCategory, setReasonCategory] = useState(correction?.reason_category || 'forgot_checkin')
  const [reasonDetail, setReasonDetail] = useState(correction?.reason_detail || '')
  const [attachmentFile, setAttachmentFile] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)

  useBodyScrollLock(open)

  // ไฟล์ที่ไม่ผ่านถูกล้างออกจากช่อง ชื่อไฟล์บนหน้าจอจึงตรงกับไฟล์ที่จะส่งเสมอ
  function handleAttachmentChange(event) {
    const file = event.target.files?.[0] || null
    const errorKey = evidenceErrorKey(file)
    if (errorKey) event.target.value = ''
    setAttachmentFile(errorKey ? null : file)
    setFieldErrors((prev) => {
      const next = { ...prev }
      delete next.attachment
      return errorKey ? { ...next, attachment: t(errorKey) } : next
    })
  }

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

  if (!open) return null

  const isLockedDate = isEdit || Boolean(record?.work_date)

  async function handleSubmit(event) {
    event.preventDefault()
    const nextErrors = {}
    if (!workDate) nextErrors.work_date = t('timeCorrection.errDate')
    if (inRequired && !requestedIn) nextErrors.requested_in_time = t('timeCorrection.errIn')
    if (!reasonCategory) nextErrors.reason_category = t('timeCorrection.errCat')
    if (!reasonDetail.trim()) nextErrors.reason_detail = t('timeCorrection.errDetail')
    if (!isEdit && !attachmentFile) nextErrors.attachment = t('timeCorrection.errAttachmentRequired')

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors)
      return
    }

    setFieldErrors({})
    setSubmitting(true)
    try {
      const form = {
        requested_in_time: requestedIn || null,
        requested_out_time: requestedOut || null,
        reason_category: reasonCategory,
        reason_detail: reasonDetail.trim(),
        attachment: attachmentFile || null,
      }
      const res = isEdit
        ? await editTimeCorrection(correction.id, form)
        : await createTimeCorrection({ ...form, attendance_id: record?.id ?? null, work_date: workDate })
      onSubmitted?.(res)
      onClose?.()
    } catch (err) {
      const mapped = toMappedError(err)
      if (mapped.errors && Object.keys(mapped.errors).length > 0) {
        setFieldErrors(mapped.errors)
      }
      onError?.(mapped)
    } finally {
      setSubmitting(false)
    }
  }

  let attachmentHint = t('timeCorrection.attachmentHint')
  if (isEdit) attachmentHint = t(currentFile ? 'requestEdit.imageReplaceHint' : 'requestEdit.imageOptionalHint')

  let submitLabel = submitting ? t('timeCorrection.submittingBtn') : t('timeCorrection.submitBtn')
  if (isEdit) submitLabel = submitting ? t('requestEdit.saving') : t('requestEdit.save')

  return (
    <div
      className="att-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose?.()
      }}
    >
      <div
        className="att-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="att-modal__handle" aria-hidden="true" />
        <div className="att-modal__header">
          <h2 id={titleId} className="att-modal__title">
            {isEdit ? t('timeCorrection.editTitle') : t('timeCorrection.title')}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="dialog-panel__close"
            disabled={submitting}
            onClick={onClose}
            aria-label={t('common.cancel')}
            title={t('common.cancel')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="att-modal__body">
            <FormField
              label={t('timeCorrection.dateLabel')}
              htmlFor={dateInputId}
              required
              error={fieldErrors.work_date}
            >
              <DateInput
                id={dateInputId}
                value={workDate}
                disabled={isLockedDate || submitting}
                onChange={(e) => setWorkDate(e.target.value)}
              />
            </FormField>

            <div className="att-readonly-box" aria-label={t('timeCorrection.originalBoxAria')}>
              <span>
                <strong>{t('timeCorrection.refDate')}</strong> {workDate ? formatDate(workDate) : t('timeCorrection.notSelected')}
              </span>
              <span>
                <strong>{t('timeCorrection.origIn')}</strong> {originalIn || t('timeCorrection.noData')}
              </span>
              <span>
                <strong>{t('timeCorrection.origOut')}</strong> {originalOut || t('timeCorrection.noData')}
              </span>
            </div>

            <div className="att-form-row-2">
              <FormField
                label={t('timeCorrection.newInLabel')}
                htmlFor={inTimeId}
                required={inRequired}
                error={fieldErrors.requested_in_time}
              >
                <input
                  id={inTimeId}
                  type="time"
                  className="att-input"
                  value={requestedIn}
                  disabled={submitting}
                  onChange={(e) => setRequestedIn(e.target.value)}
                />
              </FormField>

              <FormField
                label={t('timeCorrection.newOutLabel')}
                htmlFor={outTimeId}
                error={fieldErrors.requested_out_time}
              >
                <input
                  id={outTimeId}
                  type="time"
                  className="att-input"
                  value={requestedOut}
                  disabled={submitting}
                  onChange={(e) => setRequestedOut(e.target.value)}
                />
              </FormField>
            </div>

            <FormField
              label={t('timeCorrection.reasonCatLabel')}
              htmlFor={categoryId}
              required
              error={fieldErrors.reason_category}
            >
              <SelectDropdown
                id={categoryId}
                className="att-select"
                value={reasonCategory}
                disabled={submitting}
                onChange={(e) => setReasonCategory(e.target.value)}
              >
                {REASON_CATEGORIES.map((value) => (
                  <option key={value} value={value}>
                    {t(`timeCorrection.reasons.${value}`)}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>

            <FormField
              label={t('timeCorrection.detailLabel')}
              htmlFor={detailId}
              required
              error={fieldErrors.reason_detail}
            >
              <textarea
                id={detailId}
                className="att-textarea"
                value={reasonDetail}
                disabled={submitting}
                placeholder={t('timeCorrection.detailPlaceholder')}
                onChange={(e) => setReasonDetail(e.target.value)}
              />
            </FormField>

            <FormField
              label={isEdit ? t('requestEdit.imageLabel') : t('timeCorrection.attachmentLabel')}
              htmlFor={attachmentId}
              required={!isEdit}
              helperText={attachmentHint}
              error={fieldErrors.attachment}
            >
              {/* ช่องแนบไฟล์แบบเดียวกับฟอร์มยื่นใบลา (ผู้ใช้สั่ง 24 ธ.ค. 2569) */}
              <input
                id={attachmentId}
                type="file"
                accept=".jpg,.jpeg,.png"
                className="input-control lq-file-input"
                disabled={submitting}
                onChange={handleAttachmentChange}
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
