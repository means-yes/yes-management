import { useEffect, useId, useRef, useState } from 'react'
import { createTimeCorrection, formatThaiDate, toMappedError } from '../../api/attendance.js'
import { ErrorMessage, FormField } from '../common/index.js'

const REASON_CATEGORIES = [
  { value: 'forgot_checkin', label: 'ลืมบันทึก Check-in / Check-out' },
  { value: 'wrong_time', label: 'เวลาในระบบไม่ถูกต้อง' },
  { value: 'wifi_gps_issue', label: 'ระบบ Wi-Fi หรือ GPS ขัดข้อง' },
  { value: 'offsite_work', label: 'ออกปฏิบัติงานนอกสถานที่' },
  { value: 'other', label: 'อื่น ๆ' },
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
    if (!workDate) nextErrors.work_date = 'กรุณาระบุวันที่ที่ต้องการแก้ไข'
    if (!requestedIn) nextErrors.requested_in_time = 'กรุณาระบุเวลาเข้างานที่ถูกต้อง'
    if (!reasonCategory) nextErrors.reason_category = 'กรุณาเลือกเหตุผลหลัก'
    if (!reasonDetail.trim()) nextErrors.reason_detail = 'กรุณาระบุรายละเอียดเพิ่มเติม'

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
            ยื่นคำขอแก้ไขเวลา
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

            <FormField
              label="วันที่ที่ต้องการแก้ไข"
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

            <div className="att-readonly-box" aria-label="เวลาเดิมในระบบ">
              <span>
                <strong>วันที่อ้างอิง:</strong> {workDate ? formatThaiDate(workDate) : 'ยังไม่ได้เลือก'}
              </span>
              <span>
                <strong>เวลาเข้าเดิม:</strong> {record?.check_in_at ? `${record.check_in_at} น.` : 'ไม่มีข้อมูล'}
              </span>
              <span>
                <strong>เวลาออกเดิม:</strong> {record?.check_out_at ? `${record.check_out_at} น.` : 'ไม่มีข้อมูล'}
              </span>
            </div>

            <div className="att-form-row-2">
              <FormField
                label="เวลาเข้าที่ถูกต้อง"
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
                label="เวลาออกที่ถูกต้อง (ไม่บังคับ)"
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
              label="เหตุผลหลัก"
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
              label="รายละเอียดเพิ่มเติม"
              htmlFor={detailId}
              required
              error={fieldErrors.reason_detail}
            >
              <textarea
                id={detailId}
                className="att-textarea"
                value={reasonDetail}
                disabled={submitting}
                placeholder="กรุณาระบุสาเหตุและรายละเอียดประกอบการพิจารณา"
                onChange={(e) => setReasonDetail(e.target.value)}
              />
            </FormField>

            <div className="att-banner att-banner--warning">
              <span>
                คำขอแก้ไขเวลานี้จะถูกส่งไปยัง <strong>Super admin (CEO)</strong> เพื่อพิจารณาอนุมัติ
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
              {submitting ? 'กำลังส่งคำขอ...' : 'ส่งคำขอแก้ไขเวลา'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
