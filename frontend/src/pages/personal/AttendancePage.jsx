import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import AttendanceDevTools from '../../components/attendance/AttendanceDevTools.jsx'
import {
  cancelTimeCorrection,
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
import { formatDate } from '../attendanceFormat.js'
import '../admin/attendance.css'

const CORRECTION_STATUS_MAP = {
  pending: { variant: 'warning', label: 'Pending' },
  approved: { variant: 'success', label: 'Approved' },
  rejected: { variant: 'danger', label: 'Rejected' },
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DOW_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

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

  const handleDevToolsChanged = useCallback(() => {
    loadToday()
    loadCalendarMonth()
    loadCorrections()
  }, [loadToday, loadCalendarMonth, loadCorrections])

  const handleCorrectionSubmitted = useCallback(() => {
    setSuccessBanner('Time correction request submitted successfully.')
    loadCorrections()
  }, [loadCorrections])

  const handleConfirmCancel = useCallback(async () => {
    if (!cancelTarget) return
    setCanceling(true)
    setCorrectionError(null)
    try {
      await cancelTimeCorrection(cancelTarget.id)
      setCancelTarget(null)
      setSuccessBanner('Time correction request cancelled.')
      await loadCorrections()
    } catch (err) {
      setCorrectionError(toMappedError(err))
    } finally {
      setCanceling(false)
    }
  }, [cancelTarget, loadCorrections])

  const calendarData = useMemo(() => {
    if (!activeCalendarMonth) return { label: '', cells: [] }
    const [yearStr, monthStr] = activeCalendarMonth.split('-')
    const year = Number(yearStr)
    const month = Number(monthStr)
    if (!year || !month) return { label: '', cells: [] }

    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    const daysInMonth =
      month === 2 ? (isLeap ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31
    const t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4]
    const y = month < 3 ? year - 1 : year
    const firstDow =
      (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + t[month - 1] + 1) % 7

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
      let tip = `${formatDate(iso)} · Upcoming`
      let tags = []

      if (rec && rec.status !== 'not_checked_in') {
        const hasOut = Boolean(rec.check_out_at)
        if (rec.status === 'on_leave') {
          cls = 'leave'
          tip = `${formatDate(iso)} · On Leave`
          tags = [{ cls: 't-leave', icon: 'leave', tip: 'On Leave' }]
        } else if (rec.status === 'absent' || rec.status === 'absent_half_morning') {
          cls = 'bad'
          const label = rec.status === 'absent' ? 'Absent' : 'Half-day Absent'
          tip = `${formatDate(iso)} · ${label}`
          tags = [{ cls: 't-bad', icon: 'bad', tip: label }]
        } else if (rec.status === 'late') {
          cls = 'late'
          tip = `${formatDate(iso)} · Late (${rec.check_in_at || '-'}${hasOut ? ` – ${rec.check_out_at}` : ''})`
          tags = [{ cls: 't-late', icon: 'late', tip: `Late ${rec.check_in_at || ''}` }]
          if (hasOut) tags.push({ cls: 't-out', icon: 'out', tip: `Check-out ${rec.check_out_at}` })
        } else {
          cls = hasOut ? 'ok-full' : 'ok'
          const label = rec.status === 'exempted' ? 'Late Exempted' : 'On Time'
          tip = `${formatDate(iso)} · ${label} (${rec.check_in_at || '-'}${hasOut ? ` – ${rec.check_out_at}` : ''})`
          tags = [{ cls: 't-ok', icon: 'ok', tip: `Check-in ${rec.check_in_at || ''}` }]
          if (hasOut) tags.push({ cls: 't-out', icon: 'out', tip: `Check-out ${rec.check_out_at}` })
        }
      } else if (isToday) {
        cls = 'today'
        tip = `${formatDate(iso)} (Today) · Pending Check-in`
        tags = [{ cls: 't-today', icon: 'today', tip: 'Pending Check-in' }]
      } else if (isWknd) {
        cls = 'off'
        tip = `${formatDate(iso)} · Weekend`
      } else if (!isFuture) {
        cls = 'off'
        tip = `${formatDate(iso)} · No Record`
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
      label: `${MONTHS_SHORT[month - 1]} ${year}`,
      cells,
    }
  }, [activeCalendarMonth, calendarRows, today, todayIsoDate])

  const lateThreshold = rules?.late_threshold_count || 3
  const lateCutoff = rules?.late_cutoff_time || '09:40'

  const correctionColumns = useMemo(
    () => [
      {
        key: 'work_date',
        label: 'Date',
        render: (row) => formatDate(row.work_date),
      },
      {
        key: 'time_diff',
        label: 'Original → Requested',
        render: (row) => (
          <div className="att-cell-stack">
            <span className="att-cell-sub">
              Original: {row.original_in_time || '-'} – {row.original_out_time || '-'}
            </span>
            <span>
              Requested: {row.requested_in_time || '-'} – {row.requested_out_time || '-'}
            </span>
          </div>
        ),
      },
      {
        key: 'reason_detail',
        label: 'Reason',
        render: (row) => row.reason_detail || '-',
      },
      {
        key: 'status',
        label: 'Status',
        render: (row) => {
          const info = CORRECTION_STATUS_MAP[row.status] || CORRECTION_STATUS_MAP.pending
          return <StatusBadge variant={info.variant} label={info.label} />
        },
      },
      {
        key: 'approver_comment',
        label: 'Approver Comment',
        render: (row) => row.approver_comment || '-',
      },
      {
        key: 'actions',
        label: 'Action',
        align: 'right',
        render: (row) =>
          row.status === 'pending' ? (
            <button
              type="button"
              className="att-btn att-btn--danger att-btn--sm"
              onClick={() => setCancelTarget(row)}
            >
              Cancel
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
            Close
          </button>
        </div>
      )}

      {todayError && <ErrorMessage error={todayError} onRetry={loadToday} showCode />}

      {import.meta.env.DEV && <AttendanceDevTools onChanged={handleDevToolsChanged} />}

      {/* Daily Check-in Card */}
      {loadingToday && !today ? (
        <section className="att-card" aria-busy="true">
          <p className="att-card__desc">Loading daily attendance...</p>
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

      {/* Daily Status Calendar Card (Full-width) */}
      {calendarData.cells.length > 0 && (
        <section className="att-card" aria-label={`Daily Status Calendar ${calendarData.label}`}>
          <div className="att-hm-section" style={{ marginTop: 0 }}>
            <div className="att-hm-head">
              <strong>Daily Status Calendar ({calendarData.label})</strong>
              <div className="att-hm-legend">
                <span>
                  <i className="att-hm-dot att-hm-dot--ok" />
                  On Time
                </span>
                <span>
                  <i className="att-hm-dot att-hm-dot--out" />
                  Checked Out
                </span>
                <span>
                  <i className="att-hm-dot att-hm-dot--late" />
                  Late
                </span>
                <span>
                  <i className="att-hm-dot att-hm-dot--bad" />
                  Absent
                </span>
                <span>
                  <i className="att-hm-dot att-hm-dot--leave" />
                  Leave
                </span>
              </div>
            </div>

            <div className="att-hm-grid" aria-label={`Daily status calendar ${calendarData.label}`}>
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

          <p className="att-card__footer-note" style={{ marginTop: 'var(--space-3)' }}>
            Late ({lateThreshold} times = Half-day Absent) · &ge; {lateCutoff} = Half-day Absent ·
            Exempted lates do not count toward quota
          </p>
        </section>
      )}

      {/* Time Correction Requests */}
      <section className="att-card" aria-label="My Time Correction Requests">
        <div className="att-card__header">
          <div>
            <h2 className="att-card__title">
              Time Correction Requests
              {pendingCount > 0 && (
                <span className="att-tab__badge" style={{ marginLeft: '8px' }}>
                  {pendingCount} Pending
                </span>
              )}
            </h2>
            <p className="att-card__desc">
              View your full attendance history and accumulated late count in{' '}
              <Link to="/profile">Profile → About</Link>.
            </p>
          </div>
          <button
            type="button"
            className="att-btn att-btn--primary"
            onClick={() => openCorrectionModal(null)}
          >
            + Request Time Correction
          </button>
        </div>

        {correctionError && (
          <ErrorMessage error={correctionError} onRetry={loadCorrections} showCode />
        )}

        <DataTable
          columns={correctionColumns}
          rows={correctionRows}
          loading={loadingCorrections}
          emptyMessage="No time correction requests found."
        />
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
        title="Cancel Time Correction Request"
        description={
          cancelTarget
            ? `Are you sure you want to cancel the time correction request for ${formatDate(cancelTarget.work_date)}?`
            : ''
        }
        confirmLabel="Cancel Request"
        cancelLabel="Keep"
        variant="danger"
        loading={canceling}
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  )
}
