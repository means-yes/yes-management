import { useId, useMemo, useState } from 'react'
import { formatDays } from '../../api/leaveQuota.js'
import {
  createLeaveRequest,
  expandDateRange,
  getWeekdayOfDate,
  mapLeaveError,
  parseIsoDate,
} from '../../api/leaves.js'
import { ErrorMessage, StatusBadge } from '../common/index.js'
import './leave-quota.css'

// ช่วงเวลาที่ลา · multi เป็นตัวเลือกบนหน้าจอเท่านั้น และส่งไป Backend เป็น full (ช่วงหลายวัน)
// เต็มวันล็อกวันสิ้นสุดเป็นวันเดียวกับวันเริ่ม ส่วนลาหลายวันเลือกวันสิ้นสุดได้ (ตกลง 11 ธ.ค. 2569)
const PERIOD_OPTIONS = [
  { value: 'hourly', label: 'รายชั่วโมง' },
  { value: 'am', label: 'ครึ่งเช้า' },
  { value: 'pm', label: 'ครึ่งบ่าย' },
  { value: 'full', label: 'เต็มวัน' },
  { value: 'multi', label: 'หลายวัน' },
]

/** "HH:MM" เป็นนาที · คืน null เมื่อรูปแบบไม่ถูกต้อง */
function toMinutes(value) {
  const match = /^(\d{2}):(\d{2})/.exec(value || '')
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

/** ค่าเริ่มต้นของช่วงเวลาลาจากใบเดิม: ใบเต็มวันที่คร่อมหลายวันแสดงเป็น "หลายวัน" */
function initialPeriodOf(values) {
  const p = values?.period || 'full'
  return p === 'full' && values?.end_date && values.end_date !== values.start_date ? 'multi' : p
}

/**
 * ฟอร์มยื่นใบลาใหม่ + กล่องตรวจสอบเงื่อนไขแบบเรียลไทม์ (อ้างอิง mockup leave.html SECTION 2)
 * อ่านกติกาทุกข้อจาก API (leaveTypes, quotas, holidays, teamLeaves) ห้าม hard-code
 */
export default function LeaveRequestForm({
  leaveTypes = [],
  quotas = [],
  holidays = [],
  teamLeaves = [],
  isProbation = false,
  initialValues = null,
  onSubmitted = null,
  quotaYear = null,
  // กติกาเวลาของบริษัทจาก GET /me/leaves meta.leave_time_rules { work_start, work_end, half_day_split, hours_per_day }
  timeRules = null,
}) {
  // ลาครึ่งวันกลับไม่ทัน: ฟอร์มนี้ยื่นเต็มวันแทนใบครึ่งวันเดิม (initialValues.replaces_leave_id)
  const replacesLeaveId = initialValues?.replaces_leave_id ?? null
  const replaceCredit = Number(initialValues?.replace_credit || 0)
  const changeReasonId = useId()
  const [periodChangeReason, setPeriodChangeReason] = useState('')
  const typeId = useId()
  const periodId = useId()
  const startId = useId()
  const endId = useId()
  const reasonId = useId()
  const fileId = useId()
  const startTimeId = useId()
  const endTimeId = useId()

  const defaultTypeId =
    initialValues?.leave_type_id ?? (leaveTypes.length > 0 ? leaveTypes[0].id : '')

  const [leaveTypeId, setLeaveTypeId] = useState(String(defaultTypeId || ''))
  const [period, setPeriod] = useState(() => initialPeriodOf(initialValues))
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')
  const [startDate, setStartDate] = useState(initialValues?.start_date || '')
  const [endDate, setEndDate] = useState(initialValues?.end_date || initialValues?.start_date || '')
  const [reason, setReason] = useState(initialValues?.reason || '')
  const [medicalFile, setMedicalFile] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const [successMsg, setSuccessMsg] = useState('')

  const activeLeaveTypeId = leaveTypeId || (leaveTypes.length > 0 ? String(leaveTypes[0].id) : '')

  const selectedType = useMemo(
    () => leaveTypes.find((lt) => String(lt.id) === String(activeLeaveTypeId)) || null,
    [leaveTypes, activeLeaveTypeId],
  )

  const selectedQuota = useMemo(
    () => quotas.find((q) => String(q.leave_type_id) === String(activeLeaveTypeId)) || null,
    [quotas, activeLeaveTypeId],
  )

  const holidaySet = useMemo(() => new Set(holidays.map((h) => h.date)), [holidays])

  const teamLeaveDates = useMemo(() => {
    const map = new Map()
    for (const item of teamLeaves) {
      if (item.status === 'rejected' || item.status === 'cancelled') continue
      const dates = expandDateRange(item.start_date, item.end_date)
      for (const d of dates) {
        const list = map.get(d) || []
        list.push(item.employee_label || 'เพื่อนร่วมทีม')
        map.set(d, list)
      }
    }
    return map
  }, [teamLeaves])

  // เลือกวันสิ้นสุดได้เฉพาะ "หลายวัน" · ตัวเลือกอื่นเป็นวันเดียวกับวันเริ่มเสมอ
  const effectiveEndDate = period === 'multi' ? endDate || startDate : startDate
  const backendPeriod = period === 'multi' ? 'full' : period

  // ลารายชั่วโมง: ภายในเวลางาน ห่างกันเต็มชั่วโมง และน้อยกว่าชั่วโมงทำงานต่อวัน (Backend ตรวจซ้ำ)
  const hoursPerDay = Number(timeRules?.hours_per_day || 0)
  const hourly = useMemo(() => {
    if (period !== 'hourly') return { hours: 0, error: null }
    if (!timeRules || !hoursPerDay) return { hours: 0, error: 'บริษัทยังไม่ได้ตั้งชั่วโมงทำงานต่อวัน จึงยังลารายชั่วโมงไม่ได้' }
    const from = toMinutes(startTime)
    const to = toMinutes(endTime)
    if (from === null || to === null) return { hours: 0, error: null }
    if (from < toMinutes(timeRules.work_start) || to > toMinutes(timeRules.work_end)) {
      return { hours: 0, error: `เวลาลาต้องอยู่ในเวลางาน ${timeRules.work_start}–${timeRules.work_end} น.` }
    }
    if (to <= from || (to - from) % 60 !== 0) {
      return { hours: 0, error: 'เวลาสิ้นสุดต้องหลังเวลาเริ่ม และห่างกันเป็นจำนวนเต็มชั่วโมง' }
    }
    const hours = (to - from) / 60
    if (hours >= hoursPerDay) {
      return { hours: 0, error: `ลา ${hours} ชั่วโมงเท่ากับเวลางาน 1 วันขึ้นไป กรุณาเลือกเต็มวัน` }
    }
    return { hours, error: null }
  }, [period, timeRules, hoursPerDay, startTime, endTime])

  const validation = useMemo(() => {
    if (!selectedType || !startDate) {
      return {
        ready: false,
        netDays: 0,
        excludedHolidays: 0,
        quotaOk: true,
        overlapOk: true,
        overlapDates: [],
        certRequired: false,
        certOk: true,
        probationBlocked: Boolean(isProbation && selectedType && !selectedType.allow_during_probation),
        dateValid: true,
      }
    }

    if (effectiveEndDate < startDate) {
      return {
        ready: false,
        netDays: 0,
        excludedHolidays: 0,
        quotaOk: true,
        overlapOk: true,
        overlapDates: [],
        certRequired: false,
        certOk: true,
        probationBlocked: Boolean(isProbation && !selectedType.allow_during_probation),
        dateValid: false,
      }
    }

    const rawDates = expandDateRange(startDate, effectiveEndDate)
    let workingDates = []
    let excludedHolidays = 0

    for (const iso of rawDates) {
      const parsed = parseIsoDate(iso)
      if (!parsed) continue
      const dow = getWeekdayOfDate(parsed.year, parsed.month, parsed.day)
      const isWeekend = dow === 0 || dow === 6
      const isCompanyHoliday = holidaySet.has(iso)

      if (selectedType.count_holidays) {
        workingDates.push(iso)
      } else if (isWeekend || isCompanyHoliday) {
        excludedHolidays += 1
      } else {
        workingDates.push(iso)
      }
    }

    let netDays = 0
    if (backendPeriod === 'full') netDays = workingDates.length
    else if (backendPeriod === 'hourly') {
      netDays = workingDates.length > 0 && hourly.hours > 0 ? Math.round((hourly.hours / hoursPerDay) * 1000) / 1000 : 0
    } else netDays = workingDates.length > 0 ? 0.5 : 0

    // ใบครึ่งวันเดิมที่อนุมัติแล้วจะถูกคืนโควตาตอนยื่นแทน จึงบวกกลับก่อนเทียบ
    const remaining = (selectedQuota ? Number(selectedQuota.remaining_days || 0) : 0) + replaceCredit
    // ลาของปีหน้าใช้โควตาปีหน้า (A12) ซึ่งหน้าจอไม่ได้โหลด จึงให้ Backend ตรวจตอนส่ง
    const otherYear = Boolean(quotaYear) && Number(startDate.slice(0, 4)) !== Number(quotaYear)
    // ส่วนที่เกินวันรับค่าจ้างเป็นลาไม่รับค่าจ้าง ได้เมื่อประเภทนี้เปิดให้ (max_days ว่าง หรือมากกว่าวันรับค่าจ้าง)
    // ใช้ allows_unpaid และ max_remaining_days จาก GET /me/leave-quotas (ค่าเดียวกับที่ Backend ตรวจ) ถ้ามี
    // ใบที่ยังรออนุมัติ Backend หักเพิ่มตอนส่ง
    const allowsUnpaid = selectedQuota && 'allows_unpaid' in selectedQuota
      ? selectedQuota.allows_unpaid
      : selectedType.max_days === null || selectedType.max_days > selectedType.paid_days
    const paidDays = Math.min(netDays, Math.max(0, remaining))
    const unpaidDays = Math.round((netDays - paidDays) * 1000) / 1000
    const maxRemaining = selectedQuota && 'max_remaining_days' in selectedQuota
      ? selectedQuota.max_remaining_days
      : selectedType.max_days
    const withinMax = maxRemaining === null || netDays <= Number(maxRemaining) + replaceCredit
    const quotaOk = netDays > 0 && (otherYear || remaining >= netDays || (allowsUnpaid && withinMax))

    const overlapDates = []
    if (!selectedType.allow_team_overlap) {
      for (const iso of workingDates) {
        if (teamLeaveDates.has(iso)) {
          overlapDates.push(iso)
        }
      }
    }
    const overlapOk = overlapDates.length === 0

    const certThreshold = Number(selectedType.require_medical_cert_days || 0)
    const certRequired = certThreshold > 0 && netDays >= certThreshold
    const certOk = !certRequired || Boolean(medicalFile)
    const probationBlocked = Boolean(isProbation && !selectedType.allow_during_probation)

    return {
      ready: true,
      netDays,
      excludedHolidays,
      quotaOk,
      overlapOk,
      overlapDates,
      certRequired,
      certOk,
      probationBlocked,
      dateValid: true,
      otherYear,
      paidDays,
      unpaidDays,
      allowsUnpaid,
    }
  }, [
    backendPeriod,
    hourly,
    hoursPerDay,
    replaceCredit,
    quotaYear,
    selectedType,
    selectedQuota,
    startDate,
    effectiveEndDate,
    holidaySet,
    teamLeaveDates,
    medicalFile,
    isProbation,
  ])

  const canSubmit =
    !submitting &&
    validation.ready &&
    validation.dateValid &&
    validation.netDays > 0 &&
    validation.quotaOk &&
    validation.overlapOk &&
    validation.certOk &&
    !validation.probationBlocked &&
    (period !== 'hourly' || (hourly.hours > 0 && !hourly.error)) &&
    reason.trim().length > 0 &&
    (!replacesLeaveId || periodChangeReason.trim().length > 0)

  function handlePeriodChange(nextPeriod) {
    setPeriod(nextPeriod)
    // ทุกตัวเลือกยกเว้น "หลายวัน" ล็อกวันสิ้นสุดเป็นวันเดียวกับวันเริ่ม
    if (nextPeriod !== 'multi' && startDate) {
      setEndDate(startDate)
    }
    // ลารายชั่วโมงเริ่มที่เวลาเข้างานของบริษัท 1 ชั่วโมง เพื่อให้กรอกต่อได้ทันที
    if (nextPeriod === 'hourly' && timeRules?.work_start && !startTime) {
      const from = toMinutes(timeRules.work_start)
      const pad = (n) => String(n).padStart(2, '0')
      setStartTime(timeRules.work_start)
      setEndTime(`${pad(Math.floor((from + 60) / 60))}:${pad((from + 60) % 60)}`)
    }
  }

  function handleStartDateChange(value) {
    setStartDate(value)
    if (period !== 'multi' || !endDate || endDate < value) {
      setEndDate(value)
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!canSubmit || !selectedType) return

    setSubmitting(true)
    setError(null)
    setSuccessMsg('')

    try {
      let payload
      if (medicalFile) {
        const fd = new FormData()
        fd.append('leave_type_id', String(selectedType.id))
        fd.append('leave_type_name', selectedType.name)
        fd.append('period', backendPeriod)
        fd.append('start_date', startDate)
        fd.append('end_date', effectiveEndDate)
        if (backendPeriod === 'hourly') {
          fd.append('start_time', startTime)
          fd.append('end_time', endTime)
        }
        fd.append('total_days', String(validation.netDays))
        fd.append('reason', reason.trim())
        fd.append('medical_cert', medicalFile)
        if (replacesLeaveId) {
          fd.append('replaces_leave_id', String(replacesLeaveId))
          fd.append('period_change_reason', periodChangeReason.trim())
        }
        payload = fd
      } else {
        payload = {
          leave_type_id: selectedType.id,
          leave_type_name: selectedType.name,
          period: backendPeriod,
          start_date: startDate,
          end_date: effectiveEndDate,
          ...(backendPeriod === 'hourly' ? { start_time: startTime, end_time: endTime } : {}),
          total_days: validation.netDays,
          reason: reason.trim(),
          ...(replacesLeaveId
            ? { replaces_leave_id: replacesLeaveId, period_change_reason: periodChangeReason.trim() }
            : {}),
        }
      }

      const res = await createLeaveRequest(payload)
      setSuccessMsg(res?.message || 'ยื่นคำขอใบลาเรียบร้อยแล้ว')
      setReason('')
      setPeriodChangeReason('')
      setMedicalFile(null)
      if (typeof onSubmitted === 'function') {
        onSubmitted(res?.data || null)
      }
    } catch (err) {
      setError(mapLeaveError(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="card card-stack" aria-label="แบบฟอร์มยื่นใบลาใหม่">
      <div className="lq-section-head">
        <div>
          <h3 className="lq-toolbar__title">ยื่นใบลาใหม่</h3>
          <p className="lq-page-head__sub">
            ระบบคำนวณวันลาสุทธิ ตรวจโควตาคงเหลือ และการลาซ้อนในทีมให้อัตโนมัติตามกติกาบริษัท
          </p>
        </div>
      </div>

      {successMsg && (
        <div className="lq-banner lq-banner--success" role="status">
          <span>{successMsg}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setSuccessMsg('')}
          >
            ปิด
          </button>
        </div>
      )}

      {error && (
        <ErrorMessage
          title="ไม่สามารถยื่นคำขอใบลาได้"
          error={error}
          showCode
          onDismiss={() => setError(null)}
        />
      )}

      {replacesLeaveId && (
        <div className="lq-banner lq-banner--warning" role="note">
          ยื่นเต็มวันแทนใบลา{initialValues?.original_period === 'am' ? 'ครึ่งเช้า' : 'ครึ่งบ่าย'}เดิม · เมื่อส่ง ระบบจะยกเลิกใบครึ่งวันเดิมให้
          {replaceCredit > 0 ? ` และคืนโควตา ${formatDays(replaceCredit)} วันที่หักไปแล้ว` : ''}
        </div>
      )}

      <form className="lq-form" onSubmit={handleSubmit} noValidate>
        <div className="lq-form-grid">
          <div className="lq-field">
            <label htmlFor={typeId} className="lq-field__label">
              ประเภทการลา <span className="lq-req">*</span>
            </label>
            <select
              id={typeId}
              className="input-control lq-touch-input"
              value={activeLeaveTypeId}
              onChange={(e) => setLeaveTypeId(e.target.value)}
              disabled={submitting || leaveTypes.length === 0}
            >
              {leaveTypes.map((lt) => (
                <option key={lt.id} value={String(lt.id)}>
                  {lt.name}
                </option>
              ))}
            </select>
          </div>

          <div className="lq-field">
            <label htmlFor={periodId} className="lq-field__label">
              ช่วงเวลาที่ลา <span className="lq-req">*</span>
            </label>
            <select
              id={periodId}
              className="input-control lq-touch-input"
              value={period}
              onChange={(e) => handlePeriodChange(e.target.value)}
              disabled={submitting || Boolean(replacesLeaveId)}
            >
              {PERIOD_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="lq-field">
            <label htmlFor={startId} className="lq-field__label">
              วันที่เริ่มลา <span className="lq-req">*</span>
            </label>
            <input
              id={startId}
              type="date"
              className="input-control lq-touch-input"
              value={startDate}
              onChange={(e) => handleStartDateChange(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div className="lq-field">
            <label htmlFor={endId} className="lq-field__label">
              วันที่สิ้นสุด <span className="lq-req">*</span>
            </label>
            <input
              id={endId}
              type="date"
              className="input-control lq-touch-input"
              value={effectiveEndDate}
              min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)}
              disabled={submitting || period !== 'multi'}
              required
            />
            {period !== 'multi' && (
              <span className="lq-field__hint">
                {period === 'full' ? 'ลาเต็มวัน 1 วัน' : 'ลาไม่ถึงวัน'} วันสิ้นสุดเป็นวันเดียวกับวันที่เริ่มลา · ลาหลายวันติดกันให้เลือก "หลายวัน"
              </span>
            )}
          </div>

          {period === 'hourly' && (
            <>
              <div className="lq-field">
                <label htmlFor={startTimeId} className="lq-field__label">
                  เวลาเริ่มลา <span className="lq-req">*</span>
                </label>
                <input
                  id={startTimeId}
                  type="time"
                  className="input-control lq-touch-input"
                  value={startTime}
                  min={timeRules?.work_start}
                  max={timeRules?.work_end}
                  onChange={(e) => setStartTime(e.target.value)}
                  disabled={submitting || !hoursPerDay}
                  required
                />
              </div>
              <div className="lq-field">
                <label htmlFor={endTimeId} className="lq-field__label">
                  เวลาสิ้นสุด <span className="lq-req">*</span>
                </label>
                <input
                  id={endTimeId}
                  type="time"
                  className="input-control lq-touch-input"
                  value={endTime}
                  min={startTime || timeRules?.work_start}
                  max={timeRules?.work_end}
                  onChange={(e) => setEndTime(e.target.value)}
                  disabled={submitting || !hoursPerDay}
                  required
                />
                <span className="lq-field__hint">
                  {hourly.error
                    ? hourly.error
                    : timeRules
                      ? `ระบุเป็นรายชั่วโมง ภายใน ${timeRules.work_start}–${timeRules.work_end} น. · ${hoursPerDay} ชั่วโมง = 1 วัน${hourly.hours ? ` · ลา ${hourly.hours} ชั่วโมง` : ''}`
                      : 'กำลังโหลดเวลางานของบริษัท...'}
                </span>
              </div>
            </>
          )}

          <div className="lq-field lq-field--full">
            <label htmlFor={reasonId} className="lq-field__label">
              เหตุผลการลา <span className="lq-req">*</span>
            </label>
            <textarea
              id={reasonId}
              className="input-control lq-textarea"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="กรุณาระบุเหตุผลการลาให้ชัดเจน..."
              disabled={submitting}
              required
            />
          </div>

          {replacesLeaveId && (
            <div className="lq-field lq-field--full">
              <label htmlFor={changeReasonId} className="lq-field__label">
                เหตุผลที่เปลี่ยนจากลาครึ่งวันเป็นเต็มวัน <span className="lq-req">*</span>
              </label>
              <textarea
                id={changeReasonId}
                className="input-control lq-textarea"
                rows={2}
                value={periodChangeReason}
                onChange={(e) => setPeriodChangeReason(e.target.value)}
                placeholder="เช่น อาการป่วยไม่ดีขึ้น กลับมาทำงานช่วงบ่ายไม่ทัน"
                disabled={submitting}
                required
              />
            </div>
          )}

          <div className="lq-field lq-field--full">
            <label htmlFor={fileId} className="lq-field__label">
              แนบใบรับรองแพทย์ (PDF, JPG, PNG){' '}
              {validation.certRequired && <span className="lq-req">* บังคับแนบ</span>}
            </label>
            <input
              id={fileId}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              className="input-control lq-file-input"
              onChange={(e) => setMedicalFile(e.target.files?.[0] || null)}
              disabled={submitting}
            />
            {selectedType && selectedType.require_medical_cert_days > 0 && (
              <span className="lq-field__hint">
                ประเภท {selectedType.name} บังคับแนบใบรับรองแพทย์เมื่อลาติดกันตั้งแต่{' '}
                {selectedType.require_medical_cert_days} วันขึ้นไป
              </span>
            )}
          </div>
        </div>

        {/* Validation Status Box */}
        <div className="lq-val-box" aria-live="polite">
          <div className="lq-val-row">
            <span>จำนวนวันลาสุทธิ</span>
            <strong>
              {validation.ready ? `${formatDays(validation.netDays)} วัน` : 'กรุณาเลือกวันที่ลา'}
              {validation.excludedHolidays > 0 &&
                ` (หักวันหยุด ${validation.excludedHolidays} วัน)`}
            </strong>
          </div>

          {!validation.dateValid && (
            <div className="lq-val-row">
              <span>ความถูกต้องของช่วงวันที่</span>
              <StatusBadge variant="danger" label="วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มลา" />
            </div>
          )}

          {validation.probationBlocked && (
            <div className="lq-val-row">
              <span>สิทธิ์ช่วงทดลองงาน</span>
              <StatusBadge variant="danger" label="ยังไม่สามารถใช้สิทธิ์ประเภทนี้ระหว่างทดลองงาน" />
            </div>
          )}

          {validation.ready && validation.dateValid && (
            <>
              <div className="lq-val-row">
                <span>
                  {validation.otherYear
                    ? `โควตาปี ${startDate.slice(0, 4)} (${selectedType?.name || '-'}): ระบบตรวจตอนส่งคำขอ`
                    : `วันรับค่าจ้างคงเหลือ (${selectedType?.name || '-'}): ${
                        selectedQuota ? `${formatDays(Number(selectedQuota.remaining_days || 0) + replaceCredit)} วัน` : '0 วัน'
                      }`}
                </span>
                <StatusBadge
                  variant={validation.quotaOk ? (validation.unpaidDays > 0 && !validation.otherYear ? 'warning' : 'success') : 'danger'}
                  label={
                    !validation.quotaOk
                      ? 'โควตาไม่เพียงพอ'
                      : validation.unpaidDays > 0 && !validation.otherYear
                        ? 'เกินวันรับค่าจ้าง'
                        : 'โควตาเพียงพอ'
                  }
                />
              </div>

              {!validation.otherYear && validation.netDays > 0 && (
                <div className="lq-val-row">
                  <span>
                    รับค่าจ้าง {formatDays(validation.paidDays)} วัน · ไม่รับค่าจ้าง {formatDays(validation.unpaidDays)} วัน
                  </span>
                  <span className="lq-field__hint">
                    {selectedType?.max_days === null
                      ? 'ลาไม่รับค่าจ้างได้ไม่จำกัด'
                      : validation.allowsUnpaid
                        ? `ลาได้สูงสุด ${formatDays(selectedType.max_days)} วัน/ปี · ลาได้อีกรวม ${formatDays(selectedQuota?.max_remaining_days ?? selectedType.max_days)} วัน`
                        : 'ประเภทนี้ไม่มีลาไม่รับค่าจ้าง'}
                  </span>
                </div>
              )}

              <div className="lq-val-row">
                <span>การลาซ้อนในทีม</span>
                <StatusBadge
                  variant={validation.overlapOk ? 'success' : 'danger'}
                  label={
                    validation.overlapOk
                      ? 'ไม่พบการลาซ้อนในทีม'
                      : `ซ้อนกับเพื่อนร่วมทีม (${validation.overlapDates.length} วัน)`
                  }
                />
              </div>

              {validation.certRequired && (
                <div className="lq-val-row">
                  <span>เอกสารใบรับรองแพทย์</span>
                  <StatusBadge
                    variant={validation.certOk ? 'success' : 'warning'}
                    label={validation.certOk ? 'แนบไฟล์เรียบร้อยแล้ว' : 'กรุณาแนบไฟล์ใบรับรองแพทย์'}
                  />
                </div>
              )}
            </>
          )}
        </div>

        <div className="lq-form-actions">
          <button
            type="submit"
            className="btn btn-primary lq-touch-btn"
            disabled={!canSubmit}
          >
            {submitting ? 'กำลังส่งคำขอ...' : 'ส่งคำขอใบลา'}
          </button>
        </div>
      </form>
    </section>
  )
}
