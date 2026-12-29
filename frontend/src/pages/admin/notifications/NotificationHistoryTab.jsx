import { useCallback, useEffect, useRef, useState } from 'react'
import {
  listNotifications,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_EVENTS,
  NOTIFICATION_STATUSES,
} from '../../../api/notifications.js'
import { DataTable, DateInput, ErrorMessage, SelectDropdown, StatusBadge } from '../../../components/common/index.js'
import { useLang } from '../../../contexts/languageContextValue.js'
import { formatDateTime } from '../../attendanceFormat.js'
import NotificationDetailDialog from './NotificationDetailDialog.jsx'

const INITIAL_FILTERS = { search: '', from: '', to: '', company_id: '', event: '', channel: '', status: '' }
const STATUS_VARIANT = { queued: 'warning', sent: 'success', failed: 'danger' }
/** รหัสสาเหตุที่มีคำแปล · รหัสอื่นจาก Slack แสดงตามที่ได้รับ */
const KNOWN_REASONS = [
  'delivery_failed',
  'channel_disabled',
  'invalid_auth',
  'token_revoked',
  'missing_scope',
  'channel_not_found',
  'not_in_channel',
  'users_not_found',
]

export default function NotificationHistoryTab({ companies }) {
  const { t } = useLang()
  const [filters, setFilters] = useState(INITIAL_FILTERS)
  const [page, setPage] = useState(1)
  const [result, setResult] = useState({ rows: [], meta: { current_page: 1, last_page: 1, total: 0 } })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [selected, setSelected] = useState(null)
  const triggerRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    // หน่วงเพื่อไม่ให้เรียก API ทุกตัวอักษรที่พิมพ์ค้นหา
    const timer = setTimeout(async () => {
      try {
        const response = await listNotifications({ ...filters, search: filters.search.trim(), page })
        if (cancelled) return
        setResult({ rows: response.data, meta: response.meta })
        setError(null)
      } catch (err) {
        if (!cancelled) setError(err)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [filters, page, reloadKey])

  function handleFilterChange(field, value) {
    if (filters[field] === value) return
    setFilters((prev) => ({ ...prev, [field]: value }))
    setPage(1)
    setLoading(true)
  }

  function renderSelect(field, allLabel, options) {
    return (
      <SelectDropdown
        className="input-control audit-filter-select"
        aria-label={t(`notifications.filter.${field}`)}
        value={filters[field]}
        onChange={(event) => handleFilterChange(field, event.target.value)}
      >
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </SelectDropdown>
    )
  }

  const reasonText = (row) =>
    row.error && (KNOWN_REASONS.includes(row.error) ? t(`notifications.reasons.${row.error}`) : row.error)

  const closeDetail = useCallback(() => {
    setSelected(null)
    triggerRef.current?.focus()
  }, [])

  const columns = [
    {
      key: 'created_at',
      label: t('notifications.col.time'),
      className: 'notification-col-time',
      render: (row) => formatDateTime(row.created_at),
    },
    {
      key: 'event',
      label: t('notifications.col.event'),
      className: 'notification-col-event',
      render: (row) => (
        <div className="notification-line">
          <div className="audit-cell-primary">{t(`notifications.events.${row.event}`)}</div>
          <div className="audit-cell-sub">{row.subject}</div>
        </div>
      ),
    },
    {
      key: 'recipient',
      label: t('notifications.col.recipient'),
      className: 'notification-col-recipient',
      render: (row) =>
        row.recipient ? (
          <div className="notification-line">
            <div className="audit-cell-primary">{row.recipient.name}</div>
            <div className="audit-cell-sub">{row.recipient.email}</div>
          </div>
        ) : (
          t('notifications.companyChannel')
        ),
    },
    ...(companies.length > 1
      ? [{ key: 'company', label: t('notifications.company'), className: 'notification-col-company', render: (row) => row.company?.name ?? '-' }]
      : []),
    { key: 'channel', label: t('notifications.col.channel'), render: (row) => t(`notifications.channels.${row.channel}`) },
    {
      key: 'status',
      label: t('notifications.col.status'),
      render: (row) => (
        <div>
          <StatusBadge variant={STATUS_VARIANT[row.status]} label={t(`notifications.statuses.${row.status}`)} />
          {row.error && <div className="audit-cell-sub">{reasonText(row)}</div>}
        </div>
      ),
    },
    {
      key: 'actions',
      label: t('notifications.col.actions'),
      render: (row) => (
        <button
          type="button"
          className="btn btn-secondary"
          onClick={(event) => {
            triggerRef.current = event.currentTarget
            setSelected(row)
          }}
        >
          {t('notifications.detail.open')}
        </button>
      ),
    },
  ]

  return (
    <div className="settings-card-stack notification-history">
      <div className="audit-filter-bar" role="search" aria-label={t('notifications.filter.aria')}>
        <input
          type="search"
          className="input-control audit-filter-search"
          placeholder={t('notifications.filter.search')}
          aria-label={t('notifications.filter.search')}
          maxLength={100}
          value={filters.search}
          onChange={(event) => handleFilterChange('search', event.target.value)}
        />
        <div className="audit-date-range">
          <DateInput
            aria-label={t('notifications.filter.from')}
            value={filters.from}
            onChange={(event) => handleFilterChange('from', event.target.value)}
          />
          <span className="audit-date-sep">–</span>
          <DateInput
            aria-label={t('notifications.filter.to')}
            value={filters.to}
            onChange={(event) => handleFilterChange('to', event.target.value)}
          />
        </div>
        {companies.length > 1 &&
          renderSelect('company_id', t('common.allCompanies'), companies.map((c) => ({ value: String(c.id), label: c.name })))}
        {renderSelect('event', t('notifications.filter.allEvents'), NOTIFICATION_EVENTS.map((v) => ({ value: v, label: t(`notifications.events.${v}`) })))}
        {renderSelect('channel', t('notifications.filter.allChannels'), NOTIFICATION_CHANNELS.map((v) => ({ value: v, label: t(`notifications.channels.${v}`) })))}
        {renderSelect('status', t('notifications.filter.allStatuses'), NOTIFICATION_STATUSES.map((v) => ({ value: v, label: t(`notifications.statuses.${v}`) })))}
      </div>

      {error && (
        <ErrorMessage
          error={error.errors?.to?.[0] ?? error}
          onRetry={() => {
            setLoading(true)
            setReloadKey((prev) => prev + 1)
          }}
        />
      )}

      <DataTable
        columns={columns}
        rows={error ? [] : result.rows}
        loading={loading}
        mobileStack
        tabletStack
        pagination={{
          page: result.meta.current_page,
          totalPages: result.meta.last_page,
          total: result.meta.total,
          onPageChange: (next) => {
            setLoading(true)
            setPage(next)
          },
        }}
      />

      {selected && (
        <NotificationDetailDialog
          row={selected}
          statusVariant={STATUS_VARIANT[selected.status]}
          reasonText={reasonText(selected)}
          onClose={closeDetail}
        />
      )}
    </div>
  )
}
