import { useEffect, useId, useMemo, useState } from 'react'
import {
  formatDays,
  formatThaiDateString,
  getEmployeeLeaveQuotas,
  getMyLeaveQuotas,
  normalizeLeaveQuotaError,
} from '../../api/leaveQuota.js'
import { DataTable, ErrorMessage, StatusBadge } from '../common/index.js'
import './leave-quota.css'

/**
 * ตารางโควตาวันลาแบบใช้ซ้ำได้ (Feature 6 — CMP-01)
 * - mode="self": ดึงโควตาวันลาของตนเอง (/leave-rules, / Home)
 * - mode="employee": ดึงโควตาวันลาของพนักงานรายบุคคล (EmployeeDetailModal Tab 4, F12 Dashboard)
 * - editable={true}: แสดงปุ่ม "ปรับยอด" ในแต่ละแถว (เฉพาะ HR / ADMIN / SA)
 */
export default function LeaveQuotaTable({
  mode = 'self',
  employeeId = null,
  editable = false,
  refreshKey = 0,
  onSelectAdjust = null,
  onDataLoaded = null,
}) {
  const yearSelectId = useId()

  // ห้ามใช้ new Date() เพื่อกำหนดปีเริ่มต้น — ให้ API คืนปีปัจจุบันจากเซิร์ฟเวอร์ (Asia/Bangkok)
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
        label: 'ประเภทลา',
        render: (row) => (
          <div className="lq-type-cell">
            <span className="lq-type-cell__name">{row.leave_type_name}</span>
            <div>
              <StatusBadge
                variant={row.source === 'manual' ? 'info' : 'neutral'}
                label={row.source === 'manual' ? 'ปรับยอดโดยฝ่ายบุคคล' : 'อัตโนมัติ'}
                showDot={false}
              />
            </div>
          </div>
        ),
      },
      {
        key: 'entitled_days',
        label: 'สิทธิ์รับค่าจ้าง/ปี',
        align: 'right',
        render: (row) => <span className="lq-num">{formatDays(row.entitled_days)} วัน</span>,
      },
      {
        key: 'carried_days',
        label: 'ยกมา',
        align: 'right',
        render: (row) => (
          <div className="lq-num">
            <span>{formatDays(row.carried_days)} วัน</span>
            {row.carried_days > 0 && row.carry_over_until && (
              <span className="lq-sub-note">
                ใช้ได้ถึง {formatThaiDateString(row.carry_over_until)}
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'used_days',
        label: 'ใช้ไป (รับค่าจ้าง)',
        align: 'right',
        render: (row) => <span className="lq-num">{formatDays(row.used_days)} วัน</span>,
      },
      {
        key: 'remaining_days',
        label: 'คงเหลือ (รับค่าจ้าง)',
        align: 'right',
        render: (row) => (
          <span
            className={`lq-num ${
              row.remaining_days > 0 ? 'lq-num--remaining-ok' : 'lq-num--remaining-zero'
            }`}
          >
            {formatDays(row.remaining_days)} วัน
          </span>
        ),
      },
      {
        // วันลาสูงสุดรวมไม่รับค่าจ้าง (11 ธ.ค. 2569) · ประเภทที่ไม่มีลาไม่รับค่าจ้างแสดง "-"
        key: 'max_days',
        label: 'ลาไม่รับค่าจ้าง',
        align: 'right',
        render: (row) =>
          row.allows_unpaid ? (
            <div className="lq-num">
              <span>{row.max_days === null ? 'ไม่จำกัด' : `สูงสุดรวม ${formatDays(row.max_days)} วัน`}</span>
              <span className="lq-sub-note">
                ใช้แล้ว {formatDays(row.unpaid_used_days)} วัน
                {row.max_remaining_days !== null && ` · ลาได้อีกรวม ${formatDays(row.max_remaining_days)} วัน`}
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
        label: 'จัดการ',
        align: 'right',
        render: (row) => (
          <button
            type="button"
            className="btn btn-secondary btn-sm lq-action-btn"
            onClick={() => onSelectAdjust(row, displayYear)}
          >
            ปรับยอด
          </button>
        ),
      })
    }

    return baseCols
  }, [editable, onSelectAdjust, displayYear])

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
              ? `โควตาวันลาประจำปี ${displayYear} (พ.ศ. ${displayYear + 543})`
              : 'โควตาวันลาประจำปี'}
          </h3>
          {!loading && !error && (
            <StatusBadge variant="neutral" label={`${rows.length} ประเภทลา`} showDot={false} />
          )}
        </div>

        {availableYears.length > 0 && (
          <div className="lq-toolbar__controls">
            <label htmlFor={yearSelectId} className="sr-only">
              เลือกปีโควตาวันลา
            </label>
            <select
              id={yearSelectId}
              className="input-control lq-year-select"
              aria-label="เลือกปีโควตาวันลา"
              value={displayYear ? String(displayYear) : ''}
              onChange={handleYearChange}
              disabled={loading}
            >
              {availableYears.map((yr) => (
                <option key={yr} value={String(yr)}>
                  ปี {yr} (พ.ศ. {yr + 543})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {!loading && !error && quotaData?.is_probation && (
        <div className="lq-banner lq-banner--warning" role="note">
          สถานะปัจจุบัน: อยู่ระหว่างทดลองงาน — สิทธิ์การลาประเภททั่วไปจะเป็น 0 วัน
          จนกว่าจะผ่านการทดลองงาน ยกเว้นประเภทการลาที่ได้รับการยกเว้นตามกติกาบริษัท
        </div>
      )}

      {error && (
        <ErrorMessage
          title="ไม่สามารถโหลดข้อมูลโควตาวันลาได้"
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
              ? `ยังไม่มีข้อมูลโควตาวันลาสำหรับปี ${displayYear}`
              : 'ยังไม่มีข้อมูลโควตาวันลาในระบบ'
          }
        />
      )}
    </div>
  )
}
