import { useEffect, useId, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { approvalsApi, openAttachment } from '../../api/approvals.js'
import { listAllAssetRequests } from '../../api/assets.js'
import { listEarlyLeaveApprovals } from '../../api/earlyLeave.js'
import { ConfirmDialog,
  DataTable,
  ErrorMessage,
  LoadingState,
  StatusBadge, SelectDropdown } from '../../components/common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate, formatTime } from '../attendanceFormat.js'
import { Kpi, Toast } from '../attendanceShared.jsx'
import AssetApprovalsPanel from '../../components/assets/AssetApprovalsPanel.jsx'
import EarlyLeaveApprovalsPanel from '../../components/attendance/EarlyLeaveApprovalsPanel.jsx'
import './approvals.css'

const STATUS_VARIANTS = {
  pending: 'info',
  need_reason: 'warning',
  approved: 'success',
  rejected: 'danger',
}

function formatDateTime(value) {
  if (!value || typeof value !== 'string') return '-'
  const datePart = value.slice(0, 10)
  const timeMatch = value.match(/[T ](\d{2}:\d{2})/)
  const dateText = formatDate(datePart)
  return timeMatch ? `${dateText} ${timeMatch[1]}` : dateText
}

export default function ApprovalsPage() {
  const { user, role } = useAuth()
  const { t } = useLang()
  const outletCtx = useOutletContext()
  const updateNavBadge = outletCtx?.updateNavBadge
  const isSuperAdmin = role === 'SA'
  const isAssetApprover = role === 'HR' || role === 'ADMIN'

  const searchInputId = useId()
  const statusSelectId = useId()
  const monthInputId = useId()
  const detailModalTitleId = useId()

  const [activeTab, setActiveTab] = useState('all')
  const [filters, setFilters] = useState({
    type: '',
    status: 'all',
    month: '',
  })
  const [searchQuery, setSearchQuery] = useState('')
  const [rows, setRows] = useState([])
  const [meta, setMeta] = useState(null)
  const [assetPendingCount, setAssetPendingCount] = useState(0)
  const [earlyLeavePendingCount, setEarlyLeavePendingCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [toast, setToast] = useState(null)

  const [selected, setSelected] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailError, setDetailError] = useState(null)
  const [action, setAction] = useState(null)
  const [saving, setSaving] = useState(false)

  const actionsConfig = {
    approve: {
      title: t('approvals.actions.approveTitle'),
      confirm: t('approvals.actions.approveConfirm'),
      variant: 'primary',
      requireReason: false,
      label: t('approvals.actions.approveLabel'),
    },
    reject: {
      title: t('approvals.actions.rejectTitle'),
      confirm: t('approvals.actions.rejectConfirm'),
      variant: 'danger',
      requireReason: true,
      label: t('approvals.actions.rejectLabel'),
    },
    askReason: {
      title: t('approvals.actions.askReasonTitle'),
      confirm: t('approvals.actions.askReasonConfirm'),
      variant: 'primary',
      requireReason: true,
      label: t('approvals.actions.askReasonLabel'),
    },
  }

  function renderStatusBadge(status) {
    const variant = STATUS_VARIANTS[status] || 'neutral'
    const key = `approvals.status.${status}`
    const label = t(key)
    return <StatusBadge variant={variant} label={label !== key ? label : status} />
  }

  function typeLabel(type) {
    const key = `approvals.types.${type}`
    const label = t(key)
    return label !== key ? label : type
  }

  /** ช่วงเวลาที่ลา: รายชั่วโมงแสดงเวลา · เต็มวันที่คร่อมหลายวันแสดงเป็น "หลายวัน" (ตกลง 11 ธ.ค. 2569) */
  function leavePeriodLabel(d) {
    if (d.period === 'hourly' && d.start_time && d.end_time) {
      return t('approvals.hourlyPeriod', { start: d.start_time, end: d.end_time, hours: d.hours })
    }
    const key = d.period === 'full' && d.end_date !== d.start_date ? 'multi' : d.period
    const text = t(`leave.period.${key}`)
    return text !== `leave.period.${key}` ? text : d.period
  }

  /** จำนวนวันลา และส่วนที่ไม่รับค่าจ้าง (ถ้ามี) */
  function leaveDaysLabel(d) {
    if (!d || d.total_days == null) return '-'
    return Number(d.unpaid_days) > 0
      ? t('approvals.daysWithUnpaid', { days: d.total_days, unpaid: d.unpaid_days })
      : t('leave.page.daysUnit', { days: d.total_days })
  }

  function summaryOf(item) {
    const d = item?.detail ?? item
    if (!d) return '-'
    if (item?.type === 'leave') {
      if (!d.start_date && !d.end_date && !d.leave_type_name) return item?.reason || '-'
      const range =
        d.start_date === d.end_date
          ? formatDate(d.start_date)
          : `${formatDate(d.start_date)} – ${formatDate(d.end_date)}`
      return `${d.leave_type_name || '-'} · ${range} · ${leavePeriodLabel(d)} · ${leaveDaysLabel(d)}`
    }
    if (!d.work_date && !d.current_check_in && !d.new_check_in) return item?.reason || '-'
    return `${formatDate(d.work_date)} · ${formatTime(d.current_check_in)}–${formatTime(d.current_check_out)} → ${
      d.new_check_in ? formatTime(d.new_check_in) : t('approvals.unchanged')
    }–${d.new_check_out ? formatTime(d.new_check_out) : t('approvals.unchanged')}`
  }

  useEffect(() => {
    if (!isSuperAdmin || activeTab === 'asset' || activeTab === 'early_leave') return undefined
    let cancelled = false
    async function fetchRows() {
      setLoading(true)
      setError(null)
      try {
        const res = await approvalsApi.list(filters)
        if (!cancelled) {
          setRows(res.data ?? [])
          setMeta(res.meta ?? null)
        }
      } catch (e) {
        if (!cancelled) setError(e)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    fetchRows()
    return () => {
      cancelled = true
    }
  }, [filters, refreshKey, isSuperAdmin, activeTab, updateNavBadge])

  useEffect(() => {
    if (!isSuperAdmin && !isAssetApprover) return undefined
    let cancelled = false
    listAllAssetRequests({ status: 'pending' })
      .then((res) => {
        if (!cancelled) {
          const items = res?.data ?? []
          const nextAssetCount = Array.isArray(items) ? items.length : 0
          setAssetPendingCount(nextAssetCount)
          updateNavBadge?.('/admin/assets', nextAssetCount)
        }
      })
      .catch(() => {
        if (!cancelled) setAssetPendingCount(0)
      })
    return () => {
      cancelled = true
    }
  }, [refreshKey, isSuperAdmin, isAssetApprover, activeTab, updateNavBadge])

  // โหลดจำนวนคำขอออกก่อนเวลาสำหรับ HR/Admin (SA อ่านจาก meta.gate.early_leave อยู่แล้ว)
  useEffect(() => {
    if (isSuperAdmin || !isAssetApprover) return undefined
    let cancelled = false
    listEarlyLeaveApprovals({ status: 'pending' })
      .then((res) => {
        if (!cancelled) {
          const count = res?.meta?.pending_count ?? (Array.isArray(res?.data) ? res.data.length : 0)
          setEarlyLeavePendingCount(count)
        }
      })
      .catch(() => {
        if (!cancelled) setEarlyLeavePendingCount(0)
      })
    return () => {
      cancelled = true
    }
  }, [refreshKey, isSuperAdmin, isAssetApprover])

  // ซิงก์ Sidebar Badge /admin/approvals ให้รวมใบลา (pending+need_reason) + แก้เวลา + ออกก่อนเวลา + คำขออุปกรณ์
  useEffect(() => {
    if (!updateNavBadge) return
    if (isSuperAdmin) {
      if (!meta || filters.company_id || filters.month) return
      const gateBase =
        meta?.gate?.total ??
        (meta?.gate?.leave ?? 0) +
          (meta?.gate?.time_correction ?? 0) +
          (meta?.gate?.early_leave ?? 0)
      updateNavBadge('/admin/approvals', gateBase + assetPendingCount)
    } else if (isAssetApprover) {
      updateNavBadge('/admin/approvals', earlyLeavePendingCount + assetPendingCount)
    }
  }, [
    isSuperAdmin,
    isAssetApprover,
    meta,
    filters.company_id,
    filters.month,
    assetPendingCount,
    earlyLeavePendingCount,
    updateNavBadge,
  ])

  useEffect(() => {
    if (!selected) return undefined
    let cancelled = false
    approvalsApi
      .show(selected.type, selected.id)
      .then((res) => {
        if (!cancelled) {
          setDetail(res.data)
          setDetailError(null)
        }
      })
      .catch((e) => {
        if (!cancelled) setDetailError(e)
      })
    return () => {
      cancelled = true
    }
  }, [selected, refreshKey])

  useEffect(() => {
    if (!selected || action) return undefined
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setSelected(null)
        setDetail(null)
        setDetailError(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [selected, action])

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return rows.filter((r) => {
      if (activeTab === 'history' && r.is_open) return false
      if (activeTab !== 'history' && filters.status === 'all' && r.is_open === false) return false
      if (!q) return true
      const name = (r.employee?.name || '').toLowerCase()
      const code = (r.employee?.employee_code || '').toLowerCase()
      const idText = String(r.id || '').toLowerCase()
      return name.includes(q) || code.includes(q) || idText.includes(q)
    })
  }, [rows, searchQuery, activeTab, filters.status])

  function closeDetailModal() {
    setSelected(null)
    setDetail(null)
    setDetailError(null)
  }

  function handleTabChange(nextTab) {
    setActiveTab(nextTab)
    closeDetailModal()
    if (nextTab === 'asset' || nextTab === 'early_leave') return

    setFilters((prev) => {
      if (nextTab === 'history') {
        return { ...prev, type: '', status: 'all' }
      }
      return {
        ...prev,
        type: nextTab === 'all' ? '' : nextTab,
        status: activeTab === 'history' ? 'all' : prev.status,
      }
    })
  }

  async function confirmAction(comment) {
    const fn = {
      approve: approvalsApi.approve,
      reject: approvalsApi.reject,
      askReason: approvalsApi.askReason,
    }[action]
    setSaving(true)
    try {
      const res = await fn(detail.type, detail.id, comment)
      setToast({
        type: 'success',
        message: `${res.message} · ${detail.employee.name}`,
      })
      setDetail(res.data)
      setRefreshKey((k) => k + 1)
    } catch (e) {
      setToast(null)
      setDetailError(e)
    } finally {
      setSaving(false)
      setAction(null)
    }
  }

  const setFilter = (key) => (e) => setFilters((prev) => ({ ...prev, [key]: e.target.value }))

  if (!isSuperAdmin && !isAssetApprover) {
    return (
      <div className="att-page">
        <section className="att-card apr-denied-card">
          <StatusBadge variant="danger" label={t('approvals.deniedBadge')} />
          <h2 className="att-card__title">{t('approvals.deniedTitle')}</h2>
          <p className="att-cell__sub">{t('approvals.deniedDesc')}</p>
        </section>
      </div>
    )
  }

  if (!isSuperAdmin) {
    return (
      <div className="att-page">
        <div className="apr-scope-banner" role="status">
          <div>
            <strong>{t('approvals.hrScopeTitle')}</strong>
          </div>
          <StatusBadge variant="info" label={user?.company_name || t('approvals.assignedCompany')} />
        </div>
        {/* HR และ Admin อนุมัติได้เฉพาะคำขอทรัพย์สิน (Feature 10) และคำขอออกก่อนเวลา (16 ธ.ค. 2569) */}
        <EarlyLeaveApprovalsPanel onChanged={() => setRefreshKey((k) => k + 1)} />
        <AssetApprovalsPanel />
      </div>
    )
  }

  // ตัวเลขบน Tab อ่านจาก meta.gate เสมอ (นับรวมใบลา pending+need_reason + แก้เวลา + ออกก่อนเวลา + คำขออุปกรณ์)
  const tabLeaveCount = meta?.gate?.leave ?? 0
  const tabTimeCount = meta?.gate?.time_correction ?? 0
  const tabEarlyLeaveCount = meta?.gate?.early_leave ?? 0
  const tabAllCount = tabLeaveCount + tabTimeCount + tabEarlyLeaveCount + assetPendingCount

  // ตัวเลขบน KPI และแถบสัดส่วนคำนวณจากรายการที่แสดงจริง (ไม่นับรวมรายการที่ปิดไปแล้ว)
  const leaveCount = filteredRows.filter((r) => r.type === 'leave').length
  const timeCount = filteredRows.filter((r) => r.type === 'time_correction').length
  const filterTotal = filteredRows.length
  const overdueCount = meta?.gate?.overdue ?? meta?.overdue ?? 0
  const gateTotal = meta?.gate?.total ?? (tabLeaveCount + tabTimeCount)
  const gateOverdue = meta?.gate?.overdue ?? overdueCount
  const gatePassed = meta?.gate
    ? meta.gate.passed
    : filters.status === 'pending' && filterTotal === 0
  const deadlineDays = meta?.approval_deadline_days
  const deadlineText =
    deadlineDays === null || deadlineDays === undefined
      ? t('approvals.deadlineDefault')
      : deadlineDays === 0
        ? t('approvals.deadlineEndOfMonth')
        : t('approvals.deadlineDaysBefore', { days: deadlineDays })
  const leavePct = filterTotal > 0 ? Math.round((leaveCount / filterTotal) * 100) : 0
  const timePct = filterTotal > 0 ? 100 - leavePct : 0

  const columns = [
    {
      key: 'type',
      label: t('approvals.colType'),
      render: (r) => (
        <StatusBadge
          variant={r.type === 'leave' ? 'warning' : 'info'}
          showDot={false}
          label={typeLabel(r.type)}
        />
      ),
    },
    {
      key: 'employee',
      label: t('approvals.colEmployee'),
      render: (r) => (
        <div className="att-cell">
          <span className="att-cell__main">
            {r.employee.name}
            {r.employee.is_own && (
              <>
                {' '}
                <StatusBadge variant="warning" showDot={false} label={t('approvals.ownRequest')} />
              </>
            )}
          </span>
          <span className="att-cell__sub">
            {r.employee.employee_code} · {r.employee.team ?? t('approvals.noTeam')} ·{' '}
            {r.employee.company}
          </span>
        </div>
      ),
    },
    {
      key: 'summary',
      label: t('approvals.colSummary'),
      render: (r) => <span className="att-note">{summaryOf(r)}</span>,
    },
    {
      key: 'deadline',
      label: t('approvals.colDeadline'),
      render: (r) => {
        const overdue =
          r.is_open && r.deadline && meta?.server_date && r.deadline < meta.server_date
        return r.deadline ? (
          <StatusBadge
            variant={overdue ? 'danger' : 'neutral'}
            showDot={Boolean(overdue)}
            label={`${formatDate(r.deadline)}${overdue ? t('approvals.overdueTag') : ''}`}
          />
        ) : (
          '-'
        )
      },
    },
    {
      key: 'status',
      label: t('approvals.colStatus'),
      render: (r) => renderStatusBadge(r.status),
    },
    {
      key: 'open',
      label: t('approvals.colAction'),
      align: 'right',
      render: (r) => (
        <button
          type="button"
          className="btn btn-secondary btn-sm apr-touch-btn"
          onClick={() => {
            setDetail(null)
            setDetailError(null)
            setSelected({ type: r.type, id: r.id })
          }}
        >
          {t('approvals.viewDetails')}
        </button>
      ),
    },
  ]

  const d = detail?.detail
  const isOwn = Boolean(detail?.employee?.is_own)
  const canDecide = !isOwn && detail?.status === 'pending'
  const canReject =
    !isOwn && Boolean(detail) && ['pending', 'need_reason'].includes(detail.status)

  return (
    <div className="att-page">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {error && (
        <ErrorMessage error={error} showCode onRetry={() => setRefreshKey((k) => k + 1)} />
      )}

      {meta && (
        <div
          className={`apr-gate-banner ${gatePassed ? 'apr-gate-banner--clear' : ''}`}
          role="status"
        >
          <div>
            <strong>
              {gatePassed ? t('approvals.gateReadyTitle') : t('approvals.gatePendingTitle')}
            </strong>
            <div className="apr-gate-banner__sub">
              {gatePassed
                ? t('approvals.gateReadySub')
                : t('approvals.gatePendingSub', {
                    deadline: deadlineText,
                    overduePart:
                      gateOverdue > 0
                        ? t('approvals.gateOverduePart', { count: gateOverdue })
                        : '',
                  })}
            </div>
          </div>
          <StatusBadge
            variant={gatePassed ? 'success' : gateOverdue > 0 ? 'danger' : 'warning'}
            label={
              gatePassed
                ? t('approvals.gateReadyBadge')
                : gateOverdue > 0
                  ? t('approvals.gateOverdueBadge', { count: gateOverdue })
                  : t('approvals.gatePendingBadge', { count: gateTotal })
            }
          />
        </div>
      )}

      {meta && (
        <section className="att-kpis apr-kpis" aria-label={t('approvals.kpiAria')}>
          <Kpi label={t('approvals.kpiTotal')} value={filterTotal} tone="info" />
          <Kpi label={t('approvals.kpiLeave')} value={leaveCount} tone="warning" />
          <Kpi label={t('approvals.kpiTime')} value={timeCount} tone="success" />
          <Kpi label={t('approvals.tabEarlyLeave')} value={tabEarlyLeaveCount} tone="warning" />
          <Kpi
            label={t('approvals.kpiOverdue')}
            value={overdueCount}
            hint={t('approvals.kpiOverdueHint', { deadline: deadlineText })}
            tone="danger"
          />
        </section>
      )}

      {meta && activeTab !== 'history' && activeTab !== 'asset' && activeTab !== 'early_leave' && (
        <section className="apr-prop-card" aria-label={t('approvals.propAria')}>
          <div className="apr-prop-head">
            <strong>{t('approvals.propTitle', { total: filterTotal })}</strong>
            <div className="apr-prop-legend">
              <button
                type="button"
                className="apr-prop-btn"
                onClick={() => handleTabChange('leave')}
              >
                <span className="apr-dot apr-dot--leave" />
                {t('approvals.kpiLeave')} <strong>{leaveCount}</strong> ({leavePct}%)
              </button>
              <button
                type="button"
                className="apr-prop-btn"
                onClick={() => handleTabChange('time_correction')}
              >
                <span className="apr-dot apr-dot--time" />
                {t('approvals.kpiTime')} <strong>{timeCount}</strong> ({timePct}%)
              </button>
            </div>
          </div>
          <div className="apr-bar">
            {filterTotal > 0 ? (
              <>
                {leaveCount > 0 && (
                  <button
                    type="button"
                    className="apr-seg apr-seg--leave"
                    style={{ width: `${leavePct}%` }}
                    title={`${t('approvals.kpiLeave')}: ${leaveCount} (${leavePct}%)`}
                    onClick={() => handleTabChange('leave')}
                  />
                )}
                {timeCount > 0 && (
                  <button
                    type="button"
                    className="apr-seg apr-seg--time"
                    style={{ width: `${timePct}%` }}
                    title={`${t('approvals.kpiTime')}: ${timeCount} (${timePct}%)`}
                    onClick={() => handleTabChange('time_correction')}
                  />
                )}
              </>
            ) : (
              <div className="apr-seg apr-seg--clear" style={{ width: '100%' }} />
            )}
          </div>
        </section>
      )}

      <section className="att-card apr-full-card">
        <div className="apr-tabs" role="tablist" aria-label={t('nav.items.approvals')}>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'all'}
          className={`apr-tab ${activeTab === 'all' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('all')}
        >
          {t('approvals.tabAll')}
          {meta && <span className="apr-tab__count">{tabAllCount}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'leave'}
          className={`apr-tab ${activeTab === 'leave' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('leave')}
        >
          {t('approvals.tabLeave')}
          {meta && <span className="apr-tab__count">{tabLeaveCount}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'time_correction'}
          className={`apr-tab ${activeTab === 'time_correction' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('time_correction')}
        >
          {t('approvals.tabTime')}
          {meta && <span className="apr-tab__count">{tabTimeCount}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'asset'}
          className={`apr-tab ${activeTab === 'asset' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('asset')}
        >
          {t('approvals.tabAsset')}
          <span className="apr-tab__count">{assetPendingCount}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'early_leave'}
          className={`apr-tab ${activeTab === 'early_leave' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('early_leave')}
        >
          {t('approvals.tabEarlyLeave')}
          {meta?.gate && <span className="apr-tab__count">{meta.gate.early_leave ?? 0}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'history'}
          className={`apr-tab ${activeTab === 'history' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('history')}
        >
          {t('approvals.tabHistory')}
        </button>
      </div>

        {activeTab === 'asset' ? (
          // Super admin อนุมัติคำขอทรัพย์สินในแท็บนี้ (Feature 10)
          <AssetApprovalsPanel />
        ) : activeTab === 'early_leave' ? (
          // คำขอออกก่อนเวลา (16 ธ.ค. 2569) · อนุมัติแล้วรีเฟรชตัวนับใน gate
          <EarlyLeaveApprovalsPanel onChanged={() => setRefreshKey((k) => k + 1)} />
        ) : (
          <DataTable
            columns={columns}
            rows={filteredRows}
            rowKey={(r) => `${r.type}-${r.id}`}
            loading={loading}
            emptyMessage={t('approvals.emptyList')}
            filters={
              <div className="att-filters">
                <input
                  id={searchInputId}
                  type="search"
                  className="input-control apr-touch-input"
                  aria-label={t('approvals.searchPlaceholder')}
                  placeholder={t('approvals.searchPlaceholder')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {activeTab !== 'history' && (
                  <SelectDropdown
                    id={statusSelectId}
                    className="input-control apr-touch-input"
                    aria-label={t('approvals.colStatus')}
                    value={filters.status}
                    onChange={setFilter('status')}
                  >
                    {Object.keys(STATUS_VARIANTS).map((value) => (
                      <option key={value} value={value}>
                        {t(`approvals.status.${value}`)}
                      </option>
                    ))}
                    <option value="all">{t('approvals.allStatuses')}</option>
                  </SelectDropdown>
                )}
                <input
                  id={monthInputId}
                  type="month"
                  className="input-control apr-touch-input"
                  aria-label={t('approvals.monthAria')}
                  value={filters.month}
                  onChange={setFilter('month')}
                />
              </div>
            }
          />
        )}
      </section>

      {selected && (
        <div
          className="apr-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby={detailModalTitleId}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDetailModal()
          }}
        >
          <div className="apr-modal">
            <div className="apr-modal__head">
              <div>
                <h2 id={detailModalTitleId} className="att-card__title">
                  {t('approvals.detailTitle')}
                </h2>
                {detail && (
                  <p className="att-cell__sub">
                    {typeLabel(detail.type)} · {detail.employee.name} ({detail.employee.employee_code})
                  </p>
                )}
              </div>
            </div>

            {detailError && (
              <ErrorMessage
                error={detailError}
                title={t('approvals.detailErrorTitle')}
                showCode
                onDismiss={() => setDetailError(null)}
              />
            )}

            {!detail && !detailError && (
              <LoadingState compact message={t('approvals.detailLoading')} />
            )}

            {detail && (
              <div className="att-punch">
                <div className="apr-modal__meta">
                  <span className="att-cell__sub">
                    {t('approvals.submittedAt', {
                      date: formatDateTime(detail.submitted_at),
                      deadline: formatDate(detail.deadline),
                    })}
                  </span>
                  {renderStatusBadge(detail.status)}
                </div>

                {detail.type === 'leave' ? (
                  <div className="att-punch__times">
                    <div className="att-punch__slot">
                      <span className="att-punch__slot-label">
                        {d.leave_type_name} · {leavePeriodLabel(d)}
                      </span>
                      <span className="att-punch__slot-value">
                        {leaveDaysLabel(d)}
                      </span>
                      <span className="att-cell__sub">
                        {formatDate(d.start_date)} – {formatDate(d.end_date)}
                      </span>
                    </div>
                    <div className="att-punch__slot">
                      <span className="att-punch__slot-label">{t('approvals.attachments')}</span>
                      {d.attachments.length === 0 && (
                        <span className="att-cell__sub">{t('approvals.noAttachments')}</span>
                      )}
                      {d.attachments.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          className="btn btn-ghost btn-sm att-attachment apr-touch-btn"
                          title={a.name}
                          onClick={() => openAttachment(a.id).catch((e) => setDetailError(e))}
                        >
                          <span className="att-attachment__name">{a.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="att-punch__times">
                    <div className="att-punch__slot">
                      <span className="att-punch__slot-label">
                        {t('approvals.origTime', { date: formatDate(d.work_date) })}
                      </span>
                      <span className="att-punch__slot-value">
                        {formatTime(d.current_check_in)} – {formatTime(d.current_check_out)}
                      </span>
                      <span className="att-cell__sub">
                        {d.current_status
                          ? t(`attendance.status.${d.current_status}`)
                          : t('approvals.noCheckIn')}
                      </span>
                    </div>
                    <div className="att-punch__slot">
                      <span className="att-punch__slot-label">{t('approvals.requestedTime')}</span>
                      <span className="att-punch__slot-value">
                        {d.new_check_in ? formatTime(d.new_check_in) : t('approvals.unchanged')} –{' '}
                        {d.new_check_out ? formatTime(d.new_check_out) : t('approvals.unchanged')}
                      </span>
                      <span className="att-cell__sub">{t('approvals.recalcNote')}</span>
                    </div>
                  </div>
                )}

                <div className="att-cell">
                  <span className="att-punch__slot-label">{t('approvals.empReason')}</span>
                  <span>{d.reason || '-'}</span>
                </div>

                <div className="att-cell">
                  <span className="att-punch__slot-label">{t('approvals.historyTitle')}</span>
                  {detail.history.length === 0 && (
                    <span className="att-cell__sub">{t('approvals.noHistory')}</span>
                  )}
                  {detail.history.length > 0 && (
                    <div className="apr-timeline">
                      {detail.history.map((h) => {
                        const hKey = `approvals.historyAction.${h.action}`
                        const hLabel = t(hKey)
                        return (
                          <div key={h.id} className="apr-timeline__item">
                            <div className="apr-timeline__head">
                              {h.actor} · {hLabel !== hKey ? hLabel : h.action}
                            </div>
                            <div className="att-cell__sub">
                              {formatDateTime(h.acted_at)}
                              {h.comment ? ` — ${h.comment}` : ''}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>

                {isOwn && detail.is_open && (
                  <div className="att-toast att-toast--warning" role="note">
                    {t('approvals.ownNotice')}
                  </div>
                )}

                <div className="apr-modal__foot">
                  <button
                    type="button"
                    className="btn btn-secondary apr-touch-btn"
                    onClick={closeDetailModal}
                  >
                    {t('common.cancel')}
                  </button>
                  {canDecide && detail.type === 'leave' && (
                    <button
                      type="button"
                      className="btn btn-secondary apr-touch-btn"
                      onClick={() => setAction('askReason')}
                    >
                      {t('approvals.askReasonBtn')}
                    </button>
                  )}
                  {canReject && (
                    <button
                      type="button"
                      className="btn btn-danger apr-touch-btn"
                      onClick={() => setAction('reject')}
                    >
                      {t('approvals.rejectBtn')}
                    </button>
                  )}
                  {canDecide && (
                    <button
                      type="button"
                      className="btn btn-primary apr-touch-btn"
                      onClick={() => setAction('approve')}
                    >
                      {t('approvals.approveBtn')}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(action)}
        title={action ? actionsConfig[action].title : ''}
        description={
          detail
            ? t('approvals.confirmDesc', {
                type: typeLabel(detail.type),
                name: detail.employee.name,
                summary: summaryOf(detail),
              })
            : ''
        }
        confirmLabel={action ? actionsConfig[action].confirm : t('common.confirm')}
        variant={action ? actionsConfig[action].variant : 'primary'}
        showReason
        requireReason={action ? actionsConfig[action].requireReason : false}
        reasonLabel={action ? actionsConfig[action].label : ''}
        loading={saving}
        onConfirm={confirmAction}
        onCancel={() => setAction(null)}
      />
    </div>
  )
}
