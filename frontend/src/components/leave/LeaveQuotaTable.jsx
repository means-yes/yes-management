import { SelectDropdown } from '../common/index.js'
import { useEffect, useId, useMemo, useState } from 'react'
import {
  formatDays,
  getEmployeeLeaveQuotas,
  getMyLeaveQuotas,
  normalizeLeaveQuotaError,
} from '../../api/leaveQuota.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { DataTable, ErrorMessage, StatusBadge } from '../common/index.js'
import './leave-quota.css'

export default function LeaveQuotaTable({
  mode = 'self',
  employeeId = null,
  editable = false,
  refreshKey = 0,
  onSelectAdjust = null,
  onDataLoaded = null,
}) {
  const { t } = useLang()
  const yearSelectId = useId()

  const [selectedYear, setSelectedYear] = useState(null)
  const [quotaData, setQuotaData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let cancelled = false

    const fetcher =
      mode === 'employee'
        ? () => getEmployeeLeaveQuotas(employeeId, selectedYear ? { year: selectedYear } : {})
        : () => getMyLeaveQuotas(selectedYear ? { year: selectedYear } : {})

    fetcher()
      .then((res) => {
        if (cancelled) return
        const payload = res?.data || null
        setQuotaData(payload)
        setError(null)
        if (payload && typeof onDataLoaded === 'function') {
          onDataLoaded(payload)
        }
      })
      .catch((err) => {
        if (cancelled) return
        setError(normalizeLeaveQuotaError(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [mode, employeeId, selectedYear, refreshKey, reloadTick, onDataLoaded])

  const displayYear = selectedYear ?? quotaData?.year ?? quotaData?.current_year ?? null
  const availableYears = useMemo(() => {
    const list = quotaData?.available_years || []
    if (list.length > 0) return list
    return displayYear ? [displayYear] : []
  }, [quotaData, displayYear])

  const rows = quotaData?.quotas || []

  const columns = useMemo(() => {
    const baseCols = [
      {
        key: 'leave_type_name',
        label: t('leaveQuota.colType'),
        render: (row) => (
          <div className="lq-type-cell">
            <span className="lq-type-cell__name">
              {/* ชื่อประเภทลาตามภาษาที่เลือก (leaveTypeNames) · ไม่มีคำแปลใช้ชื่อเดิม */}
              {t(`leaveTypeNames.${row.leave_type_name}`) !== `leaveTypeNames.${row.leave_type_name}`
                ? t(`leaveTypeNames.${row.leave_type_name}`)
                : row.leave_type_name}
            </span>
            <div>
              <StatusBadge
                variant={row.source === 'manual' ? 'info' : 'neutral'}
                label={
                  row.source === 'manual'
                    ? t('leaveQuota.sourceManual')
                    : t('leaveQuota.sourceAuto')
                }
                showDot={false}
              />
            </div>
          </div>
        ),
      },
      {
        key: 'entitled_days',
        label: t('leaveQuota.colEntitled'),
        align: 'right',
        render: (row) => (
          <span className="lq-num">
            {t('leaveQuota.daysUnit', { days: formatDays(row.entitled_days) })}
          </span>
        ),
      },
      {
        key: 'carried_days',
        label: t('leaveQuota.colCarried'),
        align: 'right',
        render: (row) => (
          <div className="lq-num">
            <span>{t('leaveQuota.daysUnit', { days: formatDays(row.carried_days) })}</span>
            {row.carried_days > 0 && row.carry_over_until && (
              <span className="lq-sub-note">
                {t('leaveQuota.validUntil', { date: formatDate(row.carry_over_until) })}
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'used_days',
        label: t('leaveQuota.colUsed'),
        align: 'right',
        render: (row) => (
          <span className="lq-num">
            {t('leaveQuota.daysUnit', { days: formatDays(row.used_days) })}
          </span>
        ),
      },
      {
        key: 'remaining_days',
        label: t('leaveQuota.colRemaining'),
        align: 'right',
        render: (row) => (
          <span
            className={`lq-num ${
              row.remaining_days > 0 ? 'lq-num--remaining-ok' : 'lq-num--remaining-zero'
            }`}
          >
            {t('leaveQuota.daysUnit', { days: formatDays(row.remaining_days) })}
          </span>
        ),
      },
      {
        // วันลาสูงสุดรวมไม่รับค่าจ้าง (11 ธ.ค. 2569) · ประเภทที่ไม่มีลาไม่รับค่าจ้างแสดง "-"
        key: 'max_days',
        label: t('leaveQuota.colUnpaid'),
        align: 'right',
        render: (row) =>
          row.allows_unpaid ? (
            <div className="lq-num">
              <span>
                {row.max_days === null
                  ? t('leaveQuota.unpaidUnlimitedShort')
                  : t('leaveQuota.unpaidMaxTotal', { days: formatDays(row.max_days) })}
              </span>
              <span className="lq-sub-note">
                {t('leaveQuota.unpaidUsedLine', { days: formatDays(row.unpaid_used_days) })}
                {row.max_remaining_days !== null &&
                  t('leaveQuota.unpaidLeftLine', { days: formatDays(row.max_remaining_days) })}
              </span>
            </div>
          ) : (
            <span className="lq-num">-</span>
          ),
      },
    ]

    if (editable && typeof onSelectAdjust === 'function') {
      baseCols.push({
        key: 'actions',
        label: t('leaveQuota.colAction'),
        align: 'right',
        render: (row) => (
          <button
            type="button"
            className="btn btn-secondary btn-sm lq-action-btn"
            onClick={() => onSelectAdjust(row, displayYear)}
          >
            {t('leaveQuota.adjustBtn')}
          </button>
        ),
      })
    }

    return baseCols
  }, [editable, onSelectAdjust, displayYear, t])

  function handleYearChange(event) {
    const nextYear = Number(event.target.value)
    if (!nextYear || nextYear === displayYear) return
    setLoading(true)
    setError(null)
    setSelectedYear(nextYear)
  }

  function handleRetry() {
    setLoading(true)
    setError(null)
    setReloadTick((prev) => prev + 1)
  }

  return (
    <div className="lq-stack">
      <div className="lq-toolbar">
        <div className="lq-toolbar__title-group">
          <h3 className="lq-toolbar__title">
            {displayYear
              ? t('leaveQuota.titleYear', { year: displayYear })
              : t('leaveQuota.titleDefault')}
          </h3>
          {!loading && !error && (
            <StatusBadge
              variant="neutral"
              label={t('leaveQuota.typeCount', { count: rows.length })}
              showDot={false}
            />
          )}
        </div>

        {availableYears.length > 0 && (
          <div className="lq-toolbar__controls">
            <label htmlFor={yearSelectId} className="sr-only">
              {t('leaveQuota.selectYear')}
            </label>
            <SelectDropdown
              id={yearSelectId}
              className="input-control lq-year-select"
              aria-label={t('leaveQuota.selectYear')}
              value={displayYear ? String(displayYear) : ''}
              onChange={handleYearChange}
              disabled={loading}
            >
              {availableYears.map((yr) => (
                <option key={yr} value={String(yr)}>
                  {t('leaveQuota.yearOption', { year: yr })}
                </option>
              ))}
            </SelectDropdown>
          </div>
        )}
      </div>

      {!loading && !error && quotaData?.is_probation && (
        <div className="lq-banner lq-banner--warning" role="note">
          {t('leaveQuota.probationNotice')}
        </div>
      )}

      {error && (
        <ErrorMessage
          title={t('leaveQuota.loadError')}
          error={error}
          onRetry={handleRetry}
          showCode
        />
      )}

      {!error && (
        <DataTable
          columns={columns}
          rows={rows}
          rowKey="id"
          loading={loading}
          emptyMessage={
            displayYear
              ? t('leaveQuota.emptyYear', { year: displayYear })
              : t('leaveQuota.emptyDefault')
          }
        />
      )}
    </div>
  )
}
