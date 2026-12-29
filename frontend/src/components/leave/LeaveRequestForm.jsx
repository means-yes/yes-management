import { MultiFilePicker, SelectDropdown } from '../common/index.js'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { formatDays } from '../../api/leaveQuota.js'
import {
  createLeaveRequest,
  expandDateRange,
  getWeekdayOfDate,
  mapLeaveError,
  parseIsoDate,
} from '../../api/leaves.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import {
  getLeaveTypeDisplayName,
  isUnlimitedLeaveMax,
  isUnpaidLeaveType,
} from '../../utils/leaveTypeDisplay.js'
import { DateInput, StatusBadge } from '../common/index.js'
import './leave-quota.css'

// ช่วงเวลาที่ลา · multi เป็นตัวเลือกบนหน้าจอเท่านั้น และส่งไป Backend เป็น full (ช่วงหลายวัน)
// เต็มวันล็อกวันสิ้นสุดเป็นวันเดียวกับวันเริ่ม ส่วนลาหลายวันเลือกวันสิ้นสุดได้ (ตกลง 11 ธ.ค. 2569)
// ชื่อแสดงอ่านจาก i18n leave.period.<value>Opt (ไม่มีวงเล็บต่อท้าย)
const PERIOD_OPTIONS = ['hourly', 'am', 'pm', 'full', 'multi']

/** ตรวจสอบว่าประเภทลานี้คือลาคลอดบุตรหรือไม่ */
function isMaternityLeaveType(lt) {
  const code = String(lt?.code || '').trim().toLowerCase()
  const name = String(lt?.name || '').trim().toLowerCase()
  return code === 'maternity' || name.includes('ลาคลอด') || name.includes('maternity')
}

/** ชื่อประเภทลาตามภาษาที่เลือก (รองรับ name_en + 5 ประเภทมาตรฐาน fallback) */
function formatLeaveTypeName(leaveTypeOrName, lang, t) {
  return getLeaveTypeDisplayName(leaveTypeOrName, lang, t)
}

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
  // ยื่นไม่สำเร็จ: ส่ง error ที่แปลงข้อความแล้วให้หน้าที่ใช้แสดง pop up (25 ธ.ค. 2569)
  onError = null,
  quotaYear = null,
  // กติกาเวลาของบริษัทจาก GET /me/leaves meta.leave_time_rules { work_start, work_end, half_day_split, hours_per_day }
  timeRules = null,
}) {
  const { user, role } = useAuth()
  const { t, lang } = useLang()
  const isInternRole = role === 'INTERN'
  const rawGender = user?.gender ?? user?.employee?.gender ?? user?.profile?.gender ?? ''
  const normalizedGender = String(rawGender).trim().toLowerCase()
  const isExplicitlyNonFemale =
    Boolean(normalizedGender) &&
    normalizedGender !== 'female' &&
    normalizedGender !== 'f' &&
    normalizedGender !== 'หญิง'

  const availableLeaveTypes = useMemo(() => {
    let list = isExplicitlyNonFemale ? leaveTypes.filter((lt) => !isMaternityLeaveType(lt)) : leaveTypes
    if (isInternRole) {
      const unpaid = list.filter((lt) => {
        const name = String(lt?.name || '').toLowerCase()
        const code = String(lt?.code || '').toLowerCase()
        return (
          lt?.is_paid === false ||
          Number(lt?.paid_days_per_year) === 0 ||
          name.includes('ไม่รับค่าจ้าง') ||
          name.includes('unpaid') ||
          name.includes('without pay') ||
          code.includes('unpaid')
        )
      })
      if (unpaid.length > 0) list = unpaid
    }
    return list
  }, [leaveTypes, isExplicitlyNonFemale, isInternRole])
  // ลาครึ่งวันกลับไม่ทัน: ฟอร์มนี้ยื่นเต็มวันแทนใบครึ่งวันเดิม (initialValues.replaces_leave_id)
  const replacesLeaveId = initialValues?.replaces_leave_id ?? null
  const replaceCredit = Number(initialValues?.replace_credit || 0)
  const changeReasonId = useId()
  const successTitleId = useId()
  const successCloseBtnRef = useRef(null)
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
    initialValues?.leave_type_id ?? (availableLeaveTypes.length > 0 ? availableLeaveTypes[0].id : '')

  const [leaveTypeId, setLeaveTypeId] = useState(String(defaultTypeId || ''))
  const [period, setPeriod] = useState(() => initialPeriodOf(initialValues))
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')
  const [startDate, setStartDate] = useState(initialValues?.start_date || '')
  const [endDate, setEndDate] = useState(initialValues?.end_date || initialValues?.start_date || '')
  const [reason, setReason] = useState(initialValues?.reason || '')
  const [medicalFiles, setMedicalFiles] = useState([])
  const [submitting, setSubmitting] = useState(false)
  const [successMsg, setSuccessMsg] = useState('')
  useBodyScrollLock(Boolean(successMsg))

  const activeLeaveTypeId =
    availableLeaveTypes.some((lt) => String(lt.id) === String(leaveTypeId))
      ? leaveTypeId
      : availableLeaveTypes.length > 0
        ? String(availableLeaveTypes[0].id)
        : ''

  const selectedType = useMemo(
    () => availableLeaveTypes.find((lt) => String(lt.id) === String(activeLeaveTypeId)) || null,
    [availableLeaveTypes, activeLeaveTypeId],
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
        list.push(item.employee_label || t('leave.form.teammate'))
        map.set(d, list)
      }
    }
    return map
  }, [teamLeaves, t])

  // เลือกวันสิ้นสุดได้เฉพาะ "หลายวัน" · ตัวเลือกอื่นเป็นวันเดียวกับวันเริ่มเสมอ
  const effectiveEndDate = period === 'multi' ? endDate || startDate : startDate
  const backendPeriod = period === 'multi' ? 'full' : period

  // ลารายชั่วโมง: ภายในเวลางาน ห่างกันเต็มชั่วโมง และน้อยกว่าชั่วโมงทำงานต่อวัน (Backend ตรวจซ้ำ)
  const hoursPerDay = Number(timeRules?.hours_per_day || 0)
  const hourly = useMemo(() => {
    if (period !== 'hourly') return { hours: 0, error: null }
    if (!timeRules || !hoursPerDay) return { hours: 0, error: t('leave.form.hoursNotConfigured') }
    const from = toMinutes(startTime)
    const to = toMinutes(endTime)
    if (from === null || to === null) return { hours: 0, error: null }
    if (from < toMinutes(timeRules.work_start) || to > toMinutes(timeRules.work_end)) {
      return { hours: 0, error: t('leave.form.hoursOutsideWork', { start: timeRules.work_start, end: timeRules.work_end }) }
    }
    if (to <= from || (to - from) % 60 !== 0) {
      return { hours: 0, error: t('leave.form.hoursNotWhole') }
    }
    const hours = (to - from) / 60
    if (hours >= hoursPerDay) {
      return { hours: 0, error: t('leave.form.hoursFullDay', { hours }) }
    }
    return { hours, error: null }
  }, [period, timeRules, hoursPerDay, startTime, endTime, t])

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
    const workingDates = []
    // เสาร์-อาทิตย์นับเมื่อใบลาคร่อม (มีวันลาทั้งก่อนและหลัง) เหมือน Backend LeaveDays (ผู้ใช้กำหนด 28 ธ.ค. 2569)
    let pendingWeekends = []

    for (const iso of rawDates) {
      const parsed = parseIsoDate(iso)
      if (!parsed) continue
      const dow = getWeekdayOfDate(parsed.year, parsed.month, parsed.day)
      const isWeekend = dow === 0 || dow === 6
      const isCompanyHoliday = holidaySet.has(iso)

      if (selectedType.count_holidays) {
        workingDates.push(iso)
      } else if (isCompanyHoliday) {
        continue
      } else if (!isWeekend) {
        workingDates.push(...pendingWeekends, iso)
        pendingWeekends = []
      } else if (workingDates.length > 0) {
        pendingWeekends.push(iso)
      }
    }
    const excludedHolidays = rawDates.length - workingDates.length

    let netDays = 0
    if (backendPeriod === 'full') netDays = workingDates.length
    else if (backendPeriod === 'hourly') {
      netDays = workingDates.length > 0 && hourly.hours > 0 ? Math.round((hourly.hours / hoursPerDay) * 1000) / 1000 : 0
    } else netDays = workingDates.length > 0 ? 0.5 : 0

    // ใบครึ่งวันเดิมที่อนุมัติแล้วจะถูกคืนโควตาตอนยื่นแทน จึงบวกกลับก่อนเทียบ
    const rawRemaining = selectedQuota?.remaining_days
    const isUnlimitedQuota =
      rawRemaining === null ||
      (isUnpaidLeaveType(selectedType) && isUnlimitedLeaveMax(selectedType.max_days))
    const remaining = isUnlimitedQuota
      ? Number.POSITIVE_INFINITY
      : (Number.isFinite(Number(rawRemaining)) ? Number(rawRemaining) : 0) + replaceCredit
    // ลาของปีหน้าใช้โควตาปีหน้า (A12) ซึ่งหน้าจอไม่ได้โหลด จึงให้ Backend ตรวจตอนส่ง
    const otherYear = Boolean(quotaYear) && Number(startDate.slice(0, 4)) !== Number(quotaYear)
    // ส่วนที่เกินวันรับค่าจ้างเป็นลาไม่รับค่าจ้าง ได้เมื่อประเภทนี้เปิดให้ (max_days ว่าง หรือมากกว่าวันรับค่าจ้าง)
    // ใช้ allows_unpaid และ max_remaining_days จาก GET /me/leave-quotas (ค่าเดียวกับที่ Backend ตรวจ) ถ้ามี
    // ใบที่ยังรออนุมัติ Backend หักเพิ่มตอนส่ง
    const paidRule = selectedType.paid_days ?? selectedType.default_days ?? 0
    const allowsUnpaid = selectedQuota && 'allows_unpaid' in selectedQuota
      ? selectedQuota.allows_unpaid
      : isUnlimitedLeaveMax(selectedType.max_days) || Number(selectedType.max_days) > Number(paidRule)
    const paidDays = isUnlimitedQuota
      ? (isUnpaidLeaveType(selectedType) ? 0 : netDays)
      : Math.min(netDays, Math.max(0, remaining))
    const unpaidDays = Math.round((netDays - paidDays) * 1000) / 1000
    const maxRemaining = selectedQuota && 'max_remaining_days' in selectedQuota
      ? selectedQuota.max_remaining_days
      : selectedType.max_days
    const withinMax =
      isUnlimitedLeaveMax(maxRemaining) ||
      !Number.isFinite(Number(maxRemaining)) ||
      netDays <= Number(maxRemaining) + replaceCredit
    const quotaOk =
      netDays > 0 && (otherYear || isUnlimitedQuota || remaining >= netDays || (allowsUnpaid && withinMax))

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
    const certOk = !certRequired || medicalFiles.length > 0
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
    medicalFiles,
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
    setSuccessMsg('')

    try {
      let payload
      if (medicalFiles.length > 0) {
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
        for (const f of medicalFiles) fd.append('medical_certs[]', f)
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
      setSuccessMsg(res?.message || t('leave.form.submitSuccessFallback'))
      setReason('')
      setPeriodChangeReason('')
      setMedicalFiles([])
      if (typeof onSubmitted === 'function') {
        onSubmitted(res?.data || null)
      }
    } catch (err) {
      onError?.(mapLeaveError(err))
    } finally {
      setSubmitting(false)
    }
  }

  useEffect(() => {
    if (!successMsg) return undefined
    successCloseBtnRef.current?.focus()
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setSuccessMsg('')
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [successMsg])

  return (
    <section className="card card-stack" aria-label={t('leave.form.ariaLabel')}>
      <div className="lq-section-head">
        <div>
          <h3 className="lq-toolbar__title">{t('leave.form.title')}</h3>
          <p className="lq-page-head__sub">{t('leave.form.sub')}</p>
        </div>
      </div>

      {successMsg && (
        <div
          className="lq-modal-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setSuccessMsg('')
            }
          }}
        >
          <div
            className="lq-modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby={successTitleId}
          >
            <div className="lq-modal-icon lq-modal-icon--success" aria-hidden="true">
              ✓
            </div>
            <h3 id={successTitleId} className="lq-modal-title">
              {t('leave.form.successModalTitle')}
            </h3>
            <p className="lq-modal-desc">{successMsg}</p>
            <div className="lq-modal-actions">
              <button
                ref={successCloseBtnRef}
                type="button"
                className="btn btn-primary lq-modal-btn"
                onClick={() => setSuccessMsg('')}
              >
                {t('leave.form.acknowledgeBtn')}
              </button>
            </div>
          </div>
        </div>
      )}

      {replacesLeaveId && (
        <div className="lq-banner lq-banner--warning" role="note">
          {t('leave.form.replaceNotice', {
            period: t(`leave.period.${initialValues?.original_period === 'am' ? 'am' : 'pm'}`),
            credit:
              replaceCredit > 0
                ? t('leave.form.replaceCreditPart', { days: formatDays(replaceCredit) })
                : '',
          })}
        </div>
      )}

      <form className="lq-form" onSubmit={handleSubmit} noValidate>
        <div className="lq-form-grid">
          <div className="lq-field">
            <label htmlFor={typeId} className="lq-field__label">
              {t('leave.form.leaveType')} <span className="lq-req">*</span>
            </label>
            <SelectDropdown
              id={typeId}
              className="input-control lq-touch-input"
              value={activeLeaveTypeId}
              onChange={(e) => setLeaveTypeId(e.target.value)}
              disabled={submitting || availableLeaveTypes.length === 0}
            >
              {availableLeaveTypes.map((lt) => (
                <option key={lt.id} value={String(lt.id)}>
                  {formatLeaveTypeName(lt, lang, t)}
                </option>
              ))}
            </SelectDropdown>
          </div>

          <div className="lq-field">
            <label htmlFor={periodId} className="lq-field__label">
              {t('leave.form.periodLabel')} <span className="lq-req">*</span>
            </label>
            <SelectDropdown
              id={periodId}
              className="input-control lq-touch-input"
              value={period}
              onChange={(e) => handlePeriodChange(e.target.value)}
              disabled={submitting || Boolean(replacesLeaveId)}
            >
              {PERIOD_OPTIONS.map((value) => (
                <option key={value} value={value}>
                  {t(`leave.period.${value}Opt`)}
                </option>
              ))}
            </SelectDropdown>
          </div>

          <div className="lq-field">
            <label htmlFor={startId} className="lq-field__label">
              {t('leave.form.startDate')} <span className="lq-req">*</span>
            </label>
            <DateInput
              id={startId}
              className="lq-touch-input"
              value={startDate}
              onChange={(e) => handleStartDateChange(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div className="lq-field">
            <label htmlFor={endId} className="lq-field__label">
              {t('leave.form.endDate')} <span className="lq-req">*</span>
            </label>
            <DateInput
              id={endId}
              className="lq-touch-input"
              value={effectiveEndDate}
              min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)}
              disabled={submitting || period !== 'multi'}
              required
            />
            {period !== 'multi' && (
              <span className="lq-field__hint">
                {t('leave.form.endDateLockedHint', {
                  kind: period === 'full' ? t('leave.form.endDateLockedFull') : t('leave.form.endDateLockedPartial'),
                })}
              </span>
            )}
          </div>

          {period === 'hourly' && (
            <>
              <div className="lq-field">
                <label htmlFor={startTimeId} className="lq-field__label">
                  {t('leave.form.startTime')} <span className="lq-req">*</span>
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
                  {t('leave.form.endTime')} <span className="lq-req">*</span>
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
                      ? t('leave.form.hourlyHint', {
                          start: timeRules.work_start,
                          end: timeRules.work_end,
                          perDay: hoursPerDay,
                          hoursPart: hourly.hours ? t('leave.form.hourlyHoursPart', { hours: hourly.hours }) : '',
                        })
                      : t('leave.form.loadingWorkHours')}
                </span>
              </div>
            </>
          )}

          <div className="lq-field lq-field--full">
            <label htmlFor={reasonId} className="lq-field__label">
              {t('leave.form.reasonLabel')} <span className="lq-req">*</span>
            </label>
            <textarea
              id={reasonId}
              className="input-control lq-textarea"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('leave.form.reasonPlaceholder')}
              disabled={submitting}
              required
            />
          </div>

          {replacesLeaveId && (
            <div className="lq-field lq-field--full">
              <label htmlFor={changeReasonId} className="lq-field__label">
                {t('leave.form.changeReasonLabel')} <span className="lq-req">*</span>
              </label>
              <textarea
                id={changeReasonId}
                className="input-control lq-textarea"
                rows={2}
                value={periodChangeReason}
                onChange={(e) => setPeriodChangeReason(e.target.value)}
                placeholder={t('leave.form.changeReasonPlaceholder')}
                disabled={submitting}
                required
              />
            </div>
          )}

          <div className="lq-field lq-field--full">
            <label htmlFor={fileId} className="lq-field__label">
              {t('leave.form.medCertLabel')}{' '}
              {validation.certRequired && <span className="lq-req">{t('leave.form.medCertRequiredTag')}</span>}
            </label>
            <MultiFilePicker
              id={fileId}
              files={medicalFiles}
              onChange={setMedicalFiles}
              accept=".pdf,.jpg,.jpeg,.png"
              maxFiles={5}
              disabled={submitting}
            />
            {selectedType && selectedType.require_medical_cert_days > 0 && (
              <span className="lq-field__hint">
                {t('leave.form.medCertHint', {
                  type: formatLeaveTypeName(selectedType, lang, t),
                  days: selectedType.require_medical_cert_days,
                })}
              </span>
            )}
          </div>
        </div>

        {/* Validation Status Box */}
        <div className="lq-val-box" aria-live="polite">
          <div className="lq-val-row">
            <span>{t('leave.form.netDaysLabel')}</span>
            <strong>
              {validation.ready
                ? t('leave.page.daysUnit', { days: formatDays(validation.netDays) })
                : t('leave.form.selectDatePrompt')}
              {validation.excludedHolidays > 0 &&
                t('leave.form.excludedHolidays', { count: validation.excludedHolidays })}
            </strong>
          </div>

          {!validation.dateValid && (
            <div className="lq-val-row">
              <span>{t('leave.form.dateValidityLabel')}</span>
              <StatusBadge variant="danger" label={t('leave.form.dateInvalidBadge')} />
            </div>
          )}

          {validation.probationBlocked && (
            <div className="lq-val-row">
              <span>{t('leave.form.probationLabel')}</span>
              <StatusBadge variant="danger" label={t('leave.form.probationBlockedBadge')} />
            </div>
          )}

          {validation.ready && validation.dateValid && (
            <>
              <div className="lq-val-row">
                <span>
                  {validation.otherYear
                    ? t('leave.form.quotaOtherYear', {
                        year: startDate.slice(0, 4),
                        type: formatLeaveTypeName(selectedType, lang, t),
                      })
                    : selectedQuota?.remaining_days === null ||
                        (isUnpaidLeaveType(selectedType) && isUnlimitedLeaveMax(selectedType?.max_days))
                      ? `${formatLeaveTypeName(selectedType, lang, t)} · ${t('settings.leaveMaxUnlimited')}`
                      : t('leave.form.paidRemaining', {
                          type: formatLeaveTypeName(selectedType, lang, t),
                          days: selectedQuota
                            ? formatDays(
                                (Number.isFinite(Number(selectedQuota.remaining_days))
                                  ? Number(selectedQuota.remaining_days)
                                  : 0) + replaceCredit,
                              )
                            : '0',
                        })}
                </span>
                <StatusBadge
                  variant={validation.quotaOk ? (validation.unpaidDays > 0 && !validation.otherYear ? 'warning' : 'success') : 'danger'}
                  label={
                    !validation.quotaOk
                      ? t('leave.form.quotaInsufficient')
                      : validation.unpaidDays > 0 && !validation.otherYear
                        ? t('leave.form.overPaid')
                        : t('leave.form.quotaOk')
                  }
                />
              </div>

              {!validation.otherYear && validation.netDays > 0 && (
                <div className="lq-val-row">
                  <span>
                    {t('leave.form.paidSplit', {
                      paid: formatDays(validation.paidDays),
                      unpaid: formatDays(validation.unpaidDays),
                    })}
                  </span>
                  <span className="lq-field__hint">
                    {isUnlimitedLeaveMax(selectedType?.max_days)
                      ? t('leave.form.unpaidUnlimited')
                      : validation.allowsUnpaid
                        ? t('leave.form.unpaidMax', {
                            max: formatDays(selectedType.max_days),
                            left: formatDays(selectedQuota?.max_remaining_days ?? selectedType.max_days),
                          })
                        : t('leave.form.noUnpaid')}
                  </span>
                </div>
              )}

              <div className="lq-val-row">
                <span>{t('leave.form.overlapLabel')}</span>
                <StatusBadge
                  variant={validation.overlapOk ? 'success' : 'danger'}
                  label={
                    validation.overlapOk
                      ? t('leave.form.overlapOk')
                      : t('leave.form.overlapConflict', { count: validation.overlapDates.length })
                  }
                />
              </div>

              {validation.certRequired && (
                <div className="lq-val-row">
                  <span>{t('leave.form.medCertStatusLabel')}</span>
                  <StatusBadge
                    variant={validation.certOk ? 'success' : 'warning'}
                    label={validation.certOk ? t('leave.form.medCertAttached') : t('leave.form.medCertMissing')}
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
            {submitting ? t('leave.form.submittingBtn') : t('leave.form.submitBtn')}
          </button>
        </div>
      </form>
    </section>
  )
}
