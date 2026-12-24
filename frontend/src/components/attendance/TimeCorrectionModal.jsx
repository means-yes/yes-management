import { SelectDropdown } from '../common/index.js'
import { useEffect, useId, useRef, useState } from 'react'
import { createTimeCorrection, toMappedError } from '../../api/attendance.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { DateInput, ErrorMessage, FormField } from '../common/index.js'

// ชื่อเหตุผลอ่านจาก i18n timeCorrection.reasons.<value> · ส่งเฉพาะรหัสไป Backend
const REASON_CATEGORIES = ['forgot_checkin', 'wrong_time', 'wifi_gps_issue', 'offsite_work', 'other']
const ALLOWED_ATTACHMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024

export default function TimeCorrectionModal({ open, record, defaultDate, onClose, onSubmitted }) {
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
  const fileInputRef = useRef(null)

  const [workDate, setWorkDate] = useState(record?.work_date || defaultDate || '')
  const [requestedIn, setRequestedIn] = useState(record?.check_in_at || '')
  const [requestedOut, setRequestedOut] = useState(record?.check_out_at || '')
  const [reasonCategory, setReasonCategory] = useState('forgot_checkin')
  const [reasonDetail, setReasonDetail] = useState('')
  const [attachmentFile, setAttachmentFile] = useState(null)
  const [attachmentPreview, setAttachmentPreview] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [submitError, setSubmitError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  useBodyScrollLock(open)

  useEffect(() => {
    return () => {
      if (attachmentPreview) URL.revokeObjectURL(attachmentPreview)
    }
  }, [attachmentPreview])

  function handleAttachmentChange(event) {
    const file = event.target.files?.[0] || null
    if (!file) return
    if (!ALLOWED_ATTACHMENT_TYPES.includes(file.type)) {
      setFieldErrors((prev) => ({ ...prev, attachment: t('timeCorrection.errAttachmentType') }))
      event.target.value = ''
      return
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setFieldErrors((prev) => ({ ...prev, attachment: t('timeCorrection.errAttachmentSize') }))
      event.target.value = ''
      return
    }
    if (attachmentPreview) URL.revokeObjectURL(attachmentPreview)
    setAttachmentFile(file)
    setAttachmentPreview(URL.createObjectURL(file))
    setFieldErrors((prev) => {
      const next = { ...prev }
      delete next.attachment
      return next
    })
  }

  function handleRemoveAttachment() {
    if (attachmentPreview) URL.revokeObjectURL(attachmentPreview)
    setAttachmentFile(null)
    setAttachmentPreview('')
    if (fileInputRef.current) fileInputRef.current.value = ''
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

  const isLockedDate = Boolean(record?.work_date)

  async function handleSubmit(event) {
    event.preventDefault()
    const nextErrors = {}
    if (!workDate) nextErrors.work_date = t('timeCorrection.errDate')
    if (!requestedIn) nextErrors.requested_in_time = t('timeCorrection.errIn')
    if (!reasonCategory) nextErrors.reason_category = t('timeCorrection.errCat')
    if (!reasonDetail.trim()) nextErrors.reason_detail = t('timeCorrection.errDetail')

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors)
      return
    }

    setFieldErrors({})
    setSubmitError(null)
    setSubmitting(true)
    try {
      const res = await createTimeCorrection({
        attendance_id: record?.id ?? null,
        work_date: workDate,
        requested_in_time: requestedIn,
        requested_out_time: requestedOut || null,
        reason_category: reasonCategory,
        reason_detail: reasonDetail.trim(),
        attachment: attachmentFile || null,
      })
      onSubmitted?.(res)
      onClose?.()
    } catch (err) {
      const mapped = toMappedError(err)
      setSubmitError(mapped)
      if (mapped.errors && Object.keys(mapped.errors).length > 0) {
        setFieldErrors(mapped.errors)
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
        className="att-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="att-modal__handle" aria-hidden="true" />
        <div className="att-modal__header">
          <h2 id={titleId} className="att-modal__title">
            {t('timeCorrection.title')}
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
            {submitError && <ErrorMessage error={submitError} showCode />}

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
                <strong>{t('timeCorrection.origIn')}</strong> {record?.check_in_at || t('timeCorrection.noData')}
              </span>
              <span>
                <strong>{t('timeCorrection.origOut')}</strong> {record?.check_out_at || t('timeCorrection.noData')}
              </span>
            </div>

            <div className="att-form-row-2">
              <FormField
                label={t('timeCorrection.newInLabel')}
                htmlFor={inTimeId}
                required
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
              label={t('timeCorrection.attachmentLabel')}
              htmlFor={attachmentId}
              helper={t('timeCorrection.attachmentHint')}
              error={fieldErrors.attachment}
            >
              <input
                ref={fileInputRef}
                id={attachmentId}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="att-input"
                disabled={submitting}
                onChange={handleAttachmentChange}
              />
              {attachmentPreview && (
                <div className="att-attach-preview">
                  <img
                    src={attachmentPreview}
                    alt={t('timeCorrection.attachmentPreviewAlt')}
                    className="att-attach-preview__img"
                  />
                  <button
                    type="button"
                    className="att-btn att-btn--danger att-btn--sm"
                    disabled={submitting}
                    onClick={handleRemoveAttachment}
                  >
                    {t('timeCorrection.attachmentRemove')}
                  </button>
                </div>
              )}
            </FormField>
          </div>

          <div className="att-modal__footer">
            <button type="submit" className="att-btn att-btn--primary" disabled={submitting}>
              {submitting ? t('timeCorrection.submittingBtn') : t('timeCorrection.submitBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
