import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { listAuditLogs, normalizeSettingsError } from '../../api/settings.js'
import { DataTable, ErrorMessage, StatusBadge } from '../../components/common/index.js'
import './settings.css'

const THAI_SHORT_MONTHS = [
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

const ACTION_META = {
  create: { variant: 'success', label: 'สร้างใหม่ (create)' },
  update: { variant: 'info', label: 'แก้ไข (update)' },
  delete: { variant: 'danger', label: 'ลบ/ปิดใช้งาน (delete)' },
}

const INITIAL_FILTERS = {
  search: '',
  from: '',
  to: '',
  target_table: '',
  action: '',
}

// ================= Pure Calendar Helpers (Asia/Bangkok, Server Time Only) =================

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

function daysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28
  if ([4, 6, 9, 11].includes(month)) return 30
  return 31
}

function pad2(num) {
  return String(num).padStart(2, '0')
}

function shiftDateParts(year, month, day, deltaDays) {
  let y = year
  let m = month
  let d = day + deltaDays
  while (d > daysInMonth(y, m)) {
    d -= daysInMonth(y, m)
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  while (d < 1) {
    m -= 1
    if (m < 1) {
      m = 12
      y -= 1
    }
    d += daysInMonth(y, m)
  }
  return { year: y, month: m, day: d }
}

function shiftDateKey(dateKey, deltaDays) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''))
  if (!match) return ''
  const next = shiftDateParts(Number(match[1]), Number(match[2]), Number(match[3]), deltaDays)
  return `${next.year}-${pad2(next.month)}-${pad2(next.day)}`
}

function parseIsoToBangkok(isoString) {
  if (!isoString) return null
  const match =
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.exec(
      String(isoString).trim(),
    )
  if (!match) return null

  let year = Number(match[1])
  let month = Number(match[2])
  let day = Number(match[3])
  let hour = Number(match[4])
  let minute = Number(match[5])
  const second = Number(match[6] || 0)
  const tz = match[7] || '+07:00'

  let sourceOffsetMin = 420
  if (tz === 'Z') {
    sourceOffsetMin = 0
  } else {
    const tzMatch = /^([+-])(\d{2}):?(\d{2})$/.exec(tz)
    if (tzMatch) {
      const sign = tzMatch[1] === '-' ? -1 : 1
      sourceOffsetMin = sign * (Number(tzMatch[2]) * 60 + Number(tzMatch[3]))
    }
  }

  const diffMin = 420 - sourceOffsetMin
  if (diffMin !== 0) {
    const totalMin = hour * 60 + minute + diffMin
    const dayShift = Math.floor(totalMin / 1440)
    const wrappedMin = ((totalMin % 1440) + 1440) % 1440
    hour = Math.floor(wrappedMin / 60)
    minute = wrappedMin % 60
    if (dayShift !== 0) {
      const shifted = shiftDateParts(year, month, day, dayShift)
      year = shifted.year
      month = shifted.month
      day = shifted.day
    }
  }

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateKey: `${year}-${pad2(month)}-${pad2(day)}`,
  }
}

function formatBangkokDateTime(isoString) {
  const parts = parseIsoToBangkok(isoString)
  if (!parts) return isoString || '-'
  const beYear = parts.year + 543
  const monthLabel = THAI_SHORT_MONTHS[parts.month - 1] || pad2(parts.month)
  return `${parts.day} ${monthLabel} ${beYear} ${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}`
}

function formatShortThaiDate(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''))
  if (!match) return dateKey
  const monthLabel = THAI_SHORT_MONTHS[Number(match[2]) - 1] || match[2]
  return `${Number(match[3])} ${monthLabel}`
}

// ================= CSV Export (UTF-8 BOM + ป้องกัน CSV Formula Injection) =================

function escapeCsvCell(value) {
  let text = value == null ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`
  }
  return `"${text.replace(/"/g, '""')}"`
}

function buildAuditCsvContent(rows) {
  const headers = [
    'รหัส',
    'วัน-เวลา (Asia/Bangkok)',
    'ผู้ดำเนินการ',
    'บริษัท',
    'การกระทำ',
    'ตารางเป้าหมาย',
    'รหัสเป้าหมาย',
    'สรุปการเปลี่ยนแปลง',
    'เหตุผล',
  ]

  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) =>
      [
        row.id,
        formatBangkokDateTime(row.acted_at),
        row.actor?.email || 'ระบบอัตโนมัติ',
        row.company?.name || 'ทั้งระบบ',
        row.action || '',
        row.target_table || '',
        row.target_id ?? '',
        row.summary || '',
        row.reason || '',
      ]
        .map(escapeCsvCell)
        .join(','),
    ),
  ]

  return `\uFEFF${lines.join('\r\n')}`
}

function formatDiffJson(value, emptyFallback) {
  if (value == null) return emptyFallback
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

export default function AuditLogPage() {
  const outletContext = useOutletContext()
  const setHeaderActions = outletContext?.setHeaderActions

  const [filters, setFilters] = useState(INITIAL_FILTERS)
  const [page, setPage] = useState(1)
  const [rows, setRows] = useState([])
  const [meta, setMeta] = useState({ current_page: 1, last_page: 1, total: 0 })
  const [targetTables, setTargetTables] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [successMessage, setSuccessMessage] = useState('')

  const [selectedLog, setSelectedLog] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const triggerBtnRef = useRef(null)
  const closeModalBtnRef = useRef(null)
  const modalTitleId = useId()

  const dateRangeInvalid = Boolean(filters.from && filters.to && filters.to < filters.from)

  useEffect(() => {
    if (dateRangeInvalid) return undefined
    let cancelled = false

    async function run() {
      try {
        const response = await listAuditLogs({
          from: filters.from,
          to: filters.to,
          target_table: filters.target_table,
          action: filters.action,
          page,
        })
        if (cancelled) return
        setRows(response?.data ?? [])
        setMeta({
          current_page: response?.meta?.current_page ?? page,
          last_page: response?.meta?.last_page ?? 1,
          total: response?.meta?.total ?? (response?.data?.length ?? 0),
        })
        if (Array.isArray(response?.filters?.target_tables)) {
          setTargetTables(response.filters.target_tables)
        }
        setError(null)
      } catch (err) {
        if (!cancelled) {
          setError(normalizeSettingsError(err))
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    run()
    return () => {
      cancelled = true
    }
  }, [filters.from, filters.to, filters.target_table, filters.action, page, reloadKey, dateRangeInvalid])

  const displayError = dateRangeInvalid
    ? {
        code: 'VALIDATION_FAILED',
        message: 'เงื่อนไขการกรองไม่ถูกต้อง กรุณาตรวจสอบช่วงวันที่ (วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น)',
      }
    : error

  const triggerReload = useCallback(() => {
    if (dateRangeInvalid) return
    setLoading(true)
    setError(null)
    setReloadKey((prev) => prev + 1)
  }, [dateRangeInvalid])

  // กรองคำค้นหาเสริมฝั่ง Client เพื่อให้ใช้งานได้ทันทีระหว่างรอ Backend เพิ่ม query param search
  const visibleRows = useMemo(() => {
    const q = filters.search.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((item) => {
      const hay = [
        item.actor?.email || 'ระบบอัตโนมัติ',
        item.company?.name || 'ทั้งระบบ',
        item.target_table || '',
        String(item.target_id ?? ''),
        item.summary || '',
        item.reason || '',
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [rows, filters.search])

  // KPI นับจากรายการที่แสดงผล
  let createCount = 0
  let updateCount = 0
  let deleteCount = 0
  for (const row of visibleRows) {
    if (row.action === 'create') createCount += 1
    else if (row.action === 'update') updateCount += 1
    else if (row.action === 'delete') deleteCount += 1
  }
  const kpiCounts = {
    total: filters.search.trim() ? visibleRows.length : meta.total,
    create: createCount,
    update: updateCount,
    delete: deleteCount,
  }

  // คำนวณวันอ้างอิง (anchor date) จากตัวกรอง to หรือ acted_at ล่าสุดของเซิร์ฟเวอร์
  const anchorDate = useMemo(() => {
    if (filters.to) return filters.to
    let latest = ''
    for (const row of visibleRows) {
      const parsed = parseIsoToBangkok(row.acted_at)
      if (parsed && parsed.dateKey > latest) {
        latest = parsed.dateKey
      }
    }
    return latest
  }, [filters.to, visibleRows])

  const chartDays = useMemo(() => {
    if (!anchorDate) return []
    const buckets = new Map()
    for (let offset = -6; offset <= 0; offset += 1) {
      const key = shiftDateKey(anchorDate, offset)
      if (key) {
        buckets.set(key, {
          dateKey: key,
          label: formatShortThaiDate(key),
          create: 0,
          update: 0,
          delete: 0,
          total: 0,
        })
      }
    }

    for (const row of visibleRows) {
      const parsed = parseIsoToBangkok(row.acted_at)
      if (!parsed) continue
      const bucket = buckets.get(parsed.dateKey)
      if (!bucket) continue
      if (row.action === 'create') bucket.create += 1
      else if (row.action === 'update') bucket.update += 1
      else if (row.action === 'delete') bucket.delete += 1
      bucket.total += 1
    }

    const list = Array.from(buckets.values())
    const maxTotal = list.reduce((max, item) => Math.max(max, item.total), 0)
    return list.map((item) => ({ ...item, maxTotal }))
  }, [anchorDate, visibleRows])

  const handleExportCsv = useCallback(() => {
    if (visibleRows.length === 0) return
    const csvContent = buildAuditCsvContent(visibleRows)
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `audit-log-${anchorDate || 'export'}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    setSuccessMessage(`ส่งออกไฟล์ประวัติระบบ (จำนวน ${visibleRows.length} รายการ) เรียบร้อยแล้ว`)
  }, [visibleRows, anchorDate])

  // ส่งปุ่ม Export CSV ไปวางบน Topbar ขวาบนผ่าน AppLayout context
  useEffect(() => {
    if (!setHeaderActions) return undefined
    setHeaderActions(
      <button
        type="button"
        className="btn btn-secondary"
        onClick={handleExportCsv}
        disabled={loading || visibleRows.length === 0}
      >
        Export CSV
      </button>,
    )
    return () => setHeaderActions(null)
  }, [setHeaderActions, handleExportCsv, loading, visibleRows.length])

  // จัดการคีย์บอร์ดและโฟกัสของ Diff Detail Modal
  useEffect(() => {
    if (!selectedLog) return undefined
    closeModalBtnRef.current?.focus()

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setSelectedLog(null)
        triggerBtnRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [selectedLog])

  function handleOpenDiff(row, event) {
    triggerBtnRef.current = event.currentTarget
    setSelectedLog(row)
  }

  function handleCloseDiff() {
    setSelectedLog(null)
    triggerBtnRef.current?.focus()
  }

  function handleFilterChange(field, value) {
    const nextFilters = { ...filters, [field]: value }
    setFilters(nextFilters)

    if (field !== 'search') {
      const valueChanged = filters[field] !== value
      const pageChanged = page !== 1
      const nextInvalidRange = Boolean(
        nextFilters.from && nextFilters.to && nextFilters.to < nextFilters.from,
      )
      setPage(1)
      if ((valueChanged || pageChanged) && !nextInvalidRange) {
        setLoading(true)
      }
    }
  }

  function handleResetFilters() {
    const willRefetch = Boolean(
      filters.from || filters.to || filters.target_table || filters.action || page !== 1,
    )
    setFilters(INITIAL_FILTERS)
    setPage(1)
    setError(null)
    if (willRefetch) {
      setLoading(true)
    }
  }

  const hasActiveFilters = Boolean(
    filters.search || filters.from || filters.to || filters.target_table || filters.action,
  )

  const columns = [
    {
      key: 'acted_at',
      label: 'วัน–เวลา',
      render: (row) => (
        <div>
          <div className="audit-cell-primary">{formatBangkokDateTime(row.acted_at)}</div>
          <div className="audit-cell-sub mono">#{row.id}</div>
        </div>
      ),
    },
    {
      key: 'actor',
      label: 'ผู้ดำเนินการ',
      render: (row) => (
        <span className="audit-cell-primary">{row.actor?.email || 'ระบบอัตโนมัติ'}</span>
      ),
    },
    {
      key: 'company',
      label: 'บริษัท',
      render: (row) => (
        <StatusBadge variant="neutral" label={row.company?.name || 'ทั้งระบบ'} />
      ),
    },
    {
      key: 'action',
      label: 'การกระทำ',
      render: (row) => {
        const badge = ACTION_META[row.action] || { variant: 'neutral', label: row.action || '-' }
        return <StatusBadge variant={badge.variant} label={badge.label} />
      },
    },
    {
      key: 'target',
      label: 'ตาราง / รหัสเป้าหมาย',
      render: (row) => (
        <div>
          <div className="mono">{row.target_table || '-'}</div>
          <div className="audit-cell-sub">รหัส: {row.target_id ?? '-'}</div>
        </div>
      ),
    },
    {
      key: 'reason',
      label: 'เหตุผล / สรุปการเปลี่ยนแปลง',
      render: (row) => (
        <div>
          <div className="audit-cell-primary">{row.reason || row.summary || '-'}</div>
          {row.reason && row.summary && <div className="audit-cell-sub">{row.summary}</div>}
        </div>
      ),
    },
    {
      key: 'diff',
      label: 'รายละเอียด',
      render: (row) => (
        <button
          type="button"
          className="btn btn-secondary"
          onClick={(event) => handleOpenDiff(row, event)}
        >
          ดู Diff ก่อน–หลัง
        </button>
      ),
    },
  ]

  return (
    <div className="settings-page-stack">
      {/* Harmonized Light Red Immutable Banner */}
      <section className="append-banner" aria-label="คำชี้แจงประวัติระบบแบบแก้ไขย้อนหลังไม่ได้">
        <div>
          <div className="append-banner__title">
            บันทึกประวัติแบบแก้ไขย้อนหลังไม่ได้ (Immutable)
          </div>
          <div className="append-banner__desc">
            ทุกเหตุการณ์ถูกบันทึกอัตโนมัติพร้อมข้อมูลก่อนและหลังการเปลี่ยนแปลง
            และไม่สามารถแก้ไขหรือลบย้อนหลังได้
          </div>
        </div>
        <span className="append-banner__badge">Immutable Log</span>
      </section>

      {successMessage && (
        <div className="settings-notice--success" role="status" aria-live="polite">
          <span>{successMessage}</span>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setSuccessMessage('')}
            aria-label="ปิดข้อความแจ้งผลสำเร็จ"
          >
            ปิด
          </button>
        </div>
      )}

      {displayError && (
        <ErrorMessage
          error={displayError}
          title="ไม่สามารถโหลดข้อมูลประวัติระบบได้"
          onRetry={dateRangeInvalid ? undefined : triggerReload}
          onDismiss={dateRangeInvalid ? undefined : () => setError(null)}
          showCode
        />
      )}

      {/* KPI Strip 4 การ์ด */}
      <section className="audit-kpi-grid" aria-label="สรุปสถิติประวัติระบบ">
        <article className="audit-kpi">
          <span className="audit-kpi__label">รายการที่ตรงเงื่อนไข</span>
          <span className="audit-kpi__val audit-kpi__val--blue">{kpiCounts.total}</span>
          <span className="audit-kpi__sub">เรียงจากล่าสุดอยู่ด้านบน</span>
        </article>

        <article className="audit-kpi">
          <span className="audit-kpi__label">สร้างใหม่ (create)</span>
          <span className="audit-kpi__val audit-kpi__val--success">{kpiCounts.create}</span>
          <span className="audit-kpi__sub">เพิ่มข้อมูลใหม่ในระบบ (หน้าปัจจุบัน)</span>
        </article>

        <article className="audit-kpi">
          <span className="audit-kpi__label">แก้ไขข้อมูล (update)</span>
          <span className="audit-kpi__val audit-kpi__val--blue">{kpiCounts.update}</span>
          <span className="audit-kpi__sub">ปรับปรุงข้อมูลที่มีอยู่ (หน้าปัจจุบัน)</span>
        </article>

        <article className="audit-kpi">
          <span className="audit-kpi__label">ลบ / ปิดใช้งาน (delete)</span>
          <span className="audit-kpi__val audit-kpi__val--danger">{kpiCounts.delete}</span>
          <span className="audit-kpi__sub">ลบหรือปิดการใช้งานข้อมูล (หน้าปัจจุบัน)</span>
        </article>
      </section>

      {/* กราฟแท่งกิจกรรมย้อนหลัง 7 วัน (CSS Stacked Bar) */}
      <section className="act-chart-card" aria-label="กราฟกิจกรรมระบบย้อนหลัง 7 วัน">
        <div className="act-chart-head">
          <div>
            <h2 className="settings-section-title">กิจกรรมระบบย้อนหลัง 7 วัน</h2>
            <p className="settings-section-sub">
              จำนวนการสร้าง แก้ไข และลบข้อมูลรายวัน (อ้างอิงเวลาเซิร์ฟเวอร์ Asia/Bangkok)
            </p>
          </div>

          <div className="act-legend" aria-label="คำอธิบายสีกราฟ">
            <span className="act-legend__item">
              <span className="act-legend__dot act-legend__dot--create" aria-hidden="true" />
              สร้างใหม่ (create)
            </span>
            <span className="act-legend__item">
              <span className="act-legend__dot act-legend__dot--update" aria-hidden="true" />
              แก้ไข (update)
            </span>
            <span className="act-legend__item">
              <span className="act-legend__dot act-legend__dot--delete" aria-hidden="true" />
              ลบ/ปิดใช้งาน (delete)
            </span>
          </div>
        </div>

        {chartDays.length === 0 ? (
          <div className="settings-loading-box">ไม่มีข้อมูลกิจกรรมสำหรับแสดงกราฟในช่วงที่เลือก</div>
        ) : (
          <div className="act-bars">
            {chartDays.map((day) => {
              const scale = day.maxTotal > 0 ? 88 / day.maxTotal : 0
              const createH = day.create > 0 ? Math.max(6, Math.round(day.create * scale)) : 0
              const updateH = day.update > 0 ? Math.max(6, Math.round(day.update * scale)) : 0
              const deleteH = day.delete > 0 ? Math.max(6, Math.round(day.delete * scale)) : 0
              const summaryText = `วันที่ ${day.label}: ทั้งหมด ${day.total} รายการ (สร้างใหม่ ${day.create}, แก้ไข ${day.update}, ลบ ${day.delete})`

              return (
                <div
                  key={day.dateKey}
                  className="act-col"
                  title={summaryText}
                  aria-label={summaryText}
                >
                  <span className="act-col__count">{day.total}</span>
                  <div className="act-bar-track" aria-hidden="true">
                    {day.total === 0 ? (
                      <div className="act-seg act-seg--empty" />
                    ) : (
                      <>
                        {createH > 0 && (
                          <div
                            className="act-seg act-seg--create"
                            style={{ height: `${createH}px` }}
                          />
                        )}
                        {updateH > 0 && (
                          <div
                            className="act-seg act-seg--update"
                            style={{ height: `${updateH}px` }}
                          />
                        )}
                        {deleteH > 0 && (
                          <div
                            className="act-seg act-seg--delete"
                            style={{ height: `${deleteH}px` }}
                          />
                        )}
                      </>
                    )}
                  </div>
                  <span className="act-col__label">{day.label}</span>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* การ์ดตัวกรองและตารางประวัติระบบ */}
      <section className="card settings-card-stack">
        <div className="settings-section-head">
          <div>
            <h2 className="settings-section-title">รายการประวัติการเปลี่ยนแปลงในระบบ</h2>
            <p className="settings-section-sub">
              เรียงจากเหตุการณ์ล่าสุด · กด &ldquo;ดู Diff ก่อน–หลัง&rdquo;
              เพื่อตรวจสอบข้อมูลที่เปลี่ยนแปลงอย่างละเอียด
            </p>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleResetFilters}
            disabled={!hasActiveFilters || loading}
          >
            ล้างตัวกรอง
          </button>
        </div>

        <div className="audit-filter-bar" role="search" aria-label="ตัวกรองประวัติระบบ">
          <input
            type="search"
            className="input-control audit-filter-search"
            placeholder="ค้นหาผู้ดำเนินการ, รหัสเป้าหมาย หรือเหตุผล..."
            aria-label="ค้นหาประวัติระบบ"
            value={filters.search}
            onChange={(event) => handleFilterChange('search', event.target.value)}
          />

          <div className="audit-date-range">
            <input
              type="date"
              className="input-control"
              aria-label="ตั้งแต่วันที่"
              value={filters.from}
              onChange={(event) => handleFilterChange('from', event.target.value)}
            />
            <span className="audit-date-sep">ถึง</span>
            <input
              type="date"
              className="input-control"
              aria-label="ถึงวันที่"
              value={filters.to}
              onChange={(event) => handleFilterChange('to', event.target.value)}
            />
          </div>

          <select
            className="input-control audit-filter-select"
            aria-label="กรองตามตารางเป้าหมาย"
            value={filters.target_table}
            onChange={(event) => handleFilterChange('target_table', event.target.value)}
          >
            <option value="">ทุกตารางเป้าหมาย</option>
            {targetTables.map((tableName) => (
              <option key={tableName} value={tableName}>
                {tableName}
              </option>
            ))}
          </select>

          <select
            className="input-control audit-filter-select"
            aria-label="กรองตามการกระทำ"
            value={filters.action}
            onChange={(event) => handleFilterChange('action', event.target.value)}
          >
            <option value="">ทุกการกระทำ</option>
            <option value="create">create (สร้างใหม่)</option>
            <option value="update">update (แก้ไข)</option>
            <option value="delete">delete (ลบ/ปิดใช้งาน)</option>
          </select>
        </div>

        <DataTable
          columns={columns}
          rows={visibleRows}
          rowKey="id"
          loading={loading}
          emptyMessage={
            <div className="audit-empty-wrap">
              <span>ไม่พบรายการประวัติระบบที่ตรงตามเงื่อนไขที่เลือก</span>
              {hasActiveFilters && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleResetFilters}
                >
                  ล้างตัวกรอง
                </button>
              )}
            </div>
          }
          pagination={{
            page: meta.current_page,
            totalPages: meta.last_page,
            total: meta.total,
            onPageChange: (nextPage) => {
              setLoading(true)
              setPage(nextPage)
            },
          }}
          mobileCardView
        />
      </section>

      {/* Diff Detail Modal (แสดงเป็น Bottom Sheet บนมือถือ <= 767px) */}
      {selectedLog && (
        <div
          className="diff-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) handleCloseDiff()
          }}
        >
          <div
            className="diff-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={modalTitleId}
          >
            <div className="diff-modal__head">
              <div>
                <h2 id={modalTitleId} className="diff-modal__title">
                  รายละเอียดประวัติระบบ (#{selectedLog.id})
                </h2>
                <p className="diff-modal__sub">
                  {selectedLog.reason || selectedLog.summary || 'ไม่มีข้อความเหตุผลเพิ่มเติม'}
                </p>
              </div>
              <button
                ref={closeModalBtnRef}
                type="button"
                className="btn btn-secondary"
                onClick={handleCloseDiff}
                aria-label="ปิดหน้าต่างรายละเอียดประวัติระบบ"
              >
                ปิด
              </button>
            </div>

            <div className="diff-modal__body">
              <div className="diff-meta-grid">
                <div className="diff-meta-item">
                  <span className="diff-meta-label">วัน–เวลา (Asia/Bangkok)</span>
                  <span className="diff-meta-val">
                    {formatBangkokDateTime(selectedLog.acted_at)}
                  </span>
                </div>

                <div className="diff-meta-item">
                  <span className="diff-meta-label">ผู้ดำเนินการ</span>
                  <span className="diff-meta-val">
                    {selectedLog.actor?.email || 'ระบบอัตโนมัติ'}
                  </span>
                </div>

                <div className="diff-meta-item">
                  <span className="diff-meta-label">บริษัท</span>
                  <span className="diff-meta-val">
                    {selectedLog.company?.name || 'ทั้งระบบ'}
                  </span>
                </div>

                <div className="diff-meta-item">
                  <span className="diff-meta-label">การกระทำ</span>
                  <span className="diff-meta-val">
                    <StatusBadge
                      variant={ACTION_META[selectedLog.action]?.variant || 'neutral'}
                      label={ACTION_META[selectedLog.action]?.label || selectedLog.action || '-'}
                    />
                  </span>
                </div>

                <div className="diff-meta-item">
                  <span className="diff-meta-label">ตารางเป้าหมาย</span>
                  <span className="diff-meta-val mono">{selectedLog.target_table || '-'}</span>
                </div>

                <div className="diff-meta-item">
                  <span className="diff-meta-label">รหัสเป้าหมาย</span>
                  <span className="diff-meta-val mono">{selectedLog.target_id ?? '-'}</span>
                </div>
              </div>

              <div className="diff-grid">
                <div className="diff-box diff-box--before">
                  <h3 className="diff-box__title diff-box__title--before">
                    ข้อมูลก่อนแก้ไข (old_values)
                  </h3>
                  <pre className="json-pre">
                    {formatDiffJson(
                      selectedLog.old_values,
                      '(ไม่มีข้อมูลเดิม — รายการสร้างใหม่)',
                    )}
                  </pre>
                </div>

                <div className="diff-box diff-box--after">
                  <h3 className="diff-box__title diff-box__title--after">
                    ข้อมูลหลังแก้ไข (new_values)
                  </h3>
                  <pre className="json-pre">
                    {formatDiffJson(selectedLog.new_values, '(ข้อมูลถูกลบออกแล้ว)')}
                  </pre>
                </div>
              </div>
            </div>

            <div className="diff-modal__foot">
              <button type="button" className="btn btn-primary" onClick={handleCloseDiff}>
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
