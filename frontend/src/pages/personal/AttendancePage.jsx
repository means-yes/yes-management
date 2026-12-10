import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import AttendanceDevTools from '../../components/attendance/AttendanceDevTools.jsx'
import {
  cancelTimeCorrection,
  formatThaiDate,
  getServerTime,
  getTodayAttendance,
  listMyAttendance,
  listMyTimeCorrections,
  toMappedError,
} from '../../api/attendance.js'
import CheckInCard from '../../components/attendance/CheckInCard.jsx'
import TimeCorrectionModal from '../../components/attendance/TimeCorrectionModal.jsx'
import {
  ConfirmDialog,
  DataTable,
  ErrorMessage,
  StatusBadge,
} from '../../components/common/index.js'
import '../admin/attendance.css'

const ATTENDANCE_STATUS_MAP = {
  on_time: { variant: 'success', label: 'มาตรงเวลา' },
  late: { variant: 'warning', label: 'สาย' },
  absent_half_morning: { variant: 'danger', label: 'ขาดครึ่งเช้า' },
  absent: { variant: 'danger', label: 'ขาดงาน' },
  exempted: { variant: 'info', label: 'ยกเว้นสายแล้ว' },
  on_leave: { variant: 'info', label: 'ลา' },
  not_checked_in: { variant: 'neutral', label: 'ยังไม่ลงเวลา' },
}

const CORRECTION_STATUS_MAP = {
  pending: { variant: 'warning', label: 'รออนุมัติ' },
  approved: { variant: 'success', label: 'อนุมัติแล้ว' },
  rejected: { variant: 'danger', label: 'ปฏิเสธ' },
}

const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
]

const DOW_HEADERS = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']

function buildGaugeSegments(totalSegments) {
  const count = Math.max(totalSegments, 1)
  const cx = 73
  const cy = 74
  const r = 57
  const gapDeg = count > 1 ? Math.min(10, 40 / count) : 0
  const segDeg = (180 - gapDeg * (count - 1)) / count

  return Array.from({ length: count }, (_, idx) => {
    const startDeg = 180 - idx * (segDeg + gapDeg)
    const endDeg = startDeg - segDeg
    const rad1 = (startDeg * Math.PI) / 180
    const rad2 = (endDeg * Math.PI) / 180
    const x1 = cx + r * Math.cos(rad1)
    const y1 = cy - r * Math.sin(rad1)
    const x2 = cx + r * Math.cos(rad2)
    const y2 = cy - r * Math.sin(rad2)
    const largeArc = segDeg > 180 ? 1 : 0
    return {
      idx,
      d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`,
    }
  })
}

function HeatmapIcon({ type }) {
  if (type === 'ok' || type === 'out') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <polyline points="20 6 9 17 4 12" />
      </svg>
    )
  }
  if (type === 'late') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <polyline points="12 7 12 12 15 14" />
      </svg>
    )
  }
  if (type === 'bad') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </svg>
    )
  }
  if (type === 'leave') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
    </svg>
  )
}

export default function AttendancePage() {
  const monthFilterId = useId()
  const statusFilterId = useId()

  const [today, setToday] = useState(null)
  const [serverTime, setServerTime] = useState('')
  const [calendarYear, setCalendarYear] = useState(null)
  const [summary, setSummary] = useState(null)
  const [rules, setRules] = useState(null)
  const [loadingToday, setLoadingToday] = useState(true)
  const [todayError, setTodayError] = useState(null)

  const [activeTab, setActiveTab] = useState('history')
  const [monthFilter, setMonthFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [historyRows, setHistoryRows] = useState([])
  const [historyMeta, setHistoryMeta] = useState({ current_page: 1, last_page: 1, total: 0 })
  const [loadingHistory, setLoadingHistory] = useState(true)
  const [historyError, setHistoryError] = useState(null)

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
    if (monthFilter) return monthFilter
    if (todayIsoDate) return todayIsoDate.slice(0, 7)
    return ''
  }, [monthFilter, todayIsoDate])

  const loadToday = useCallback(async () => {
    setLoadingToday(true)
    setTodayError(null)
    try {
      const res = await getTodayAttendance()
      setToday(res?.data || null)
      setServerTime(res?.meta?.server_time || '')
      setCalendarYear(res?.meta?.calendar_year ?? null)
      setSummary(res?.meta?.summary || null)
      setRules(res?.meta?.rules || null)
    } catch (err) {
      setTodayError(toMappedError(err))
      try {
        const health = await getServerTime()
        if (health?.time) {
          setServerTime((prev) => prev || health.time)
          const parsedYear = Number(health.time.slice(0, 4))
          if (parsedYear > 0) setCalendarYear((prev) => prev ?? parsedYear)
        }
      } catch {
        // ข้ามหากเรียก /api/v1/health ไม่สำเร็จ
      }
    } finally {
      setLoadingToday(false)
    }
  }, [])

  const loadHistory = useCallback(
    async (page = 1) => {
      setLoadingHistory(true)
      setHistoryError(null)
      try {
        const res = await listMyAttendance({
          month: monthFilter,
          status: statusFilter,
          page,
          per_page: 10,
        })
        setHistoryRows(res?.data || [])
        setHistoryMeta({
          current_page: res?.meta?.current_page || 1,
          last_page: res?.meta?.last_page || 1,
          total: res?.meta?.total || 0,
        })
      } catch (err) {
        setHistoryError(toMappedError(err))
      } finally {
        setLoadingHistory(false)
      }
    },
    [monthFilter, statusFilter],
  )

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
      // คงข้อมูลเดิมไว้หากโหลดปฏิทินรายวันไม่สำเร็จ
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
    ;(async () => {
      if (cancelled) return
      await Promise.all([loadToday(), loadCorrections()])
    })()
    return () => {
      cancelled = true
    }
  }, [loadToday, loadCorrections])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (cancelled) return
      await loadHistory(1)
    })()
    return () => {
      cancelled = true
    }
  }, [loadHistory])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (cancelled) return
      await loadCalendarMonth()
    })()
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
    loadHistory(1)
    loadCalendarMonth()
  }, [loadToday, loadHistory, loadCalendarMonth])

  // เครื่องมือทดสอบ: เปลี่ยนเวลาหรือรีเซ็ตแล้วโหลดทุกส่วนใหม่ตามเวลาทดสอบ
  const handleDevToolsChanged = useCallback(() => {
    loadToday()
    loadHistory(1)
    loadCalendarMonth()
    loadCorrections()
  }, [loadToday, loadHistory, loadCalendarMonth, loadCorrections])

  const handleCorrectionSubmitted = useCallback(() => {
    setSuccessBanner('ส่งคำขอแก้ไขเวลาเรียบร้อยแล้ว')
    setActiveTab('corrections')
    loadCorrections()
  }, [loadCorrections])

  const handleConfirmCancel = useCallback(async () => {
    if (!cancelTarget) return
    setCanceling(true)
    setCorrectionError(null)
    try {
      await cancelTimeCorrection(cancelTarget.id)
      setCancelTarget(null)
      setSuccessBanner('ยกเลิกคำขอแก้ไขเวลาเรียบร้อยแล้ว')
      await loadCorrections()
    } catch (err) {
      setCorrectionError(toMappedError(err))
    } finally {
      setCanceling(false)
    }
  }, [cancelTarget, loadCorrections])

  const pendingDatesSet = useMemo(() => {
    const set = new Set()
    for (const item of correctionRows) {
      if (item.status === 'pending' && item.work_date) {
        set.add(item.work_date.slice(0, 10))
      }
    }
    return set
  }, [correctionRows])

  const lateThreshold = rules?.late_threshold_count || 0
  const lateCount = summary?.late_count || 0
  const yearBeLabel = calendarYear ? `ปีปฏิทิน ${calendarYear + 543}` : 'รอบปีปฏิทินปัจจุบัน'
  const gaugeSegments = useMemo(
    () => buildGaugeSegments(lateThreshold > 0 ? lateThreshold : 3),
    [lateThreshold],
  )
  const gaugeNumColor =
    lateThreshold > 0 && lateCount >= lateThreshold
      ? 'var(--gauge-danger)'
      : lateCount > 0
        ? 'var(--gauge-warning)'
        : 'var(--gauge-success)'

  const calendarData = useMemo(() => {
    if (!activeCalendarMonth) return { label: '', cells: [] }
    const [yearStr, monthStr] = activeCalendarMonth.split('-')
    const year = Number(yearStr)
    const month = Number(monthStr)
    if (!year || !month) return { label: '', cells: [] }

    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    const daysInMonth =
      month === 2 ? (isLeap ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31
    // Tomohiko Sakamoto algorithm (pure calendar math — no new Date())
    const t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4]
    const y = month < 3 ? year - 1 : year
    const firstDow = (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + t[month - 1] + 1) % 7
    const rowByDate = new Map()
    for (const r of calendarRows) {
      if (r.work_date) rowByDate.set(r.work_date.slice(0, 10), r)
    }
    if (today?.work_date) {
      rowByDate.set(today.work_date.slice(0, 10), today)
    }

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

      let cls = 'fut'
      let tip = `${d} ${THAI_MONTHS_SHORT[month - 1]} · ยังไม่ถึง`
      let tags = []

      if (rec && rec.status !== 'not_checked_in') {
        const hasOut = Boolean(rec.check_out_at)
        if (rec.status === 'on_leave') {
          cls = 'leave'
          tip = `${d} ${THAI_MONTHS_SHORT[month - 1]} · ลา`
          tags = [{ cls: 't-leave', icon: 'leave', tip: 'ลา' }]
        } else if (rec.status === 'absent' || rec.status === 'absent_half_morning') {
          cls = 'bad'
          const label = rec.status === 'absent' ? 'ขาดงาน' : 'ขาดครึ่งเช้า'
          tip = `${d} ${THAI_MONTHS_SHORT[month - 1]} · ${label}`
          tags = [{ cls: 't-bad', icon: 'bad', tip: label }]
        } else if (rec.status === 'late') {
          cls = 'late'
          tip = `${d} ${THAI_MONTHS_SHORT[month - 1]} · สาย (${rec.check_in_at || '-'}${hasOut ? ` – ${rec.check_out_at}` : ''})`
          tags = [{ cls: 't-late', icon: 'late', tip: `เช็คอินสาย ${rec.check_in_at || ''}` }]
          if (hasOut) tags.push({ cls: 't-out', icon: 'out', tip: `เช็คเอาต์ ${rec.check_out_at}` })
        } else {
          cls = hasOut ? 'ok-full' : 'ok'
          const label = rec.status === 'exempted' ? 'ยกเว้นสายแล้ว' : 'ตรงเวลา'
          tip = `${d} ${THAI_MONTHS_SHORT[month - 1]} · ${label} (${rec.check_in_at || '-'}${hasOut ? ` – ${rec.check_out_at}` : ''})`
          tags = [{ cls: 't-ok', icon: 'ok', tip: `เช็คอิน ${rec.check_in_at || ''}` }]
          if (hasOut) tags.push({ cls: 't-out', icon: 'out', tip: `เช็คเอาต์ ${rec.check_out_at}` })
        }
      } else if (isToday) {
        cls = 'today'
        tip = `${d} ${THAI_MONTHS_SHORT[month - 1]} (วันนี้) · รอเช็คอิน`
        tags = [{ cls: 't-today', icon: 'today', tip: 'รอเช็คอิน' }]
      } else if (isWknd) {
        cls = 'off'
        tip = `${d} ${THAI_MONTHS_SHORT[month - 1]} · วันหยุดสุดสัปดาห์`
      } else if (!isFuture) {
        cls = 'off'
        tip = `${d} ${THAI_MONTHS_SHORT[month - 1]} · ไม่มีบันทึก`
      }

      cells.push({ key: iso, type: 'day', day: d, cls, tip, tags })
    }

    const rem = (firstDow + daysInMonth) % 7
    if (rem !== 0) {
      for (let t = 0; t < 7 - rem; t += 1) {
        cells.push({ key: `blank-end-${t}`, type: 'empty' })
      }
    }

    return {
      label: `${THAI_MONTHS_SHORT[month - 1]} ${year + 543}`,
      cells,
    }
  }, [activeCalendarMonth, calendarRows, today, todayIsoDate])

  const historyColumns = useMemo(
    () => [
      {
        key: 'work_date',
        label: 'วันที่',
        render: (row) => formatThaiDate(row.work_date),
      },
      {
        key: 'check_in_at',
        label: 'เวลาเข้า',
        render: (row) => (row.check_in_at ? `${row.check_in_at} น.` : '-'),
      },
      {
        key: 'check_out_at',
        label: 'เวลาออก',
        render: (row) => (row.check_out_at ? `${row.check_out_at} น.` : '-'),
      },
      {
        key: 'location_label',
        label: 'จุดเช็กอิน / IP',
        render: (row) => (
          <div className="att-cell-stack">
            <span>{row.location_label || '-'}</span>
            {row.wifi_ip_masked && <span className="att-cell-sub">{row.wifi_ip_masked}</span>}
          </div>
        ),
      },
      {
        key: 'status',
        label: 'สถานะ',
        render: (row) => {
          const info = ATTENDANCE_STATUS_MAP[row.status] || ATTENDANCE_STATUS_MAP.not_checked_in
          return <StatusBadge variant={info.variant} label={info.label} />
        },
      },
      {
        key: 'late_exemption_reason',
        label: 'หมายเหตุยกเว้นสาย',
        render: (row) => row.late_exemption_reason || '-',
      },
      {
        key: 'actions',
        label: 'จัดการ',
        align: 'right',
        render: (row) => {
          const iso = row.work_date ? row.work_date.slice(0, 10) : ''
          if (iso && pendingDatesSet.has(iso)) {
            return <StatusBadge variant="warning" label="ส่งขอแก้แล้ว" />
          }
          if (row.status === 'not_checked_in') {
            return '-'
          }
          return (
            <button
              type="button"
              className="att-btn att-btn--secondary att-btn--sm"
              onClick={() => openCorrectionModal(row)}
            >
              ขอแก้เวลา
            </button>
          )
        },
      },
    ],
    [openCorrectionModal, pendingDatesSet],
  )

  const correctionColumns = useMemo(
    () => [
      {
        key: 'work_date',
        label: 'วันที่ขอแก้',
        render: (row) => formatThaiDate(row.work_date),
      },
      {
        key: 'time_diff',
        label: 'เวลาเดิม → เวลาที่ขอแก้',
        render: (row) => (
          <div className="att-cell-stack">
            <span className="att-cell-sub">
              เดิม: {row.original_in_time || '-'} – {row.original_out_time || '-'}
            </span>
            <span>
              ขอแก้: {row.requested_in_time || '-'} – {row.requested_out_time || '-'}
            </span>
          </div>
        ),
      },
      {
        key: 'reason_detail',
        label: 'เหตุผล',
        render: (row) => row.reason_detail || '-',
      },
      {
        key: 'status',
        label: 'สถานะ',
        render: (row) => {
          const info = CORRECTION_STATUS_MAP[row.status] || CORRECTION_STATUS_MAP.pending
          return <StatusBadge variant={info.variant} label={info.label} />
        },
      },
      {
        key: 'approver_comment',
        label: 'ความเห็นผู้อนุมัติ (CEO)',
        render: (row) => row.approver_comment || '-',
      },
      {
        key: 'actions',
        label: 'จัดการ',
        align: 'right',
        render: (row) =>
          row.status === 'pending' ? (
            <button
              type="button"
              className="att-btn att-btn--danger att-btn--sm"
              onClick={() => setCancelTarget(row)}
            >
              ยกเลิกคำขอ
            </button>
          ) : (
            '-'
          ),
      },
    ],
    [],
  )

  return (
    <div className="att-page">
      {successBanner && (
        <div className="att-banner att-banner--success" role="status" aria-live="polite">
          <span>{successBanner}</span>
          <button
            type="button"
            className="att-btn att-btn--secondary att-btn--sm"
            onClick={() => setSuccessBanner('')}
          >
            ปิด
          </button>
        </div>
      )}

      {todayError && <ErrorMessage error={todayError} onRetry={loadToday} showCode />}

      {/* เครื่องมือทดสอบ: ไม่ถูกรวมในเวอร์ชันที่ build ใช้งานจริง */}
      {import.meta.env.DEV && (
        <AttendanceDevTools onChanged={handleDevToolsChanged} locations={rules?.checkin_locations ?? []} />
      )}

      {/* Section 1: CheckInCard + Gauge, Mini KPI & Monthly Heatmap */}
      <div className="att-top-grid">
        {loadingToday && !today ? (
          <section className="att-card" aria-busy="true">
            <p className="att-card__desc">กำลังโหลดข้อมูลการลงเวลา...</p>
          </section>
        ) : (
          <CheckInCard
            // เวลาเซิร์ฟเวอร์เปลี่ยน (เช่น ตั้งเวลาทดสอบ) ให้สร้างการ์ดใหม่ นาฬิกาจะเริ่มจากเวลาใหม่
            key={serverTime}
            today={today}
            rules={rules}
            initialServerTime={serverTime}
            onAttendanceUpdated={handleAttendanceUpdated}
            onRequestCorrection={(rec) => openCorrectionModal(rec)}
          />
        )}

        <section className="att-card att-summary-card" aria-label="สรุปการลงเวลาและสายสะสมของฉัน">
          <div className="att-card__header">
            <div>
              <h2 className="att-card__title">สรุปการลงเวลาและสายสะสมของฉัน</h2>
              <p className="att-card__desc">นับจำนวนครั้งสายสะสมตามกติกาบริษัท ({yearBeLabel})</p>
            </div>
            {lateThreshold > 0 && (
              <StatusBadge
                variant={
                  lateCount >= lateThreshold ? 'danger' : lateCount > 0 ? 'warning' : 'success'
                }
                label={`สายสะสม ${lateCount} / ${lateThreshold} ครั้ง`}
              />
            )}
          </div>

          <div className="att-viz-row">
            <div className="att-gauge-box">
              <svg
                viewBox="0 0 146 86"
                role="img"
                aria-label={`สายสะสม ${lateCount} จาก ${lateThreshold || '-'} ครั้ง`}
              >
                {gaugeSegments.map((seg) => {
                  const isUsed = seg.idx < lateCount
                  const stroke = isUsed
                    ? lateCount >= lateThreshold
                      ? 'var(--hm-tag-bad)'
                      : 'var(--hm-tag-late)'
                    : 'var(--border-color)'
                  return (
                    <path
                      key={seg.idx}
                      d={seg.d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth="12"
                      strokeLinecap="round"
                    />
                  )
                })}
              </svg>
              <div className="att-gauge-center">
                <span className="att-gauge-num" style={{ color: gaugeNumColor }}>
                  {lateThreshold > 0 ? `${lateCount} / ${lateThreshold}` : lateCount}
                </span>
                <span className="att-gauge-lbl">
                  {lateThreshold > 0 && lateCount >= lateThreshold
                    ? 'ครบเกณฑ์ขาดครึ่งเช้า'
                    : 'สายสะสม'}
                </span>
              </div>
            </div>

            <div className="att-viz-right">
              <div className="att-mini-kpi-grid">
                <div className="att-mini-kpi">
                  <span className="att-mini-kpi__label">มาตรงเวลา</span>
                  <span className="att-mini-kpi__value att-mini-kpi__value--success">
                    {summary?.on_time_count ?? '-'}
                  </span>
                </div>
                <div className="att-mini-kpi">
                  <span className="att-mini-kpi__label">สายสะสม</span>
                  <span className="att-mini-kpi__value att-mini-kpi__value--warning">
                    {lateThreshold > 0 ? `${lateCount} / ${lateThreshold}` : (summary?.late_count ?? '-')}
                  </span>
                </div>
                <div className="att-mini-kpi">
                  <span className="att-mini-kpi__label">ขาดครึ่งเช้า</span>
                  <span className="att-mini-kpi__value att-mini-kpi__value--danger">
                    {summary?.absent_half_morning_count ?? '-'}
                  </span>
                </div>
                <div className="att-mini-kpi">
                  <span className="att-mini-kpi__label">ขาดงาน</span>
                  <span className="att-mini-kpi__value">
                    {summary?.absent_count ?? '-'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {calendarData.cells.length > 0 && (
            <div className="att-hm-section">
              <div className="att-hm-head">
                <strong>ปฏิทินสถานะรายวัน ({calendarData.label})</strong>
                <div className="att-hm-legend">
                  <span>
                    <i className="att-hm-dot att-hm-dot--ok" />
                    เช็คอินตรงเวลา
                  </span>
                  <span>
                    <i className="att-hm-dot att-hm-dot--out" />
                    เช็คเอาต์แล้ว
                  </span>
                  <span>
                    <i className="att-hm-dot att-hm-dot--late" />
                    สาย
                  </span>
                  <span>
                    <i className="att-hm-dot att-hm-dot--bad" />
                    ขาด
                  </span>
                  <span>
                    <i className="att-hm-dot att-hm-dot--leave" />
                    ลา
                  </span>
                </div>
              </div>

              <div className="att-hm-grid" aria-label={`ปฏิทินสถานะรายวัน ${calendarData.label}`}>
                {DOW_HEADERS.map((lbl, idx) => (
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
                              <HeatmapIcon type={tag.icon} />
                            </span>
                          ))}
                        </span>
                      )}
                    </div>
                  ),
                )}
              </div>
            </div>
          )}

          <div className="att-rules-box">
            <h3 className="att-rules-box__title">กติกาการลงเวลาของฉัน (อ่านจากระบบ)</h3>
            <ul className="att-rules-list">
              <li>
                เวลาทำงาน:{' '}
                <strong>
                  {rules?.work_in_time && rules?.work_out_time
                    ? `${rules.work_in_time}–${rules.work_out_time} น.`
                    : '-'}
                </strong>
              </li>
              <li>
                เปิดรับเช็คอิน:{' '}
                <strong>{rules?.checkin_open_time ? `${rules.checkin_open_time} น.` : '-'}</strong>
              </li>
              <li>
                เกณฑ์ขาดครึ่งเช้า:{' '}
                <strong>
                  {rules?.late_cutoff_time ? `หลัง ${rules.late_cutoff_time} น.` : '-'}
                </strong>
              </li>
              <li>
                รัศมี GPS สำนักงาน:{' '}
                <strong>
                  {typeof rules?.radius_m === 'number' ? `${rules.radius_m} เมตร` : '-'}
                </strong>
              </li>
            </ul>
          </div>
        </section>
      </div>

      {/* Section 2: Unified History & Time Correction Card */}
      <section className="att-card" aria-label="ประวัติลงเวลาและคำขอแก้ไขเวลาของฉัน">
        <div className="att-card__header">
          <div>
            <h2 className="att-card__title">ประวัติลงเวลาและคำขอแก้ไขเวลาของฉัน</h2>
            <p className="att-card__desc">กด "ขอแก้เวลา" ในแถวที่ต้องการแก้ไขได้ทันที</p>
          </div>
          <button
            type="button"
            className="att-btn att-btn--primary"
            onClick={() => openCorrectionModal(null)}
          >
            + ขอแก้ไขเวลา
          </button>
        </div>

        <div className="att-tabs" role="tablist" aria-label="แท็บประวัติและคำขอแก้ไขเวลา">
          <button
            type="button"
            role="tab"
            id="tab-my-history"
            aria-selected={activeTab === 'history'}
            aria-controls="panel-my-history"
            className={`att-tab ${activeTab === 'history' ? 'att-tab--active' : ''}`}
            onClick={() => setActiveTab('history')}
          >
            ประวัติลงเวลาของฉัน
          </button>
          <button
            type="button"
            role="tab"
            id="tab-my-corrections"
            aria-selected={activeTab === 'corrections'}
            aria-controls="panel-my-corrections"
            className={`att-tab ${activeTab === 'corrections' ? 'att-tab--active' : ''}`}
            onClick={() => setActiveTab('corrections')}
          >
            คำขอแก้ไขเวลาของฉัน
            {pendingCount > 0 && <span className="att-tab__badge">{pendingCount} รออนุมัติ</span>}
          </button>
        </div>

        {activeTab === 'history' ? (
          <div id="panel-my-history" role="tabpanel" aria-labelledby="tab-my-history">
            {historyError && (
              <ErrorMessage error={historyError} onRetry={() => loadHistory(1)} showCode />
            )}

            <div className="att-filter-bar" style={{ marginBottom: 'var(--space-4)' }}>
              <div className="att-filter-item">
                <label className="att-filter-label" htmlFor={monthFilterId}>
                  เดือน
                </label>
                <input
                  id={monthFilterId}
                  type="month"
                  className="att-input"
                  value={monthFilter}
                  onChange={(e) => setMonthFilter(e.target.value)}
                />
              </div>
              <div className="att-filter-item">
                <label className="att-filter-label" htmlFor={statusFilterId}>
                  สถานะ
                </label>
                <select
                  id={statusFilterId}
                  className="att-select"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">ทุกสถานะ</option>
                  <option value="on_time">มาตรงเวลา</option>
                  <option value="late">สาย</option>
                  <option value="absent_half_morning">ขาดครึ่งเช้า</option>
                  <option value="absent">ขาดงาน / ลืมลงเวลา</option>
                  <option value="exempted">ยกเว้นสายแล้ว</option>
                </select>
              </div>
            </div>

            <DataTable
              columns={historyColumns}
              rows={historyRows}
              loading={loadingHistory}
              emptyMessage="ไม่พบประวัติการลงเวลาในช่วงเวลาหรือเงื่อนไขที่เลือก"
              pagination={{
                page: historyMeta.current_page,
                totalPages: historyMeta.last_page,
                total: historyMeta.total,
                onPageChange: (nextPage) => loadHistory(nextPage),
              }}
            />
          </div>
        ) : (
          <div id="panel-my-corrections" role="tabpanel" aria-labelledby="tab-my-corrections">
            {correctionError && (
              <ErrorMessage error={correctionError} onRetry={loadCorrections} showCode />
            )}
            <DataTable
              columns={correctionColumns}
              rows={correctionRows}
              loading={loadingCorrections}
              emptyMessage="ยังไม่มีรายการคำขอแก้ไขเวลา"
            />
          </div>
        )}
      </section>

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
        title="ยืนยันยกเลิกคำขอแก้ไขเวลา"
        message={
          cancelTarget
            ? `ต้องการยกเลิกคำขอแก้ไขเวลาของวันที่ ${formatThaiDate(cancelTarget.work_date)} ใช่หรือไม่`
            : ''
        }
        confirmLabel="ยืนยันยกเลิก"
        cancelLabel="กลับ"
        variant="danger"
        loading={canceling}
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  )
}
