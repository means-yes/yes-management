import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  cancelTimeCorrection,
  getServerTime,
  getTodayAttendance,
  listMyAttendance,
  listMyTimeCorrections,
  toMappedError,
} from '../../api/attendance.js'
import CheckInCard from '../../components/attendance/CheckInCard.jsx'
import EarlyLeaveRequestsSection from '../../components/attendance/EarlyLeaveRequestsSection.jsx'
import TimeCorrectionModal from '../../components/attendance/TimeCorrectionModal.jsx'
import CalendarIcon from '../../components/calendar/CalendarIcon.jsx'
import UpcomingEventsBanner from '../../components/calendar/UpcomingEventsBanner.jsx'
import { LoadingState } from '../../components/common/index.js'
import { groupEventsByDate, useMyCalendarEvents } from '../../components/calendar/useCalendarEvents.js'
import {
  ConfirmDialog,
  DataTable,
  ErrorMessage,
  StatusBadge,
  Toast,
} from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate } from '../attendanceFormat.js'
import '../admin/attendance.css'

// ชื่อสถานะคำขออ่านจาก i18n attendance.correctionStatus.<status>
const CORRECTION_VARIANTS = { pending: 'warning', approved: 'success', rejected: 'danger' }

const MONTHS_SHORT = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  th: ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'],
}

const DOW_HEADERS = {
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  th: ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'],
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

  const [correctionRows, setCorrectionRows] = useState([])
  const [pendingCount, setPendingCount] = useState(0)
  const [loadingCorrections, setLoadingCorrections] = useState(true)
  const [correctionError, setCorrectionError] = useState(null)

  const [modalState, setModalState] = useState({ open: false, record: null, key: 0 })
  const [cancelTarget, setCancelTarget] = useState(null)
  const [canceling, setCanceling] = useState(false)
  const [successBanner, setSuccessBanner] = useState('')

  const todayIsoDate = useMemo(() => {
    if (today?.work_date) return today.work_date.slice(0, 10)
    if (serverTime && serverTime.length >= 10) return serverTime.slice(0, 10)
    return ''
  }, [today, serverTime])

  const activeCalendarMonth = useMemo(() => {
    return todayIsoDate ? todayIsoDate.slice(0, 7) : ''
  }, [todayIsoDate])

  // Feature 9 · ปฏิทินรวม: วันหยุดของตนเอง (แหล่งเดียวกับที่ปิด check in) ไม่เห็นวันหยุดของคนอื่น
  // ยกเว้นหัวหน้าทีมเห็นวันหยุดเพิ่มเติมของสมาชิกทีม (team_holiday) และเหตุการณ์ใกล้ถึง
  const calendarEvents = useMyCalendarEvents(
    activeCalendarMonth ? Number(activeCalendarMonth.slice(0, 4)) : null,
    activeCalendarMonth ? Number(activeCalendarMonth.slice(5, 7)) : null,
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
      })
      setCalendarRows(res?.data || [])
    } catch {
      // Keep existing calendar rows on error
    }
  }, [activeCalendarMonth])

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
          : rows.filter((item) => item.status === 'pending').length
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

  const openCorrectionModal = useCallback((record = null) => {
    setModalState((prev) => ({
      open: true,
      record,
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
    setSuccessBanner(t('attendance.submittedSuccess'))
    loadCorrections()
  }, [loadCorrections, t])

  const handleConfirmCancel = useCallback(async () => {
    if (!cancelTarget) return
    setCanceling(true)
    setCorrectionError(null)
    try {
      await cancelTimeCorrection(cancelTarget.id)
      setCancelTarget(null)
      setSuccessBanner(t('attendance.cancelledSuccess'))
      await loadCorrections()
    } catch (err) {
      setCorrectionError(toMappedError(err))
    } finally {
      setCanceling(false)
    }
  }, [cancelTarget, loadCorrections, t])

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
    if (today?.work_date) {
      rowByDate.set(today.work_date.slice(0, 10), today)
    }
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
        if (rec.status === 'on_leave') {
          cls = 'leave'
          tip = `${dateStr} · ${t('attendance.status.on_leave')}`
          tags = [{ cls: 't-leave', icon: 'leave', tip: t('attendance.status.on_leave') }]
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

      cells.push({ key: iso, type: 'day', day: d, cls, tip, tags })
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

  // ค่ากติกาอ่านจาก Backend เท่านั้น ไม่มีค่าสำรองแบบ hard-code
  const lateThreshold = rules?.late_threshold_count ?? '-'
  const lateCutoff = rules?.late_cutoff_time || '-'

  const correctionColumns = useMemo(
    () => [
      {
        key: 'work_date',
        label: t('attendance.colReqDate'),
        render: (row) => formatDate(row.work_date),
      },
      {
        key: 'time_diff',
        label: t('attendance.colTimeDiff'),
        render: (row) => (
          <div className="att-cell-stack">
            <span className="att-cell-sub">
              {t('attendance.original')}: {row.original_in_time || '-'} – {row.original_out_time || '-'}
            </span>
            <span>
              {t('attendance.requested')}: {row.requested_in_time || '-'} – {row.requested_out_time || '-'}
            </span>
          </div>
        ),
      },
      {
        key: 'reason_detail',
        label: t('attendance.colReason'),
        render: (row) => row.reason_detail || '-',
      },
      {
        key: 'status',
        label: t('attendance.statusLabel'),
        render: (row) => {
          const key = CORRECTION_VARIANTS[row.status] ? row.status : 'pending'
          return <StatusBadge variant={CORRECTION_VARIANTS[key]} label={t(`attendance.correctionStatus.${key}`)} />
        },
      },
      {
        key: 'approver_comment',
        label: t('attendance.colApproverComment'),
        render: (row) => row.approver_comment || '-',
      },
      {
        key: 'actions',
        label: t('attendance.colAction'),
        align: 'right',
        render: (row) =>
          row.status === 'pending' ? (
            <button
              type="button"
              className="att-btn att-btn--danger att-btn--sm"
              onClick={() => setCancelTarget(row)}
            >
              {t('attendance.cancelRequestBtn')}
            </button>
          ) : (
            '-'
          ),
      },
    ],
    [t],
  )

  return (
    <div className="att-page">
      <Toast message={successBanner} onClose={() => setSuccessBanner('')} />

      {todayError && <ErrorMessage error={todayError} onRetry={loadToday} showCode />}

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

      {/* Daily Status Calendar Card (Full-width) */}
      {calendarData.cells.length > 0 && (
        <section className="att-card" aria-label={t('attendance.dailyCalendar', { label: calendarData.label })}>
          <div className="att-hm-section" style={{ marginTop: 0 }}>
            <div className="att-hm-head">
              <strong>{t('attendance.dailyCalendar', { label: calendarData.label })}</strong>
              {/* คำอธิบายใช้ไอคอนและสีเดียวกับป้ายในปฏิทิน (21 ธ.ค. 2569) · ขาดครึ่งเช้า (วงกลมครึ่งดวง) แยกจากขาดงาน (กากบาท) ได้แม้สีแดงเหมือนกัน */}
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
                  ...(calendarEvents.isTeamLead ? [{ cls: 't-team', icon: 'team', label: t('calendarEvents.teamHoliday') }] : []),
                ].map((item) => (
                  <span key={item.label}>
                    <i className={`att-hm-legend-icon att-hm-tag--${item.cls}`}>
                      <CalendarIcon type={item.icon} />
                    </i>
                    {item.label}
                  </span>
                ))}
              </div>
            </div>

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
                    className={`att-hm-cell att-hm-cell--${cell.cls}`}
                    title={cell.tip}
                  >
                    <span className="att-hm-num">{cell.day}</span>
                    {cell.tags.length > 0 && (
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
                      </span>
                    )}
                  </div>
                ),
              )}
            </div>
          </div>

          <p className="att-card__footer-note" style={{ marginTop: 'var(--space-3)' }}>
            {t('attendance.calendarRuleNote', { count: lateThreshold, cutoff: lateCutoff })}
          </p>
        </section>
      )}

      {/* Time Correction Requests */}
      <section className="att-card" aria-label={t('attendance.tabCorrections')}>
        <div className="att-card__header">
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
        />
      </section>

      {/* คำขอออกก่อนเวลา (16 ธ.ค. 2569) · HR, Admin, Super admin อนุมัติ */}
      <EarlyLeaveRequestsSection
        defaultDate={todayIsoDate}
        workOutTime={rules?.work_out_time || ''}
        onNotify={setSuccessBanner}
      />

      <TimeCorrectionModal
        key={modalState.key}
        open={modalState.open}
        record={modalState.record}
        defaultDate={today?.work_date || ''}
        onClose={closeCorrectionModal}
        onSubmitted={handleCorrectionSubmitted}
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
    </div>
  )
}
