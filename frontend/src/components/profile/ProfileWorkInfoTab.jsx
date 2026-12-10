import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import {
  getTodayAttendance,
  listMyAttendance,
  toMappedError,
} from '../../api/attendance.js'
import { DataTable, ErrorMessage, StatusBadge } from '../common/index.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import '../../pages/admin/attendance.css'
import { getMyLeaveQuotas, normalizeLeaveQuotaError } from '../../api/leaveQuota.js'
import LeaveQuotaCards from '../leave/LeaveQuotaCards.jsx'

const ATTENDANCE_STATUS_MAP = {
  on_time: { variant: 'success', label: 'On Time' },
  late: { variant: 'warning', label: 'Late' },
  absent_half_morning: { variant: 'danger', label: 'Half-day Absent' },
  absent: { variant: 'danger', label: 'Absent' },
  exempted: { variant: 'info', label: 'Late Exempted' },
  on_leave: { variant: 'info', label: 'On Leave' },
  not_checked_in: { variant: 'neutral', label: 'Not Checked In' },
}

const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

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

export default function ProfileWorkInfoTab() {
  const monthFilterId = useId()
  const statusFilterId = useId()



  const [today, setToday] = useState(null)
  const [summary, setSummary] = useState(null)
  const [rules, setRules] = useState(null)
  const [loadingSummary, setLoadingSummary] = useState(true)
  const [summaryError, setSummaryError] = useState(null)

  const [monthFilter, setMonthFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [historyRows, setHistoryRows] = useState([])
  const [historyMeta, setHistoryMeta] = useState({ current_page: 1, last_page: 1, total: 0 })
  const [loadingHistory, setLoadingHistory] = useState(true)
  const [historyError, setHistoryError] = useState(null)
  const [quotas, setQuotas] = useState([])
  const [quotaYear, setQuotaYear] = useState(null)
  const [loadingQuotas, setLoadingQuotas] = useState(true)
  const [quotaError, setQuotaError] = useState(null)

  const loadQuotas = useCallback(async () => {
    setLoadingQuotas(true)
    setQuotaError(null)
    try {
      const res = await getMyLeaveQuotas()
      setQuotas(res?.data?.quotas || [])
      setQuotaYear(res?.data?.year ?? null)
    } catch (err) {
      setQuotaError(normalizeLeaveQuotaError(err))
    } finally {
      setLoadingQuotas(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) loadQuotas()
    })
    return () => {
      cancelled = true
    }
  }, [loadQuotas])

  const loadSummary = useCallback(async () => {
    setLoadingSummary(true)
    setSummaryError(null)
    try {
      const res = await getTodayAttendance()
      setToday(res?.data || null)
      setSummary(res?.meta?.summary || null)
      setRules(res?.meta?.rules || null)
    } catch (err) {
      setSummaryError(toMappedError(err))
    } finally {
      setLoadingSummary(false)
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

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) loadSummary()
    })
    return () => {
      cancelled = true
    }
  }, [loadSummary])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) loadHistory(1)
    })
    return () => {
      cancelled = true
    }
  }, [loadHistory])

  const monthYearLabel = useMemo(() => {
    const iso = today?.work_date?.slice(0, 10)
    if (!iso) return 'Current Month'
    const [y, m] = iso.split('-').map(Number)
    if (!y || !m || !MONTHS_LONG[m - 1]) return 'Current Month'
    return `${MONTHS_LONG[m - 1]} ${y}`
  }, [today])

  const lateThreshold = rules?.late_threshold_count || 3
  const lateCount = summary?.late_count ?? 0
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

  const historyColumns = useMemo(
    () => [
      {
        key: 'work_date',
        label: 'Date',
        render: (row) => formatDate(row.work_date),
      },
      {
        key: 'check_in_at',
        label: 'Check-in',
        render: (row) => row.check_in_at || '-',
      },
      {
        key: 'check_out_at',
        label: 'Check-out',
        render: (row) => row.check_out_at || '-',
      },
      {
        key: 'location_label',
        label: 'Location',
        render: (row) => row.location_label || '-',
      },
      {
        key: 'status',
        label: 'Status',
        render: (row) => {
          const info = ATTENDANCE_STATUS_MAP[row.status] || ATTENDANCE_STATUS_MAP.not_checked_in
          return <StatusBadge variant={info.variant} label={info.label} />
        },
      },
      {
        key: 'late_exemption_reason',
        label: 'Exemption Note',
        render: (row) => row.late_exemption_reason || '-',
      },
    ],
    [],
  )

  return (
    <div className="page-stack">
      {/* Work Information: Monthly Summary & Accumulated Late */}
      <div className="sub-card">
        <div className="card-head">
          <div>
            <h3 className="h3">Work Information — Monthly Summary &amp; Accumulated Late</h3>
            <div className="mut">{monthYearLabel} · Resets on the 1st of every month</div>
          </div>
          <StatusBadge
            variant={
              lateCount >= lateThreshold ? 'danger' : lateCount > 0 ? 'warning' : 'success'
            }
            label={`Accumulated Late ${lateCount} / ${lateThreshold}`}
            showDot={false}
          />
        </div>

        {summaryError && <ErrorMessage error={summaryError} onRetry={loadSummary} showCode />}

        {loadingSummary && !summary ? (
          <div className="data-table__state">Loading monthly summary...</div>
        ) : (
          <div className="att-viz-row">
            <div className="att-gauge-box">
              <svg
                viewBox="0 0 146 86"
                role="img"
                aria-label={`Late this month ${lateCount} of ${lateThreshold}`}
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
                  {lateCount} / {lateThreshold}
                </span>
                <span className="att-gauge-lbl">Late This Month</span>
              </div>
            </div>

            <div className="att-viz-right">
              <div
                className="att-mini-kpi-grid"
                style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}
              >
                <div className="att-mini-kpi">
                  <span className="att-mini-kpi__label">On Time</span>
                  <span className="att-mini-kpi__value att-mini-kpi__value--success">
                    {summary?.on_time_count ?? 0}
                  </span>
                </div>
                <div className="att-mini-kpi">
                  <span className="att-mini-kpi__label">Late This Month</span>
                  <span className="att-mini-kpi__value att-mini-kpi__value--warning">
                    {lateCount} / {lateThreshold}
                  </span>
                </div>
                <div className="att-mini-kpi">
                  <span className="att-mini-kpi__label">Half-day Absent</span>
                  <span className="att-mini-kpi__value att-mini-kpi__value--danger">
                    {summary?.absent_half_morning_count ?? 0}
                  </span>
                </div>
                <div className="att-mini-kpi">
                  <span className="att-mini-kpi__label">Absent</span>
                  <span className="att-mini-kpi__value">{summary?.absent_count ?? 0}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Leave Quota */}
      <div className="sub-card">
        <div className="card-head">
          <div>
            <h3 className="h3">Leave Quota</h3>
            <div className="mut">
              Remaining leave balance for {quotaYear ? `Calendar Year ${quotaYear}` : 'current year'}
            </div>
          </div>
        </div>

        {quotaError && <ErrorMessage error={quotaError} onRetry={loadQuotas} showCode />}

        <LeaveQuotaCards quotas={quotas} loading={loadingQuotas} />
      </div>

      {/* Attendance History */}
      <div className="sub-card">
        <div className="card-head">
          <div>
            <h3 className="h3">Attendance History</h3>
            <div className="mut">Filter your daily check-in and check-out records</div>
          </div>
        </div>

        {historyError && (
          <ErrorMessage error={historyError} onRetry={() => loadHistory(1)} showCode />
        )}

        <div className="att-filter-bar" style={{ marginBottom: 'var(--space-4)' }}>
          <div className="att-filter-item">
            <label className="att-filter-label" htmlFor={monthFilterId}>
              Month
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
              Status
            </label>
            <select
              id={statusFilterId}
              className="att-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="on_time">On Time</option>
              <option value="late">Late</option>
              <option value="absent_half_morning">Half-day Absent</option>
              <option value="absent">Absent</option>
              <option value="exempted">Late Exempted</option>
            </select>
          </div>
        </div>

        <DataTable
          columns={historyColumns}
          rows={historyRows}
          loading={loadingHistory}
          emptyMessage="No attendance records found for the selected filter."
          pagination={{
            page: historyMeta.current_page,
            totalPages: historyMeta.last_page,
            total: historyMeta.total,
            onPageChange: (nextPage) => loadHistory(nextPage),
          }}
        />
      </div>
    </div>
  )
}
