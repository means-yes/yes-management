import { useEffect, useId, useRef, useState } from 'react'
import { createTimeCorrection, toMappedError } from '../../api/attendance.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { ErrorMessage, FormField } from '../common/index.js'

const REASON_CATEGORIES = [
  { value: 'forgot_checkin', label: 'Forgot to Check-in / Check-out' },
  { value: 'wrong_time', label: 'Incorrect recorded time' },
  { value: 'wifi_gps_issue', label: 'Wi-Fi or GPS signal issue' },
  { value: 'offsite_work', label: 'Off-site work' },
  { value: 'other', label: 'Other' },
]

export default function TimeCorrectionModal({ open, record, defaultDate, onClose, onSubmitted }) {
  const titleId = useId()
  const dateInputId = useId()
  const inTimeId = useId()
  const outTimeId = useId()
  const categoryId = useId()
  const detailId = useId()

  const closeBtnRef = useRef(null)
  const previousFocusRef = useRef(null)

  const [workDate, setWorkDate] = useState(record?.work_date || defaultDate || '')
  const [requestedIn, setRequestedIn] = useState(record?.check_in_at || '')
  const [requestedOut, setRequestedOut] = useState(record?.check_out_at || '')
  const [reasonCategory, setReasonCategory] = useState('forgot_checkin')
  const [reasonDetail, setReasonDetail] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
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

  if (!open) return null

  const isLockedDate = Boolean(record?.work_date)

  async function handleSubmit(event) {
    event.preventDefault()
    const nextErrors = {}
    if (!workDate) nextErrors.work_date = 'Please select a date.'
    if (!requestedIn) nextErrors.requested_in_time = 'Please enter the correct check-in time.'
    if (!reasonCategory) nextErrors.reason_category = 'Please select a reason.'
    if (!reasonDetail.trim()) nextErrors.reason_detail = 'Please provide additional details.'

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
            Request Time Correction
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="att-btn att-btn--secondary att-btn--sm"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close modal"
          >
            Close
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="att-modal__body">
            {submitError && <ErrorMessage error={submitError} showCode />}

            <FormField
              label="Date"
              htmlFor={dateInputId}
              required
              error={fieldErrors.work_date}
            >
              <input
                id={dateInputId}
                type="date"
                className="att-input"
                value={workDate}
                disabled={isLockedDate || submitting}
                onChange={(e) => setWorkDate(e.target.value)}
              />
            </FormField>

            <div className="att-readonly-box" aria-label="Original recorded time">
              <span>
                <strong>Reference Date:</strong> {workDate ? formatDate(workDate) : 'Not selected'}
              </span>
              <span>
                <strong>Original Check-in:</strong> {record?.check_in_at || 'No record'}
              </span>
              <span>
                <strong>Original Check-out:</strong> {record?.check_out_at || 'No record'}
              </span>
            </div>

            <div className="att-form-row-2">
              <FormField
                label="Correct Check-in Time"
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
                label="Correct Check-out Time"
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
              label="Primary Reason"
              htmlFor={categoryId}
              required
              error={fieldErrors.reason_category}
            >
              <select
                id={categoryId}
                className="att-select"
                value={reasonCategory}
                disabled={submitting}
                onChange={(e) => setReasonCategory(e.target.value)}
              >
                {REASON_CATEGORIES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField
              label="Details"
              htmlFor={detailId}
              required
              error={fieldErrors.reason_detail}
            >
              <textarea
                id={detailId}
                className="att-textarea"
                value={reasonDetail}
                disabled={submitting}
                placeholder="Provide details to support your time correction request"
                onChange={(e) => setReasonDetail(e.target.value)}
              />
            </FormField>

            <div className="att-banner att-banner--warning">
              <span>
                This request will be sent to <strong>Super Admin (CEO)</strong> for approval.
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
              Cancel
            </button>
            <button type="submit" className="att-btn att-btn--primary" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit Request'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
