import { SelectDropdown } from '../common/index.js'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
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
import { useLang } from '../../contexts/languageContextValue.js'

// ชื่อสถานะอ่านจาก i18n attendance.status.<status>
const STATUS_VARIANTS = {
  on_time: 'success',
  late: 'warning',
  absent_half_morning: 'orange',
  absent: 'danger',
  exempted: 'info',
  on_leave: 'info',
  leave_half_morning: 'info',
  not_checked_in: 'neutral',
}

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

/**
 * แท็บข้อมูลการทำงานในหน้าโปรไฟล์ (UI ใหม่ feat/phase1-attendance-profile-frontend)
 * สรุปสายสะสม โควตาวันลา และประวัติลงเวลา · สายสะสมนับรายปีปฏิทินตามกติกาบริษัท (Backend ส่งยอดของปี)
 */
export default function ProfileWorkInfoTab() {
  const { t } = useLang()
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
  // ลิงก์ /profile#attendance-history จากหน้าลงเวลา: เลื่อนไปการ์ดประวัติครั้งเดียวหลังการ์ดด้านบนโหลดเสร็จ (ความสูงคงที่แล้ว)
  const { hash } = useLocation()
  const historyRef = useRef(null)
  const scrolledToHistory = useRef(false)
  useEffect(() => {
    if (hash !== '#attendance-history' || scrolledToHistory.current) return
    if (loadingSummary || loadingQuotas || loadingHistory) return
    scrolledToHistory.current = true
    historyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [hash, loadingSummary, loadingQuotas, loadingHistory])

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

  // สายสะสมนับรายปีปฏิทิน (ไม่ใช่รายเดือน) · เกณฑ์อ่านจากกติกาบริษัท ไม่มีค่าสำรองแบบ hard-code
  const year = Number(today?.work_date?.slice(0, 4)) || null
  const yearLabel = year ? t('attendance.calendarYear', { year }) : t('attendance.currentCalendarYear')

  // ยอดสายสะสมทั้งปีนับต่อเนื่องไม่จำกัด · ทุก lateThreshold ครั้งแปลงเป็นขาดครึ่งเช้า 1 ครั้ง
  // เกจแสดงความคืบหน้าของรอบปัจจุบัน (เศษที่ยังไม่ครบเกณฑ์)
  const lateThreshold = rules?.late_threshold_count ?? 0
  const lateCount = summary?.late_count ?? 0
  const convertedAbsences =
    summary?.converted_absences ?? (lateThreshold > 0 ? Math.floor(lateCount / lateThreshold) : 0)
  const lateRemainder =
    summary?.late_remainder ?? (lateThreshold > 0 ? lateCount % lateThreshold : lateCount)
  const nearConversion = lateThreshold > 0 && lateRemainder >= lateThreshold - 1 && lateRemainder > 0
  const gaugeSegments = useMemo(
    () => buildGaugeSegments(lateThreshold > 0 ? lateThreshold : 3),
    [lateThreshold],
  )
  const gaugeNumColor =
    convertedAbsences > 0 || nearConversion
      ? 'var(--gauge-danger)'
      : lateCount > 0
        ? 'var(--gauge-warning)'
        : 'var(--gauge-success)'
  const lateBadgeLabel = t('profile.work.lateBadge', { count: lateCount, converted: convertedAbsences })

  const historyColumns = useMemo(
    () => [
      {
        key: 'work_date',
        label: t('attendance.colDate'),
        render: (row) => formatDate(row.work_date),
      },
      {
        key: 'check_in_out',
        label: t('attendance.colCheckInOut'),
        className: 'att-col-mobile-only',
        render: (row) => (
          <div className="att-cell-stack">
            <span className="att-time-pair">
              {row.check_in_at || '-'} – {row.check_out_at || '-'}
            </span>
            {row.is_early_leave && (
              <span title={row.early_leave_reason ? t('attendance.earlyLeaveWithReason', { reason: row.early_leave_reason }) : t('attendance.earlyLeave')}>
                <StatusBadge
                  variant={row.early_leave_approved ? 'info' : 'warning'}
                  label={t(row.early_leave_approved ? 'attendance.earlyLeaveApproved' : 'attendance.earlyLeave')}
                  showDot={false}
                />
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'check_in_at',
        label: t('attendance.colCheckIn'),
        className: 'att-col-hide-mobile',
        render: (row) => row.check_in_at || '-',
      },
      {
        key: 'check_out_at',
        label: t('attendance.colCheckOut'),
        className: 'att-col-hide-mobile',
        // ออกก่อนเวลา (15 ธ.ค. 2569) แสดงป้ายพร้อมเหตุผลเมื่อชี้
        render: (row) => (
          <>
            {row.check_out_at || '-'}
            {row.is_early_leave && (
              <span title={row.early_leave_reason ? t('attendance.earlyLeaveWithReason', { reason: row.early_leave_reason }) : t('attendance.earlyLeave')}>
                {' '}
                <StatusBadge
                  variant={row.early_leave_approved ? 'info' : 'warning'}
                  label={t(row.early_leave_approved ? 'attendance.earlyLeaveApproved' : 'attendance.earlyLeave')}
                  showDot={false}
                />
              </span>
            )}
          </>
        ),
      },
      {
        key: 'location_label',
        label: t('attendance.colLocation'),
        className: 'att-col-hide-mobile',
        render: (row) => row.location_label || '-',
      },
      {
        key: 'status',
        label: t('attendance.statusLabel'),
        render: (row) => {
          const key = STATUS_VARIANTS[row.status] ? row.status : 'not_checked_in'
          return <StatusBadge variant={STATUS_VARIANTS[key]} label={t(`attendance.status.${key}`)} />
        },
      },
      {
        key: 'late_exemption_reason',
        label: t('attendance.colExemption'),
        className: 'att-col-hide-mobile',
        render: (row) => row.late_exemption_reason || '-',
      },
    ],
    [t],
  )

  return (
    <div className="page-stack">
      {/* Work Information: Monthly Summary & Accumulated Late */}
      <div className="sub-card">
        <div className="card-head">
          <div>
            <h3 className="h3">{t('profile.work.summaryTitle')}</h3>
            <div className="mut">{t('profile.work.summarySub', { year: yearLabel })}</div>
          </div>
          <StatusBadge
            variant={convertedAbsences > 0 ? 'danger' : lateCount > 0 ? 'warning' : 'success'}
            label={lateBadgeLabel}
            showDot={false}
          />
        </div>

        {summaryError && <ErrorMessage error={summaryError} onRetry={loadSummary} showCode />}

        {loadingSummary && !summary ? (
          <div className="data-table__state">{t('profile.work.loadingSummary')}</div>
        ) : (
          <div className="att-viz-row">
            <div className="att-gauge-box">
              <svg
                viewBox="0 0 146 86"
                role="img"
                aria-label={lateBadgeLabel}
              >
                {gaugeSegments.map((seg) => {
                  const isUsed = seg.idx < lateRemainder
                  const stroke = isUsed
                    ? nearConversion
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
                  {lateCount}
                </span>
                <span className="att-gauge-lbl">{t('profile.work.lateThisYear')}</span>
              </div>
            </div>

            <div className="att-viz-right">
              <div className="att-mini-kpi-grid att-mini-kpi-grid--5">
                <div className="att-mini-kpi">
                  <span className="att-mini-kpi__label">{t('attendance.status.on_time')}</span>
                  <span className="att-mini-kpi__value att-mini-kpi__value--success">
                    {summary?.on_time_count ?? 0}
                  </span>
                </div>
                <div className="att-mini-kpi">
                  <span className="att-mini-kpi__label">{t('profile.work.lateThisYear')}</span>
                  <span className="att-mini-kpi__value att-mini-kpi__value--warning">
                    {lateCount}
                  </span>
                </div>
                <div className="att-mini-kpi">
                  <span className="att-mini-kpi__label">{t('profile.work.convertedAbsences', { limit: lateThreshold || '-' })}</span>
                  <span className="att-mini-kpi__value att-mini-kpi__value--danger">
                    {convertedAbsences}
                  </span>
                </div>
                <div className="att-mini-kpi">
                  <span className="att-mini-kpi__label">{t('attendance.status.absent_half_morning')}</span>
                  <span className="att-mini-kpi__value att-mini-kpi__value--danger">
                    {summary?.absent_half_morning_count ?? 0}
                  </span>
                </div>
                <div className="att-mini-kpi">
                  <span className="att-mini-kpi__label">{t('attendance.status.absent')}</span>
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
            <h3 className="h3">{t('profile.work.quotaTitle')}</h3>
            <div className="mut">
              {t('profile.work.quotaSub', {
                year: quotaYear ? t('attendance.calendarYear', { year: quotaYear }) : t('attendance.currentCalendarYear'),
              })}
            </div>
          </div>
        </div>

        {quotaError && <ErrorMessage error={quotaError} onRetry={loadQuotas} showCode />}

        <LeaveQuotaCards quotas={quotas} loading={loadingQuotas} />
      </div>

      {/* Attendance History */}
      <div className="sub-card att-history-anchor" id="attendance-history" ref={historyRef}>
        <div className="card-head">
          <div>
            <h3 className="h3">{t('attendance.historyCardTitle')}</h3>
            <div className="mut">{t('profile.work.historySub')}</div>
          </div>
        </div>

        {historyError && (
          <ErrorMessage error={historyError} onRetry={() => loadHistory(1)} showCode />
        )}

        <div className="att-filter-bar att-filter-bar--profile" style={{ marginBottom: 'var(--space-4)' }}>
          <div className="att-filter-item">
            <label className="att-filter-label" htmlFor={monthFilterId}>
              {t('attendance.month')}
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
              {t('attendance.statusLabel')}
            </label>
            <SelectDropdown
              id={statusFilterId}
              className="att-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">{t('attendance.allStatuses')}</option>
              <option value="on_time">{t('attendance.status.on_time')}</option>
              <option value="late">{t('attendance.status.late')}</option>
              <option value="absent_half_morning">{t('attendance.status.absent_half_morning')}</option>
              <option value="absent">{t('attendance.absentForgot')}</option>
              <option value="exempted">{t('attendance.status.exempted')}</option>
            </SelectDropdown>
          </div>
        </div>

        <DataTable
          columns={historyColumns}
          rows={historyRows}
          loading={loadingHistory}
          emptyMessage={t('attendance.emptyHistory')}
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
