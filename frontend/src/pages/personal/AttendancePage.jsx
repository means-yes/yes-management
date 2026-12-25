import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useOutletContext } from 'react-router-dom'
import {
  cancelTimeCorrection,
  getServerTime,
  getTodayAttendance,
  listMyAttendance,
  listMyTimeCorrections,
  toMappedError,
} from '../../api/attendance.js'
import AttachmentThumb from '../../components/approvals/AttachmentThumb.jsx'
import RequestDetailModal, { RequestDetailSection } from '../../components/approvals/RequestDetailModal.jsx'
import { CorrectionTimeLines } from '../../components/approvals/RequestTimes.jsx'
import CheckInCard from '../../components/attendance/CheckInCard.jsx'
import EarlyLeaveRequestsSection from '../../components/attendance/EarlyLeaveRequestsSection.jsx'
import EditCorrectionReasonModal from '../../components/attendance/EditCorrectionReasonModal.jsx'
import useScrollToHash from '../../hooks/useScrollToHash.js'
import TimeCorrectionModal from '../../components/attendance/TimeCorrectionModal.jsx'
import CalendarIcon from '../../components/calendar/CalendarIcon.jsx'
import TeamLeaveChip from '../../components/calendar/TeamLeaveChip.jsx'
import TeamLeaveDayModal from '../../components/calendar/TeamLeaveDayModal.jsx'
import UpcomingEventsBanner from '../../components/calendar/UpcomingEventsBanner.jsx'
import { LoadingState } from '../../components/common/index.js'
import { groupEventsByDate, leaveText, useMyCalendarEvents } from '../../components/calendar/useCalendarEvents.js'
import {
  ConfirmDialog,
  DataTable,
  ErrorMessage,
  StatusBadge,
  Toast,
} from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { waitingApprovalText } from '../../utils/approvalStep.js'
import { timeCorrectionParts } from '../../utils/timeCorrectionDisplay.js'
import { formatDate, formatDateTime } from '../attendanceFormat.js'
import '../admin/approvals.css'
import '../admin/attendance.css'

// ชื่อสถานะคำขออ่านจาก i18n attendance.correctionStatus.<status>
const CORRECTION_VARIANTS = { pending: 'warning', need_reason: 'info', approved: 'success', rejected: 'danger' }

/** สถานะคำขอแก้เวลา · ระหว่างรออนุมัติบอกผู้อนุมัติของขั้นที่รออยู่ (24 ธ.ค. 2569) */
function CorrectionStatus({ row }) {
  const { t } = useLang()
  const status = CORRECTION_VARIANTS[row.status] ? row.status : 'pending'
  const label =
    status === 'pending' && row.approval?.approvers
      ? waitingApprovalText(row.approval.approvers, t)
      : t(`attendance.correctionStatus.${status}`)
  return <StatusBadge variant={CORRECTION_VARIANTS[status]} label={label} />
}

/** เวลาเดิมและเวลาที่ขอแก้ ในชื่อช่องที่ใช้ร่วมกับหน้ารออนุมัติของผู้ดูแล (25 ธ.ค. 2569) */
function correctionTimes(row) {
  return {
    current_check_in: row.original_in_time,
    current_check_out: row.original_out_time,
    new_check_in: row.requested_in_time,
    new_check_out: row.requested_out_time,
  }
}

const MONTHS_SHORT = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  th: ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'],
}

const DOW_HEADERS = {
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  th: ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'],
}

function daysInCalendarMonth(year, month) {
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  if (month === 2) return isLeap ? 29 : 28
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

function dayOfWeek(year, month, day) {
  const tArr = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4]
  const y = month < 3 ? year - 1 : year
  return (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + tArr[month - 1] + day) % 7
}

function shiftIsoDate(iso, deltaDays) {
  const match = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return ''
  let y = Number(match[1])
  let m = Number(match[2])
  let d = Number(match[3]) + deltaDays
  while (d < 1) {
    m -= 1
    if (m < 1) {
      m = 12
      y -= 1
    }
    d += daysInCalendarMonth(y, m)
  }
  while (d > daysInCalendarMonth(y, m)) {
    d -= daysInCalendarMonth(y, m)
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

const CALENDAR_OPEN_STORAGE_KEY = 'att_monthly_cal_open'

/**
 * ใส่ข้อมูลวันนี้ (สดกว่าประวัติ) ลงตารางวันที่ของปฏิทิน · วันนี้ยังไม่ check in แต่มีแถวอื่นอยู่แล้ว (เช่น วันลาที่อนุมัติ · test-plan ML1)
 * คงแถวเดิมไว้ ไม่ให้ "ยังไม่ check in" ทับสถานะลา
 */
function putToday(rowByDate, today) {
  if (!today?.work_date) return
  const key = today.work_date.slice(0, 10)
  if (today.status === 'not_checked_in' && rowByDate.has(key)) return
  rowByDate.set(key, today)
}

function readSavedCalendarOpen() {
  try {
    return window.localStorage.getItem(CALENDAR_OPEN_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * หน้าลงเวลา (Feature 4) · UI ใหม่จาก feat/phase1-attendance-profile-frontend:
 * การ์ดลงเวลา ปฏิทินสถานะรายวัน และคำขอแก้เวลา · ประวัติและสรุปสายรายปีย้ายไปหน้าโปรไฟล์
 */
export default function AttendancePage() {
  const { lang, t } = useLang()
  const [today, setToday] = useState(null)
  const [serverTime, setServerTime] = useState('')
  const [rules, setRules] = useState(null)
  const [loadingToday, setLoadingToday] = useState(true)
  const [todayError, setTodayError] = useState(null)

  const [calendarRows, setCalendarRows] = useState([])
  const [prevMonthRows, setPrevMonthRows] = useState([])
  const [showMonthlyCal, setShowMonthlyCal] = useState(readSavedCalendarOpen)

  const toggleMonthlyCal = useCallback(() => {
    setShowMonthlyCal((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem(CALENDAR_OPEN_STORAGE_KEY, next ? '1' : '0')
      } catch {
        // Ignore storage quota or privacy mode errors
      }
      return next
    })
  }, [])

  const [correctionRows, setCorrectionRows] = useState([])
  const [pendingCount, setPendingCount] = useState(null) // null = ยังไม่โหลด
  const [loadingCorrections, setLoadingCorrections] = useState(true)
  const [correctionError, setCorrectionError] = useState(null)

  // correction: คำขอเดิมที่กำลังแก้ (25 ธ.ค. 2569) · null = ยื่นใหม่
  const [modalState, setModalState] = useState({ open: false, record: null, correction: null, key: 0 })
  const [detailCorrection, setDetailCorrection] = useState(null)
  const closeCorrectionDetail = useCallback(() => setDetailCorrection(null), [])
  const [cancelTarget, setCancelTarget] = useState(null)
  const [reasonTarget, setReasonTarget] = useState(null)
  const [canceling, setCanceling] = useState(false)
  // Toast เดียวของทั้งหน้า ใช้ทั้งแจ้งสำเร็จและข้อผิดพลาด (25 ธ.ค. 2569) · key ใหม่ทุกครั้งเพื่อเริ่มนับเวลาปิดใหม่
  const [toast, setToast] = useState({ message: '', variant: 'success', key: 0 })
  const notify = useCallback((message, variant = 'success') => {
    setToast((prev) => ({ message, variant, key: prev.key + 1 }))
  }, [])
  const notifyError = useCallback(
    (err) => {
      const { code, message } = toMappedError(err)
      notify(`${message} (${t('common.refCode', { code })})`, 'danger')
    },
    [notify, t],
  )
  const closeToast = useCallback(() => setToast((prev) => ({ ...prev, message: '' })), [])
  // ลิงก์ /attendance#early-leave จากแจ้งเตือนส่วนตัวเปิดแท็บออกก่อนเวลาบน Mobile
  const [reqTab, setReqTab] = useState(useLocation().hash === '#early-leave' ? 'earlyLeave' : 'correction')
  useScrollToHash(!loadingToday && !loadingCorrections)
  const [earlyLeavePendingCount, setEarlyLeavePendingCount] = useState(null)
  const earlyLeaveRef = useRef(null)
  const updateNavBadge = useOutletContext()?.updateNavBadge

  // ป้ายตัวเลขที่เมนูลงเวลาเปลี่ยนตามทันทีเมื่อยื่นหรือยกเลิกคำขอ · รอให้โหลดครบทั้ง 2 ประเภทก่อน
  useEffect(() => {
    if (pendingCount === null || earlyLeavePendingCount === null) return
    updateNavBadge?.('/attendance', pendingCount + earlyLeavePendingCount)
  }, [pendingCount, earlyLeavePendingCount, updateNavBadge])

  const todayIsoDate = useMemo(() => {
    if (today?.work_date) return today.work_date.slice(0, 10)
    if (serverTime && serverTime.length >= 10) return serverTime.slice(0, 10)
    return ''
  }, [today, serverTime])

  const activeCalendarMonth = useMemo(() => {
    return todayIsoDate ? todayIsoDate.slice(0, 7) : ''
  }, [todayIsoDate])

  const weekStartIso = useMemo(() => {
    return todayIsoDate ? shiftIsoDate(todayIsoDate, -6) : ''
  }, [todayIsoDate])

  const prevWeekMonth = useMemo(() => {
    if (!weekStartIso || !activeCalendarMonth) return ''
    const m = weekStartIso.slice(0, 7)
    return m !== activeCalendarMonth ? m : ''
  }, [weekStartIso, activeCalendarMonth])

  // Feature 9 · ปฏิทินรวม: วันหยุดของตนเอง (แหล่งเดียวกับที่ปิด check in) ไม่เห็นวันหยุดของคนอื่น
  // ยกเว้นหัวหน้าทีมเห็นวันหยุดเพิ่มเติม (team_holiday) และวันลา (leave) ของสมาชิกทีม และเหตุการณ์ใกล้ถึง
  const [teamLeaveDay, setTeamLeaveDay] = useState(null)
  const calendarEvents = useMyCalendarEvents(
    activeCalendarMonth ? Number(activeCalendarMonth.slice(0, 4)) : null,
    activeCalendarMonth ? Number(activeCalendarMonth.slice(5, 7)) : null,
  )
  const prevCalendarEvents = useMyCalendarEvents(
    prevWeekMonth ? Number(prevWeekMonth.slice(0, 4)) : null,
    prevWeekMonth ? Number(prevWeekMonth.slice(5, 7)) : null,
  )

  const loadToday = useCallback(async () => {
    setLoadingToday(true)
    setTodayError(null)
    try {
      const res = await getTodayAttendance()
      setToday(res?.data || null)
      setServerTime(res?.meta?.server_time || '')
      setRules(res?.meta?.rules || null)
    } catch (err) {
      setTodayError(toMappedError(err))
      try {
        const health = await getServerTime()
        if (health?.time) {
          setServerTime((prev) => prev || health.time)
        }
      } catch {
        // Ignore if /api/v1/health fails
      }
    } finally {
      setLoadingToday(false)
    }
  }, [])

  const loadCalendarMonth = useCallback(async () => {
    if (!activeCalendarMonth) return
    try {
      const res = await listMyAttendance({
        month: activeCalendarMonth,
        status: '',
        page: 1,
        per_page: 31,
        // วันลาที่อนุมัติแล้วแสดงเป็นสถานะ "ลา" ในปฏิทิน (test-plan ML1)
        include_leaves: true,
      })
      setCalendarRows(res?.data || [])
    } catch {
      // Keep existing calendar rows on error
    }
    if (prevWeekMonth) {
      try {
        const prevRes = await listMyAttendance({
          month: prevWeekMonth,
          status: '',
          page: 1,
          per_page: 31,
          include_leaves: true,
        })
        setPrevMonthRows(prevRes?.data || [])
      } catch {
        // Keep existing previous month rows on error
      }
    } else {
      setPrevMonthRows([])
    }
  }, [activeCalendarMonth, prevWeekMonth])

  const loadCorrections = useCallback(async () => {
    setLoadingCorrections(true)
    setCorrectionError(null)
    try {
      const res = await listMyTimeCorrections({ page: 1, per_page: 20 })
      const rows = res?.data || []
      setCorrectionRows(rows)
      const pending =
        typeof res?.meta?.pending_count === 'number'
          ? res.meta.pending_count
          : rows.filter((item) => item.status === 'pending' || item.status === 'need_reason').length
      setPendingCount(pending)
    } catch (err) {
      setCorrectionError(toMappedError(err))
    } finally {
      setLoadingCorrections(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) {
        loadToday()
        loadCorrections()
      }
    })
    return () => {
      cancelled = true
    }
  }, [loadToday, loadCorrections])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) loadCalendarMonth()
    })
    return () => {
      cancelled = true
    }
  }, [loadCalendarMonth])

  const openCorrectionModal = useCallback((record = null, correction = null) => {
    setModalState((prev) => ({
      open: true,
      record,
      correction,
      key: prev.key + 1,
    }))
  }, [])

  const closeCorrectionModal = useCallback(() => {
    setModalState((prev) => ({ ...prev, open: false }))
  }, [])

  const handleAttendanceUpdated = useCallback(() => {
    loadToday()
    loadCalendarMonth()
  }, [loadToday, loadCalendarMonth])

  const handleCorrectionSubmitted = useCallback(() => {
    notify(t(modalState.correction ? 'requestEdit.savedSuccess' : 'attendance.submittedSuccess'))
    loadCorrections()
  }, [loadCorrections, modalState.correction, notify, t])

  // คำขอถูกพิจารณาไปแล้วระหว่างที่เปิดฟอร์ม แก้ต่อไม่ได้ จึงปิดฟอร์มและโหลดสถานะล่าสุด
  const handleCorrectionError = useCallback(
    (err) => {
      notifyError(err)
      if (err.code === 'REQUEST_NOT_EDITABLE') {
        closeCorrectionModal()
        loadCorrections()
      }
    },
    [closeCorrectionModal, loadCorrections, notifyError],
  )

  const handleConfirmCancel = useCallback(async () => {
    if (!cancelTarget) return
    setCanceling(true)
    try {
      await cancelTimeCorrection(cancelTarget.id)
      setCancelTarget(null)
      notify(t('attendance.cancelledSuccess'))
      await loadCorrections()
    } catch (err) {
      notifyError(err)
    } finally {
      setCanceling(false)
    }
  }, [cancelTarget, loadCorrections, notify, notifyError, t])

  const monthsShort = MONTHS_SHORT[lang] || MONTHS_SHORT.en
  const dowHeaders = DOW_HEADERS[lang] || DOW_HEADERS.en

  const calendarData = useMemo(() => {
    if (!activeCalendarMonth) return { label: '', cells: [] }
    const [yearStr, monthStr] = activeCalendarMonth.split('-')
    const year = Number(yearStr)
    const month = Number(monthStr)
    if (!year || !month) return { label: '', cells: [] }

    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    const daysInMonth =
      month === 2 ? (isLeap ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31
    const tArr = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4]
    const y = month < 3 ? year - 1 : year
    const firstDow =
      (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + tArr[month - 1] + 1) % 7

    const rowByDate = new Map()
    for (const r of calendarRows) {
      if (r.work_date) rowByDate.set(r.work_date.slice(0, 10), r)
    }
    putToday(rowByDate, today)
    const eventsByDate = groupEventsByDate(calendarEvents.events)

    const cells = []
    for (let b = 0; b < firstDow; b += 1) {
      cells.push({ key: `blank-start-${b}`, type: 'empty' })
    }

    for (let d = 1; d <= daysInMonth; d += 1) {
      const iso = `${yearStr}-${monthStr}-${String(d).padStart(2, '0')}`
      const dow = (firstDow + d - 1) % 7
      const isWknd = dow === 0 || dow === 6
      const isToday = iso === todayIsoDate
      const isFuture = todayIsoDate ? iso > todayIsoDate : false
      const rec = rowByDate.get(iso)
      const dateStr = formatDate(iso)
      const dayEvents = eventsByDate.get(iso) || []
      const holiday = dayEvents.find((e) => e.type === 'holiday')
      const teamHolidays = dayEvents.filter((e) => e.type === 'team_holiday')

      let cls = 'fut'
      let tip = `${dateStr} · ${t('attendance.tipUpcoming')}`
      let tags = []

      if (rec && rec.status !== 'not_checked_in') {
        const hasOut = Boolean(rec.check_out_at)
        // ออกก่อนเวลา (15 ธ.ค. 2569) ต่อท้ายเหตุผลใน tooltip ของเวลาออก
        const outTip = `${t('attendance.colCheckOut')} ${rec.check_out_at}${
          rec.is_early_leave
            ? ` · ${t(rec.early_leave_approved ? 'attendance.earlyLeaveApproved' : 'attendance.earlyLeave')}${
                rec.early_leave_reason ? `: ${rec.early_leave_reason}` : ''
              }`
            : ''
        }`
        if (rec.status === 'not_required') {
          // วันนี้ของ Work From Home หรือผู้ที่ยกเว้นการลงเวลา ให้ตรงกับปุ่มด้านบน (24 ธ.ค. 2569)
          cls = 'today'
          tip = `${dateStr} (${t('attendance.todayTag')}) · ${t('attendance.status.not_required')}`
          tags = [{ cls: 't-today', icon: 'notRequired', tip: t('attendance.status.not_required') }]
        } else if (rec.status === 'on_leave') {
          cls = 'leave'
          tip = `${dateStr} · ${t('attendance.status.on_leave')}${rec.leave_type ? ` (${rec.leave_type})` : ''}`
          tags = [{ cls: 't-leave', icon: 'leave', tip: rec.leave_type || t('attendance.status.on_leave') }]
        } else if (rec.status === 'leave_half_morning') {
          // ลาครึ่งเช้าที่อนุมัติแล้วและมาทำงานช่วงบ่าย (24 ธ.ค. 2569 · test-plan ML3)
          const label = t('attendance.status.leave_half_morning')
          cls = 'leave'
          tip = `${dateStr} · ${label} (${rec.check_in_at || '-'}${hasOut ? ` – ${rec.check_out_at}` : ''})`
          tags = [{ cls: 't-leave', icon: 'leave', tip: `${label} · ${t('attendance.colCheckIn')} ${rec.check_in_at || ''}` }]
        } else if (rec.status === 'absent' || rec.status === 'absent_half_morning') {
          const isHalf = rec.status === 'absent_half_morning'
          // ขาดครึ่งเช้า = ส้ม (half) · ขาดงาน = แดง (bad) ไล่ระดับต่อจากเหลืองของสาย (21 ธ.ค. 2569)
          cls = isHalf ? 'half' : 'bad'
          const label = t(`attendance.status.${rec.status}`)
          // ขาดครึ่งเช้ายังมีเวลาเข้าออกจริง จึงแสดงเวลาใน tooltip เหมือนสถานะอื่น
          tip = rec.check_in_at
            ? `${dateStr} · ${label} (${rec.check_in_at}${hasOut ? ` – ${rec.check_out_at}` : ''})`
            : `${dateStr} · ${label}`
          // ขาดครึ่งเช้า = มาทำงานแล้ว (การ์ดด้านบนแสดงเข้างานแล้ว) จึงใช้วงกลมครึ่งดวง ไม่ใช้กากบาทซึ่งหมายถึงขาดงานทั้งวัน (21 ธ.ค. 2569)
          tags = [{ cls: isHalf ? 't-half' : 't-bad', icon: isHalf ? 'half' : 'bad', tip: rec.check_in_at ? `${label} ${rec.check_in_at}` : label }]
        } else if (rec.status === 'late') {
          cls = 'late'
          tip = `${dateStr} · ${t('attendance.status.late')} (${rec.check_in_at || '-'}${hasOut ? ` – ${rec.check_out_at}` : ''})`
          tags = [{ cls: 't-late', icon: 'late', tip: `${t('attendance.status.late')} ${rec.check_in_at || ''}` }]
        } else {
          cls = hasOut ? 'ok-full' : 'ok'
          const label = t(`attendance.status.${rec.status === 'exempted' ? 'exempted' : 'on_time'}`)
          tip = `${dateStr} · ${label} (${rec.check_in_at || '-'}${hasOut ? ` – ${rec.check_out_at}` : ''})`
          tags = [{ cls: 't-ok', icon: 'ok', tip: `${t('attendance.colCheckIn')} ${rec.check_in_at || ''}` }]
        }
        // ป้าย check out: ออกตรงเวลา/หลังเลิกงานใช้ติ๊กถูก (out) · ออกก่อนเวลาเปลี่ยนเป็นไอคอนออกก่อนเวลา (outEarly + t-out-early)
        if (hasOut) {
          tags.push({
            cls: rec.is_early_leave ? 't-out-early' : 't-out',
            icon: rec.is_early_leave ? 'outEarly' : 'out',
            tip: outTip,
          })
        }
      } else if (holiday) {
        // วันหยุดปิด check in (Backend HOLIDAY_NO_ATTENDANCE) จึงมาก่อนสถานะ "รอ check in" ของวันนี้
        cls = 'hol'
        tip = `${dateStr} · ${t('calendarEvents.holidayTip', { name: holiday.name })}`
        tags = [{ cls: 't-hol', icon: 'holiday', tip: t('calendarEvents.holidayTip', { name: holiday.name }) }]
      } else if (isToday && isWknd) {
        // เสาร์-อาทิตย์ปิด check in เหมือนวันหยุด (24 ธ.ค. 2569 · test-plan L22) จึงไม่ใช่ "รอเช็คอิน"
        cls = 'today'
        tip = `${dateStr} (${t('attendance.todayTag')}) · ${t('attendance.tipWeekend')}`
      } else if (isToday) {
        cls = 'today'
        tip = `${dateStr} (${t('attendance.todayTag')}) · ${t('attendance.tipPendingCheckIn')}`
        tags = [{ cls: 't-today', icon: 'today', tip: t('attendance.tipPendingCheckIn') }]
      } else if (isWknd) {
        cls = 'off'
        tip = `${dateStr} · ${t('attendance.tipWeekend')}`
      } else if (!isFuture) {
        cls = 'off'
        tip = `${dateStr} · ${t('attendance.tipNoRecord')}`
      }

      // วันที่มีบันทึกเดิมอยู่แล้วแต่เป็นวันหยุด (เช่น เพิ่มวันหยุดภายหลัง) ยังแสดงป้ายวันหยุดเพิ่ม
      if (holiday && cls !== 'hol') {
        tip = `${tip} · ${t('calendarEvents.holidayTip', { name: holiday.name })}`
        tags.push({ cls: 't-hol', icon: 'holiday', tip: t('calendarEvents.holidayTip', { name: holiday.name }) })
      }
      // หัวหน้าทีม: วันหยุดเพิ่มเติมของสมาชิกทีม (ปฏิทินต่างจากของตน) พร้อมชื่อผู้ที่หยุด
      for (const th of teamHolidays) {
        const teamTip = t('calendarEvents.teamHolidayTip', { name: th.name, members: (th.members || []).join(', ') })
        tip = `${tip} · ${teamTip}`
        tags.push({ cls: 't-team', icon: 'team', tip: teamTip })
      }
      // หัวหน้าทีม: วันลาของสมาชิกทีม แสดงรูปและชื่อเล่นในช่อง กดเพื่อดูรายชื่อ (25 ธ.ค. 2569)
      const teamLeaves = dayEvents.filter((e) => e.type === 'leave')
      if (teamLeaves.length > 0) {
        tip = `${tip} · ${t('calendarEvents.teamLeave')}: ${teamLeaves.map((e) => `${e.name} (${leaveText(e, t)})`).join(', ')}`
      }

      cells.push({ key: iso, type: 'day', day: d, cls, tip, tags, teamLeaves })
    }

    const rem = (firstDow + daysInMonth) % 7
    if (rem !== 0) {
      for (let i = 0; i < 7 - rem; i += 1) {
        cells.push({ key: `blank-end-${i}`, type: 'empty' })
      }
    }

    return {
      // ปีตามภาษา: ไทย = พ.ศ. · อังกฤษ = ค.ศ. ให้ตรงกับวันที่ในการ์ดลงเวลา (formatDate ตาม locale)
      label: `${monthsShort[month - 1]} ${lang === 'th' ? year + 543 : year}`,
      cells,
    }
  }, [activeCalendarMonth, calendarRows, calendarEvents.events, today, todayIsoDate, monthsShort, lang, t])

  const weekStripDays = useMemo(() => {
    if (!todayIsoDate) return []
    const rowByDate = new Map()
    for (const r of prevMonthRows) {
      if (r.work_date) rowByDate.set(r.work_date.slice(0, 10), r)
    }
    for (const r of calendarRows) {
      if (r.work_date) rowByDate.set(r.work_date.slice(0, 10), r)
    }
    putToday(rowByDate, today)
    const eventsByDate = groupEventsByDate([
      ...prevCalendarEvents.events,
      ...calendarEvents.events,
    ])

    const items = []
    for (let offset = -6; offset <= 0; offset += 1) {
      const iso = shiftIsoDate(todayIsoDate, offset)
      if (!iso) continue
      const y = Number(iso.slice(0, 4))
      const m = Number(iso.slice(5, 7))
      const d = Number(iso.slice(8, 10))
      const dow = dayOfWeek(y, m, d)
      const isWknd = dow === 0 || dow === 6
      const isToday = offset === 0
      const rec = rowByDate.get(iso)
      const dayEvents = eventsByDate.get(iso) || []
      const holiday = dayEvents.find((e) => e.type === 'holiday')
      const dateStr = formatDate(iso)

      let cls = 'wk-off'
      let lbl = t('checkInCard.weekNoRecord')
      let tip = `${dateStr} · ${t('attendance.tipNoRecord')}`

      if (holiday && (!rec?.check_in_at || rec.status === 'absent' || rec.status === 'not_checked_in')) {
        cls = isToday ? 'wk-hol wk-today-hol' : 'wk-hol'
        lbl = t('checkInCard.weekOff')
        tip = `${dateStr} · ${t('calendarEvents.holidayTip', { name: holiday.name })}`
      } else if (rec && rec.status !== 'not_checked_in') {
        const hasOut = Boolean(rec.check_out_at)
        if (rec.status === 'not_required') {
          cls = 'wk-today'
          lbl = t('checkInCard.weekToday')
          tip = `${dateStr} (${t('attendance.todayTag')}) · ${t('attendance.status.not_required')}`
        } else if (rec.status === 'on_leave') {
          cls = 'wk-leave'
          lbl = t('checkInCard.weekLeave')
          tip = `${dateStr} · ${t('attendance.status.on_leave')}${rec.leave_type ? ` (${rec.leave_type})` : ''}`
        } else if (rec.status === 'leave_half_morning') {
          cls = isToday && hasOut ? 'wk-today-done' : 'wk-leave'
          lbl = isToday && hasOut ? t('checkInCard.weekDone') : t('checkInCard.weekLeave')
          tip = `${dateStr} · ${t('attendance.status.leave_half_morning')} (${rec.check_in_at || '-'}${hasOut ? ` – ${rec.check_out_at}` : ''})`
        } else if (rec.status === 'absent') {
          cls = 'wk-bad'
          lbl = t('checkInCard.weekAbsent')
          tip = `${dateStr} · ${t('attendance.status.absent')}`
        } else if (rec.status === 'absent_half_morning') {
          cls = isToday && !hasOut ? 'wk-today-in' : 'wk-half'
          lbl = t('checkInCard.weekHalf')
          tip = `${dateStr} · ${t('attendance.status.absent_half_morning')}${rec.check_in_at ? ` (${rec.check_in_at})` : ''}`
        } else if (rec.status === 'late') {
          cls = isToday && hasOut ? 'wk-today-done' : 'wk-late'
          lbl = isToday && hasOut ? t('checkInCard.weekDone') : t('checkInCard.weekLate')
          tip = `${dateStr} · ${t('attendance.status.late')} (${rec.check_in_at || '-'}${hasOut ? ` – ${rec.check_out_at}` : ''})`
        } else if (isToday) {
          cls = hasOut ? 'wk-today-done' : 'wk-today-in'
          lbl = hasOut ? t('checkInCard.weekDone') : t('checkInCard.weekOnTime')
          tip = `${dateStr} (${t('attendance.todayTag')}) · ${t(`attendance.status.${rec.status === 'exempted' ? 'exempted' : 'on_time'}`)} (${rec.check_in_at || '-'}${hasOut ? ` – ${rec.check_out_at}` : ''})`
        } else {
          cls = 'wk-ok'
          lbl = t('checkInCard.weekOnTime')
          tip = `${dateStr} · ${t(`attendance.status.${rec.status === 'exempted' ? 'exempted' : 'on_time'}`)} (${rec.check_in_at || '-'}${hasOut ? ` – ${rec.check_out_at}` : ''})`
        }
      } else if (isToday && isWknd) {
        cls = 'wk-today'
        lbl = t('checkInCard.weekOff')
        tip = `${dateStr} (${t('attendance.todayTag')}) · ${t('attendance.tipWeekend')}`
      } else if (isToday) {
        cls = 'wk-today'
        lbl = t('checkInCard.weekToday')
        tip = `${dateStr} (${t('attendance.todayTag')}) · ${t('attendance.tipPendingCheckIn')}`
      } else if (isWknd) {
        cls = 'wk-off'
        lbl = t('checkInCard.weekOff')
        tip = `${dateStr} · ${t('attendance.tipWeekend')}`
      }

      items.push({ iso, dowLabel: dowHeaders[dow], day: d, cls, lbl, tip })
    }
    return items
  }, [todayIsoDate, prevMonthRows, calendarRows, prevCalendarEvents.events, calendarEvents.events, today, dowHeaders, t])

  // ค่ากติกาอ่านจาก Backend เท่านั้น ไม่มีค่าสำรองแบบ hard-code
  const lateThreshold = rules?.late_threshold_count ?? '-'
  const lateCutoff = rules?.late_cutoff_time || '-'

  const correctionColumns = useMemo(
    () => [
      {
        key: 'work_date',
        label: t('attendance.colReqDate'),
        render: (row) => <strong className="apr-summary__date">{formatDate(row.work_date)}</strong>,
      },
      {
        // คอลัมน์เดิม ใช้เฉพาะรูปแบบตัวอักษรของหน้ารออนุมัติ: เวลาที่ขอแก้เป็นตัวหนา (ผู้ใช้สั่ง 25 ธ.ค. 2569)
        key: 'time_diff',
        label: t('attendance.colTimeDiff'),
        render: (row) => (
          <div className="apr-summary">
            <CorrectionTimeLines detail={correctionTimes(row)} />
          </div>
        ),
      },
      {
        key: 'reason_detail',
        label: t('attendance.colReason'),
        className: 'att-col-hide-mobile',
        render: (row) => row.reason_detail || '-',
      },
      {
        key: 'status',
        label: t('attendance.statusLabel'),
        render: (row) => <CorrectionStatus row={row} />,
      },
      {
        key: 'approver_comment',
        label: t('attendance.colApproverComment'),
        className: 'att-col-hide-mobile',
        render: (row) => row.approver_comment || '-',
      },
      {
        key: 'evidence',
        label: t('attendance.colEvidence'),
        render: (row) => (row.attachments ?? []).map((a) => a.name).join(', ') || '-',
      },
      {
        key: 'actions',
        label: t('attendance.colAction'),
        align: 'right',
        render: (row) => (
          <div className="att-row-actions">
            <button
              type="button"
              className="att-btn att-btn--secondary att-btn--sm"
              onClick={() => setDetailCorrection(row)}
            >
              {t('attendance.viewMoreBtn')}
            </button>
            {row.status === 'need_reason' && (
              <button
                type="button"
                className="att-btn att-btn--primary att-btn--sm"
                onClick={() => setReasonTarget(row)}
              >
                {t('requestEdit.editBtn')}
              </button>
            )}
          </div>
        ),
      },
    ],
    [t],
  )

  return (
    <div className="att-page">
      <Toast key={toast.key} message={toast.message} variant={toast.variant} onClose={closeToast} />

      {todayError && <ErrorMessage error={todayError} onRetry={loadToday} showCode />}

      {/* Rolling 7-day Week Strip (above Check-in Card) */}
      {weekStripDays.length > 0 && (
        <section className="att-week-strip" aria-label={t('checkInCard.weekStripAria')}>
          <div className="att-week-grid">
            {weekStripDays.map((item) => (
              <div key={item.iso} className={`att-week-item ${item.cls}`} title={item.tip}>
                <span className="att-week-dow">{item.dowLabel}</span>
                <span className="att-week-pill">{item.day}</span>
                <span className="att-week-lbl">{item.lbl}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Daily Check-in Card */}
      {loadingToday && !today ? (
        <section className="att-card" aria-busy="true">
          <LoadingState compact message={t('attendance.loadingToday')} />
        </section>
      ) : (
        <CheckInCard
          key={serverTime}
          today={today}
          rules={rules}
          initialServerTime={serverTime}
          onAttendanceUpdated={handleAttendanceUpdated}
          onRequestCorrection={(rec) => openCorrectionModal(rec)}
        />
      )}

      {/* Feature 9 · เหตุการณ์ใกล้ถึง (วันหยุด / วันเกิด) ล่วงหน้าตาม SYSTEM_SETTING.upcoming_alert_days */}
      <UpcomingEventsBanner upcoming={calendarEvents.upcoming} alertDays={calendarEvents.alertDays} />

      {/* Daily Status Calendar Card (Full-width, collapsible) */}
      {calendarData.cells.length > 0 && (
        <section className="att-card" aria-label={t('attendance.dailyCalendar', { label: calendarData.label })}>
          <div className="att-hm-section" style={{ marginTop: 0 }}>
            <div className="att-hm-head att-hm-head--collapsible">
              <div className="att-hm-head-row">
                <strong>{t('attendance.dailyCalendar', { label: calendarData.label })}</strong>
                <button
                  type="button"
                  className={`att-hm-toggle-btn ${showMonthlyCal ? 'is-open' : ''}`}
                  aria-expanded={showMonthlyCal}
                  aria-controls="att-monthly-cal-panel"
                  onClick={toggleMonthlyCal}
                >
                  <span>{showMonthlyCal ? t('checkInCard.hideMonthlyCal') : t('checkInCard.showMonthlyCal')}</span>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>
              </div>

              {showMonthlyCal && (
                /* คำอธิบายใช้ไอคอนและสีเดียวกับป้ายในปฏิทิน (21 ธ.ค. 2569) · ขาดครึ่งเช้า (วงกลมครึ่งดวง) แยกจากขาดงาน (กากบาท) ได้แม้สีแดงเหมือนกัน */
                <div className="att-hm-legend">
                  {[
                    { cls: 't-ok', icon: 'ok', label: t('attendance.legendOnTime') },
                    { cls: 't-out', icon: 'out', label: t('attendance.legendCheckedOut') },
                    { cls: 't-out-early', icon: 'outEarly', label: t('attendance.earlyLeave') },
                    { cls: 't-late', icon: 'late', label: t('attendance.legendLate') },
                    { cls: 't-half', icon: 'half', label: t('attendance.legendHalfMorning') },
                    { cls: 't-bad', icon: 'bad', label: t('attendance.legendAbsent') },
                    { cls: 't-leave', icon: 'leave', label: t('attendance.legendLeave') },
                    { cls: 't-hol', icon: 'holiday', label: t('calendarEvents.holiday') },
                    ...(calendarEvents.isTeamLead
                      ? [
                          { cls: 't-team', icon: 'team', label: t('calendarEvents.teamHoliday') },
                          { cls: 't-team', icon: 'leave', label: t('calendarEvents.teamLeave') },
                        ]
                      : []),
                  ].map((item) => (
                    <span key={item.label}>
                      <i className={`att-hm-legend-icon att-hm-tag--${item.cls}`}>
                        <CalendarIcon type={item.icon} />
                      </i>
                      {item.label}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {showMonthlyCal && (
              <div id="att-monthly-cal-panel">
                <div className="att-hm-grid" aria-label={t('attendance.dailyCalendar', { label: calendarData.label })}>
                  {dowHeaders.map((lbl, idx) => (
                    <div
                      key={lbl}
                      className={`att-hm-dow ${idx === 0 || idx === 6 ? 'att-hm-dow--wknd' : ''}`}
                    >
                      {lbl}
                    </div>
                  ))}

                  {calendarData.cells.map((cell) =>
                    cell.type === 'empty' ? (
                      <div key={cell.key} className="att-hm-cell att-hm-cell--empty" />
                    ) : (
                      <div
                        key={cell.key}
                        className={`att-hm-cell att-hm-cell--${cell.cls}${cell.teamLeaves.length > 0 ? ' att-hm-cell--clickable' : ''}`}
                        title={cell.tip}
                        {...(cell.teamLeaves.length > 0 && {
                          role: 'button',
                          tabIndex: 0,
                          'aria-label': cell.tip,
                          onClick: () => setTeamLeaveDay({ iso: cell.key, leaves: cell.teamLeaves }),
                          onKeyDown: (event) => {
                            if (event.key !== 'Enter' && event.key !== ' ') return
                            event.preventDefault()
                            setTeamLeaveDay({ iso: cell.key, leaves: cell.teamLeaves })
                          },
                        })}
                      >
                        <span className="att-hm-num">{cell.day}</span>
                        {(cell.tags.length > 0 || cell.teamLeaves.length > 0) && (
                          <span
                            className={`att-hm-tags ${cell.tags.length > 1 ? 'att-hm-tags--duo' : ''}`}
                          >
                            {cell.tags.map((tag, i) => (
                              <span
                                key={`${cell.key}-tag-${i}`}
                                className={`att-hm-tag att-hm-tag--${tag.cls}`}
                                title={tag.tip}
                                aria-label={tag.tip}
                              >
                                <CalendarIcon type={tag.icon} />
                              </span>
                            ))}
                            {cell.teamLeaves.length > 0 && <TeamLeaveChip leaves={cell.teamLeaves} />}
                          </span>
                        )}
                      </div>
                    ),
                  )}
                </div>

                <p className="att-card__footer-note" style={{ marginTop: 'var(--space-3)' }}>
                  {t('attendance.calendarRuleNote', { count: lateThreshold, cutoff: lateCutoff })}
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      {/* คำขอแก้เวลา & คำขอออกก่อนเวลา: Mobile รวมเป็น Segmented Tabs + ปุ่มยื่นคำขอปุ่มเดียว · Desktop/Tablet แสดง 2 การ์ดแยกตามเดิม */}
      <div className="att-requests-wrap">
        <div className="att-req-mobile-bar">
          <div
            className="att-req-tabs"
            role="tablist"
            aria-label={t('attendance.reqTabsAria')}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault()
                setReqTab((prev) => (prev === 'correction' ? 'earlyLeave' : 'correction'))
              }
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={reqTab === 'correction'}
              className={`att-req-tab ${reqTab === 'correction' ? 'is-active' : ''}`}
              onClick={() => setReqTab('correction')}
            >
              <span>{t('attendance.reqTabCorrection')}</span>
              {pendingCount > 0 && <span className="att-req-tab__count">{pendingCount}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={reqTab === 'earlyLeave'}
              className={`att-req-tab ${reqTab === 'earlyLeave' ? 'is-active' : ''}`}
              onClick={() => setReqTab('earlyLeave')}
            >
              <span>{t('attendance.reqTabEarlyLeave')}</span>
              {earlyLeavePendingCount > 0 && (
                <span className="att-req-tab__count">{earlyLeavePendingCount}</span>
              )}
            </button>
          </div>
          <button
            type="button"
            className="att-btn att-btn--primary att-req-submit-btn"
            onClick={() => {
              if (reqTab === 'correction') {
                openCorrectionModal(null)
              } else {
                earlyLeaveRef.current?.openModal()
              }
            }}
          >
            {t('attendance.submitRequestShort')}
          </button>
        </div>

        {/* Time Correction Requests */}
        <section
          id="time-corrections"
          className={`att-card att-req-panel ${reqTab === 'correction' ? 'is-active' : ''}`}
          aria-label={t('attendance.tabCorrections')}
        >
          <div className="att-card__header att-req-desktop-head">
            <div>
              <h2 className="att-card__title">
                {t('attendance.tabCorrections')}
                {pendingCount > 0 && (
                  <span className="att-tab__badge" style={{ marginLeft: '8px' }}>
                    {t('attendance.pendingBadge', { count: pendingCount })}
                  </span>
                )}
              </h2>
              <p className="att-card__desc">
                {t('attendance.historyMovedPrefix')}
                <Link to="/profile#attendance-history">{t('attendance.historyMovedLink')}</Link>
              </p>
            </div>
            <button
              type="button"
              className="att-btn att-btn--primary"
              onClick={() => openCorrectionModal(null)}
            >
              {t('attendance.requestCorrectionBtn')}
            </button>
          </div>

          {correctionError && (
            <ErrorMessage error={correctionError} onRetry={loadCorrections} showCode />
          )}

          <DataTable
            columns={correctionColumns}
            rows={correctionRows}
            loading={loadingCorrections}
            emptyMessage={t('attendance.emptyCorrections')}
            mobileStack
          />
        </section>

        {/* คำขอออกก่อนเวลา (16 ธ.ค. 2569) · HR, Admin, Super admin อนุมัติ */}
        <EarlyLeaveRequestsSection
          ref={earlyLeaveRef}
          defaultDate={todayIsoDate}
          workOutTime={rules?.work_out_time || ''}
          onNotify={notify}
          onError={notifyError}
          onPendingCountChange={setEarlyLeavePendingCount}
          className={`att-req-panel ${reqTab === 'earlyLeave' ? 'is-active' : ''}`}
        />
      </div>

      <TimeCorrectionModal
        key={modalState.key}
        open={modalState.open}
        record={modalState.record}
        correction={modalState.correction}
        defaultDate={today?.work_date || ''}
        onClose={closeCorrectionModal}
        onSubmitted={handleCorrectionSubmitted}
        onError={handleCorrectionError}
      />

      {detailCorrection && (
        <RequestDetailModal
          title={t('attendance.correctionDetailTitle')}
          submittedText={t('approvals.submittedOn', { date: formatDateTime(detailCorrection.created_at) })}
          editedAt={detailCorrection.edited_at}
          statusBadge={<CorrectionStatus row={detailCorrection} />}
          tone="time"
          typeLabel={t('approvals.requestTypeLabel')}
          typeName={t('approvals.types.time_correction')}
          facts={[
            {
              key: 'date',
              label: t('approvals.workDateLabel'),
              value: <strong>{formatDate(detailCorrection.work_date)}</strong>,
            },
            ...timeCorrectionParts(correctionTimes(detailCorrection), t).map((p) => ({
              key: p.key,
              label: p.label,
              value: p.changed ? (
                <>
                  {t('approvals.timeFrom')} {p.fromText} → <strong>{p.toText}</strong>
                </>
              ) : (
                <>
                  <strong>{p.toText}</strong> ({p.fromText})
                </>
              ),
            })),
          ]}
          onClose={closeCorrectionDetail}
          actions={
            detailCorrection.status === 'need_reason' || detailCorrection.can_edit || detailCorrection.can_cancel ? (
              <>
                {detailCorrection.status === 'need_reason' && (
                  <button
                    type="button"
                    className="btn btn-primary apr-touch-btn"
                    onClick={() => {
                      setDetailCorrection(null)
                      setReasonTarget(detailCorrection)
                    }}
                  >
                    {t('requestEdit.editBtn')}
                  </button>
                )}
                {detailCorrection.can_cancel && (
                  <button
                    type="button"
                    className="btn btn-danger apr-touch-btn"
                    onClick={() => {
                      setDetailCorrection(null)
                      setCancelTarget(detailCorrection)
                    }}
                  >
                    {t('attendance.cancelRequestBtn')}
                  </button>
                )}
                {detailCorrection.can_edit && (
                  <button
                    type="button"
                    className="btn btn-secondary apr-touch-btn"
                    onClick={() => {
                      setDetailCorrection(null)
                      openCorrectionModal(null, detailCorrection)
                    }}
                  >
                    {t('requestEdit.editBtn')}
                  </button>
                )}
              </>
            ) : null
          }
        >
          <RequestDetailSection title={t('approvals.attachments')}>
            {detailCorrection.attachments?.length > 0 ? (
              <div className="apr-leave-section__files">
                {detailCorrection.attachments.map((a) => (
                  <AttachmentThumb key={a.id} attachment={a} basePath="/v1/me" onError={notifyError} />
                ))}
              </div>
            ) : (
              <span className="att-cell__sub">{t('approvals.noAttachments')}</span>
            )}
          </RequestDetailSection>

          <RequestDetailSection title={t('attendance.colReason')}>
            <p className="apr-leave-section__text">{detailCorrection.reason_detail || '-'}</p>
          </RequestDetailSection>

          {detailCorrection.approver_comment && (
            <RequestDetailSection title={t('attendance.colApproverComment')}>
              <p className="apr-leave-section__text">{detailCorrection.approver_comment}</p>
            </RequestDetailSection>
          )}
        </RequestDetailModal>
      )}

      <EditCorrectionReasonModal
        correction={reasonTarget}
        onClose={() => setReasonTarget(null)}
        onSaved={() => {
          setReasonTarget(null)
          notify(t('timeCorrection.reasonSaved'))
          loadCorrections()
        }}
        onError={notifyError}
      />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={t('attendance.cancelDialogTitle')}
        description={
          cancelTarget
            ? t('attendance.cancelDialogDesc', { date: formatDate(cancelTarget.work_date) })
            : ''
        }
        confirmLabel={t('attendance.cancelConfirm')}
        cancelLabel={t('attendance.cancelKeep')}
        variant="danger"
        loading={canceling}
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancelTarget(null)}
      />

      <TeamLeaveDayModal day={teamLeaveDay} onClose={() => setTeamLeaveDay(null)} />
    </div>
  )
}
