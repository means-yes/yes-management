import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { listAuditLogs, normalizeSettingsError } from '../../api/settings.js'
import { DataTable, DateInput, ErrorMessage, StatusBadge, SelectDropdown } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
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

const EN_SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

function getActionMeta(action, t) {
  if (action === 'create') return { variant: 'success', label: t('auditLog.actionCreate') }
  if (action === 'update') return { variant: 'info', label: t('auditLog.actionUpdate') }
  if (action === 'delete') return { variant: 'danger', label: t('auditLog.actionDelete') }
  return { variant: 'neutral', label: action || '-' }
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

function formatBangkokDateTime(isoString, lang = 'th') {
  const parts = parseIsoToBangkok(isoString)
  if (!parts) return isoString || '-'
  const isEn = lang === 'en'
  const year = isEn ? parts.year : parts.year + 543
  const months = isEn ? EN_SHORT_MONTHS : THAI_SHORT_MONTHS
  const monthLabel = months[parts.month - 1] || pad2(parts.month)
  return `${parts.day} ${monthLabel} ${year} ${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}`
}

function formatShortDate(dateKey, lang = 'th') {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''))
  if (!match) return dateKey
  const months = lang === 'en' ? EN_SHORT_MONTHS : THAI_SHORT_MONTHS
  const monthLabel = months[Number(match[2]) - 1] || match[2]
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

function buildAuditCsvContent(rows, t, lang) {
  const headers = [
    t('auditLog.csvId'),
    t('auditLog.csvDateTime'),
    t('auditLog.csvActor'),
    t('auditLog.csvCompany'),
    t('auditLog.csvAction'),
    t('auditLog.csvTargetTable'),
    t('auditLog.csvTargetId'),
    t('auditLog.csvSummary'),
    t('auditLog.csvReason'),
  ]

  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) =>
      [
        row.id,
        formatBangkokDateTime(row.acted_at, lang),
        row.actor?.email || t('auditLog.systemActor'),
        row.company?.name || t('auditLog.systemWide'),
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

const AUDIT_TEXT_EN = {
  'เข้าสู่ระบบสำเร็จ': 'Signed in successfully',
  'ออกจากระบบ': 'Signed out',
  'เปลี่ยนรหัสผ่าน': 'Password changed',
  'อัปเดตข้อมูลพนักงาน': 'Updated employee profile',
  'อนุมัติใบลา': 'Approved leave request',
  'อนุมัติคำขอแก้เวลา': 'Approved time correction request',
  'แก้ไขกติกาบริษัท': 'Updated company rules',
}

function translateAuditText(text, lang) {
  if (!text || lang !== 'en') return text
  return AUDIT_TEXT_EN[text] || text
}

export default function AuditLogPage() {
  const { t, lang } = useLang()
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
        message: t('auditLog.invalidDateRange'),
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
        item.actor?.email || t('auditLog.systemActor'),
        item.company?.name || t('auditLog.systemWide'),
        item.target_table || '',
        String(item.target_id ?? ''),
        item.summary || '',
        item.reason || '',
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [rows, filters.search, t])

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
          label: formatShortDate(key, lang),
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
  }, [anchorDate, visibleRows, lang])

  const handleExportCsv = useCallback(() => {
    if (visibleRows.length === 0) return
    const csvContent = buildAuditCsvContent(visibleRows, t, lang)
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `audit-log-${anchorDate || 'export'}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    setSuccessMessage(t('auditLog.exportSuccess', { count: visibleRows.length }))
  }, [visibleRows, anchorDate, t, lang])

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
      label: t('auditLog.colDateTime'),
      render: (row) => (
        <div>
          <div className="audit-cell-primary">{formatBangkokDateTime(row.acted_at, lang)}</div>
          <div className="audit-cell-sub mono">#{row.id}</div>
        </div>
      ),
    },
    {
      key: 'actor',
      label: t('auditLog.colActor'),
      render: (row) => (
        <span className="audit-cell-primary">{row.actor?.email || t('auditLog.systemActor')}</span>
      ),
    },
    {
      key: 'company',
      label: t('auditLog.colCompany'),
      render: (row) => (
        <StatusBadge variant="neutral" label={row.company?.name || t('auditLog.systemWide')} />
      ),
    },
    {
      key: 'action',
      label: t('auditLog.colAction'),
      render: (row) => {
        const badge = getActionMeta(row.action, t)
        return <StatusBadge variant={badge.variant} label={badge.label} />
      },
    },
    {
      key: 'target',
      label: t('auditLog.colTarget'),
      render: (row) => (
        <div>
          <div className="mono">{row.target_table || '-'}</div>
          <div className="audit-cell-sub">{t('auditLog.targetIdPrefix', { id: row.target_id ?? '-' })}</div>
        </div>
      ),
    },
    {
      key: 'reason',
      label: t('auditLog.colReason'),
      render: (row) => (
        <div>
          <div className="audit-cell-primary">{translateAuditText(row.reason || row.summary, lang) || '-'}</div>
          {row.reason && row.summary && <div className="audit-cell-sub">{translateAuditText(row.summary, lang)}</div>}
        </div>
      ),
    },
    {
      key: 'diff',
      label: t('auditLog.colDiff'),
      render: (row) => (
        <button
          type="button"
          className="btn btn-secondary"
          onClick={(event) => handleOpenDiff(row, event)}
        >
          {t('auditLog.viewDiffBtn')}
        </button>
      ),
    },
  ]

  return (
    <div className="settings-page-stack">
      {/* Harmonized Light Red Immutable Banner */}
      <section className="append-banner" aria-label={t('auditLog.bannerAria')}>
        <div>
          <div className="append-banner__title">
            {t('auditLog.bannerTitle')}
          </div>
          <div className="append-banner__desc">
            {t('auditLog.bannerDesc')}
          </div>
        </div>
        <span className="append-banner__badge">{t('auditLog.bannerBadge')}</span>
      </section>

      {successMessage && (
        <div className="settings-notice--success" role="status" aria-live="polite">
          <span>{successMessage}</span>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setSuccessMessage('')}
            aria-label={t('auditLog.closeSuccessAria')}
          >
            {t('common.close')}
          </button>
        </div>
      )}

      {displayError && (
        <ErrorMessage
          error={displayError}
          title={t('auditLog.loadErrorTitle')}
          onRetry={dateRangeInvalid ? undefined : triggerReload}
          onDismiss={dateRangeInvalid ? undefined : () => setError(null)}
          showCode
        />
      )}

      {/* KPI Strip 4 การ์ด */}
      <section className="audit-kpi-grid" aria-label={t('auditLog.kpiAria')}>
        <article className="audit-kpi">
          <span className="audit-kpi__label">{t('auditLog.kpiTotalLabel')}</span>
          <span className="audit-kpi__val audit-kpi__val--blue">{kpiCounts.total}</span>
          <span className="audit-kpi__sub">{t('auditLog.kpiTotalSub')}</span>
        </article>

        <article className="audit-kpi">
          <span className="audit-kpi__label">{t('auditLog.actionCreate')}</span>
          <span className="audit-kpi__val audit-kpi__val--success">{kpiCounts.create}</span>
          <span className="audit-kpi__sub">{t('auditLog.kpiCreateSub')}</span>
        </article>

        <article className="audit-kpi">
          <span className="audit-kpi__label">{t('auditLog.kpiUpdateLabel')}</span>
          <span className="audit-kpi__val audit-kpi__val--blue">{kpiCounts.update}</span>
          <span className="audit-kpi__sub">{t('auditLog.kpiUpdateSub')}</span>
        </article>

        <article className="audit-kpi">
          <span className="audit-kpi__label">{t('auditLog.kpiDeleteLabel')}</span>
          <span className="audit-kpi__val audit-kpi__val--danger">{kpiCounts.delete}</span>
          <span className="audit-kpi__sub">{t('auditLog.kpiDeleteSub')}</span>
        </article>
      </section>

      {/* กราฟแท่งกิจกรรมย้อนหลัง 7 วัน (CSS Stacked Bar) */}
      <section className="act-chart-card" aria-label={t('auditLog.chartAria')}>
        <div className="act-chart-head">
          <div>
            <h2 className="settings-section-title">{t('auditLog.chartTitle')}</h2>
            <p className="settings-section-sub">
              {t('auditLog.chartSubtitle')}
            </p>
          </div>

          <div className="act-legend" aria-label={t('auditLog.chartLegendAria')}>
            <span className="act-legend__item">
              <span className="act-legend__dot act-legend__dot--create" aria-hidden="true" />
              {t('auditLog.actionCreate')}
            </span>
            <span className="act-legend__item">
              <span className="act-legend__dot act-legend__dot--update" aria-hidden="true" />
              {t('auditLog.actionUpdate')}
            </span>
            <span className="act-legend__item">
              <span className="act-legend__dot act-legend__dot--delete" aria-hidden="true" />
              {t('auditLog.actionDelete')}
            </span>
          </div>
        </div>

        {chartDays.length === 0 ? (
          <div className="settings-loading-box">{t('auditLog.chartEmpty')}</div>
        ) : (
          <div className="act-bars">
            {chartDays.map((day) => {
              const scale = day.maxTotal > 0 ? 88 / day.maxTotal : 0
              const createH = day.create > 0 ? Math.max(6, Math.round(day.create * scale)) : 0
              const updateH = day.update > 0 ? Math.max(6, Math.round(day.update * scale)) : 0
              const deleteH = day.delete > 0 ? Math.max(6, Math.round(day.delete * scale)) : 0
              const summaryText = t('auditLog.chartDaySummary', {
                label: day.label,
                total: day.total,
                create: day.create,
                update: day.update,
                del: day.delete,
              })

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
            <h2 className="settings-section-title">{t('auditLog.tableTitle')}</h2>
            <p className="settings-section-sub">
              {t('auditLog.tableSubtitle')}
            </p>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleResetFilters}
            disabled={!hasActiveFilters || loading}
          >
            {t('auditLog.resetFiltersBtn')}
          </button>
        </div>

        <div className="audit-filter-bar" role="search" aria-label={t('auditLog.filterBarAria')}>
          <input
            type="search"
            className="input-control audit-filter-search"
            placeholder={t('auditLog.searchPlaceholder')}
            aria-label={t('auditLog.searchAria')}
            value={filters.search}
            onChange={(event) => handleFilterChange('search', event.target.value)}
          />

          <div className="audit-date-range">
            <DateInput
              aria-label={t('auditLog.fromDateAria')}
              value={filters.from}
              onChange={(event) => handleFilterChange('from', event.target.value)}
            />
            <span className="audit-date-sep">{t('auditLog.dateSep')}</span>
            <DateInput
              aria-label={t('auditLog.toDateAria')}
              value={filters.to}
              onChange={(event) => handleFilterChange('to', event.target.value)}
            />
          </div>

          <SelectDropdown
            className="input-control audit-filter-select"
            aria-label={t('auditLog.filterTableAria')}
            value={filters.target_table}
            onChange={(event) => handleFilterChange('target_table', event.target.value)}
          >
            <option value="">{t('auditLog.allTables')}</option>
            {targetTables.map((tableName) => (
              <option key={tableName} value={tableName}>
                {tableName}
              </option>
            ))}
          </SelectDropdown>

          <SelectDropdown
            className="input-control audit-filter-select"
            aria-label={t('auditLog.filterActionAria')}
            value={filters.action}
            onChange={(event) => handleFilterChange('action', event.target.value)}
          >
            <option value="">{t('auditLog.allActions')}</option>
            <option value="create">{t('auditLog.actionCreate')}</option>
            <option value="update">{t('auditLog.actionUpdate')}</option>
            <option value="delete">{t('auditLog.actionDelete')}</option>
          </SelectDropdown>
        </div>

        <DataTable
          columns={columns}
          rows={visibleRows}
          rowKey="id"
          loading={loading}
          emptyMessage={
            <div className="audit-empty-wrap">
              <span>{t('auditLog.emptyMessage')}</span>
              {hasActiveFilters && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleResetFilters}
                >
                  {t('auditLog.resetFiltersBtn')}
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
                  {t('auditLog.modalTitle', { id: selectedLog.id })}
                </h2>
                <p className="diff-modal__sub">
                  {translateAuditText(selectedLog.reason || selectedLog.summary, lang) || t('auditLog.noReasonFallback')}
                </p>
              </div>
              <button
                ref={closeModalBtnRef}
                type="button"
                className="btn btn-secondary"
                onClick={handleCloseDiff}
                aria-label={t('auditLog.closeModalAria')}
              >
                {t('common.close')}
              </button>
            </div>

            <div className="diff-modal__body">
              <div className="diff-meta-grid">
                <div className="diff-meta-item">
                  <span className="diff-meta-label">{t('auditLog.csvDateTime')}</span>
                  <span className="diff-meta-val">
                    {formatBangkokDateTime(selectedLog.acted_at, lang)}
                  </span>
                </div>

                <div className="diff-meta-item">
                  <span className="diff-meta-label">{t('auditLog.colActor')}</span>
                  <span className="diff-meta-val">
                    {selectedLog.actor?.email || t('auditLog.systemActor')}
                  </span>
                </div>

                <div className="diff-meta-item">
                  <span className="diff-meta-label">{t('auditLog.colCompany')}</span>
                  <span className="diff-meta-val">
                    {selectedLog.company?.name || t('auditLog.systemWide')}
                  </span>
                </div>

                <div className="diff-meta-item">
                  <span className="diff-meta-label">{t('auditLog.colAction')}</span>
                  <span className="diff-meta-val">
                    <StatusBadge
                      variant={getActionMeta(selectedLog.action, t).variant}
                      label={getActionMeta(selectedLog.action, t).label}
                    />
                  </span>
                </div>

                <div className="diff-meta-item">
                  <span className="diff-meta-label">{t('auditLog.csvTargetTable')}</span>
                  <span className="diff-meta-val mono">{selectedLog.target_table || '-'}</span>
                </div>

                <div className="diff-meta-item">
                  <span className="diff-meta-label">{t('auditLog.csvTargetId')}</span>
                  <span className="diff-meta-val mono">{selectedLog.target_id ?? '-'}</span>
                </div>
              </div>

              <div className="diff-grid">
                <div className="diff-box diff-box--before">
                  <h3 className="diff-box__title diff-box__title--before">
                    {t('auditLog.oldValuesTitle')}
                  </h3>
                  <pre className="json-pre">
                    {formatDiffJson(
                      selectedLog.old_values,
                      t('auditLog.oldValuesEmpty'),
                    )}
                  </pre>
                </div>

                <div className="diff-box diff-box--after">
                  <h3 className="diff-box__title diff-box__title--after">
                    {t('auditLog.newValuesTitle')}
                  </h3>
                  <pre className="json-pre">
                    {formatDiffJson(selectedLog.new_values, t('auditLog.newValuesEmpty'))}
                  </pre>
                </div>
              </div>
            </div>

            <div className="diff-modal__foot">
              <button type="button" className="btn btn-primary" onClick={handleCloseDiff}>
                {t('auditLog.closeWindowBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
