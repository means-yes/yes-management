import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { approvalsApi, openAttachment } from '../../api/approvals.js'
import { listAllAssetRequests } from '../../api/assets.js'
import { listEarlyLeaveApprovals } from '../../api/earlyLeave.js'
import { listResignationApprovals } from '../../api/resignations.js'
import ResignationApprovalsPanel from './ResignationApprovalsPanel.jsx'
import { ConfirmDialog,
  DataTable,
  EmployeeAvatar,
  ErrorMessage,
  LoadingState,
  StatusBadge, SelectDropdown } from '../../components/common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { getLeaveTypeDisplayName } from '../../utils/leaveTypeDisplay.js'
import { matchesEmployeeSearch } from '../../utils/employeeName.js'
import { formatDate, formatTime } from '../attendanceFormat.js'
import { Kpi, Toast } from '../attendanceShared.jsx'
import AssetApprovalsPanel from '../../components/assets/AssetApprovalsPanel.jsx'
import EarlyLeaveApprovalsPanel from '../../components/attendance/EarlyLeaveApprovalsPanel.jsx'
import InternLeaveApprovalsPanel from '../../components/leave/InternLeaveApprovalsPanel.jsx'
import './approvals.css'

// สีสถานะแยกจากสีประเภทคำขอ (ใบลา ส้ม · แก้เวลา น้ำเงิน · ออกก่อนเวลา เขียวอมฟ้า · ทรัพย์สิน น้ำตาล · ลาออก ชมพู)
const STATUS_VARIANTS = {
  pending: 'neutral',
  need_reason: 'purple',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
}

function formatDateTime(value) {
  if (!value || typeof value !== 'string') return '-'
  const datePart = value.slice(0, 10)
  const timeMatch = value.match(/[T ](\d{2}:\d{2})/)
  const dateText = formatDate(datePart)
  return timeMatch ? `${dateText} ${timeMatch[1]}` : dateText
}

function displayTime(value) {
  if (!value || typeof value !== 'string') return '-'
  const trimmed = value.trim()
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    return trimmed.slice(0, 5)
  }
  const formatted = formatTime(trimmed)
  return formatted === 'Invalid Date' ? trimmed : formatted
}

function normalizeAssetRow(r) {
  return {
    id: r.id,
    type: 'asset',
    status: r.status,
    is_open: r.status === 'pending',
    deadline: null,
    submitted_at: r.submitted_at || r.created_at || '',
    employee: {
      name: r.employee_name || '-',
      search_names: r.employee_search_names || [],
      employee_code: r.employee_code || '-',
      team: r.team_name || null,
      company: r.company_name || '-',
      is_own: false,
    },
    detail: {
      request_code: r.request_code,
      request_type: r.type, // borrow | return | replace
      asset_code: r.asset_code,
      asset_name: r.asset_name,
      reason: r.reason,
    },
  }
}

function normalizeEarlyLeaveRow(r) {
  return {
    id: r.id,
    type: 'early_leave',
    status: r.status,
    is_open: r.status === 'pending',
    deadline: null,
    submitted_at: r.created_at || '',
    work_date: r.work_date || '',
    employee: {
      name: r.employee?.name || '-',
      search_names: r.employee?.search_names || [],
      employee_code: r.employee?.employee_code || '-',
      team: r.employee?.team || null,
      company: r.employee?.company || '-',
      is_own: Boolean(r.employee?.is_own),
    },
    detail: {
      work_date: r.work_date,
      leave_time: r.leave_time,
      reason: r.reason,
    },
  }
}

// คำขอลาออก (Feature 3 · 18 ธ.ค. 2569) อนุมัติได้เฉพาะ Super admin ในแท็บ "คำขอลาออก"
function normalizeResignationRow(r) {
  return {
    id: r.id,
    type: 'resignation',
    status: r.status,
    is_open: r.status === 'pending',
    deadline: null,
    submitted_at: r.created_at || '',
    employee: {
      name: r.employee?.name || '-',
      search_names: r.employee?.search_names || [],
      employee_code: r.employee?.employee_code || '-',
      team: r.employee?.team || null,
      company: r.employee?.company || '-',
      is_own: false,
    },
    detail: {
      end_date: r.end_date,
      end_reason_label: r.end_reason_label,
      note: r.note,
    },
  }
}

export default function ApprovalsPage() {
  const { user, role } = useAuth()
  const { t, lang } = useLang()
  const outletCtx = useOutletContext()
  const updateNavBadge = outletCtx?.updateNavBadge
  const isSuperAdmin = role === 'SA'
  const isAssetApprover = role === 'HR' || role === 'ADMIN'
  // Lead เปิดหน้านี้ได้เฉพาะใบลานักศึกษาฝึกงานในทีมที่ตนเป็นหัวหน้า (21 ธ.ค. 2569)
  const isLead = role === 'LEAD'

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
  const [assetRows, setAssetRows] = useState([])
  const [earlyLeaveRows, setEarlyLeaveRows] = useState([])
  const [assetLoaded, setAssetLoaded] = useState(false)
  const [earlyLeaveLoaded, setEarlyLeaveLoaded] = useState(false)
  const [resignationRows, setResignationRows] = useState([])
  const [resignationPendingCount, setResignationPendingCount] = useState(0)
  const [resignationLoaded, setResignationLoaded] = useState(false)
  const [internAwaitingCount, setInternAwaitingCount] = useState(0)
  const [internLoaded, setInternLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)

  // ป้าย "ใหม่" (ผู้ใช้สั่ง 22 ธ.ค. 2569): คำขอที่ยื่นหลังการเปิดหน้านี้ครั้งก่อนของบัญชีนี้
  // อ่านเวลาเปิดครั้งก่อนครั้งเดียวตอนเข้าหน้า แล้วบันทึกเวลานี้แทน กลับเข้ามาอีกครั้งป้ายของรายการที่เห็นแล้วจึงหายไป
  // เก็บเฉพาะเวลาใน localStorage ไม่มีข้อมูลพนักงาน · เปิดครั้งแรกยังไม่มีเวลาอ้างอิงจึงไม่ติดป้าย
  const lastSeenKey = user?.id ? `yes-approvals-last-seen:${user.id}` : null
  const [previousSeenAt] = useState(() => {
    if (!lastSeenKey) return null
    try {
      const value = Date.parse(window.localStorage.getItem(lastSeenKey) || '')
      return Number.isNaN(value) ? null : value
    } catch {
      return null
    }
  })
  useEffect(() => {
    if (!lastSeenKey) return
    try {
      window.localStorage.setItem(lastSeenKey, new Date().toISOString())
    } catch {
      // โหมดส่วนตัวของบางเบราว์เซอร์เขียน localStorage ไม่ได้ · ไม่มีป้าย "ใหม่" แต่หน้ายังใช้งานได้
    }
  }, [lastSeenKey])
  const isNewRequest = (r) => {
    if (previousSeenAt === null || !r?.submitted_at) return false
    const submitted = Date.parse(String(r.submitted_at).replace(' ', 'T'))
    return !Number.isNaN(submitted) && submitted > previousSeenAt
  }

  // คำขอแก้เวลา: แยกเข้างาน / ออกงาน ให้เห็นชัดว่าเดิมเป็นอะไรและขอแก้เป็นอะไร (ผู้ใช้สั่ง 22 ธ.ค. 2569)
  // ไม่มีเวลาเดิม = "ไม่มีบันทึก" · ไม่ขอแก้ช่องนั้น = "คงเดิม"
  function timeCorrectionParts(d) {
    return [
      { key: 'in', label: t('approvals.checkInLabel'), from: d?.current_check_in, to: d?.new_check_in },
      { key: 'out', label: t('approvals.checkOutLabel'), from: d?.current_check_out, to: d?.new_check_out },
    ].map((p) => ({
      ...p,
      fromText: p.from ? displayTime(p.from) : t('approvals.noTimeRecorded'),
      toText: p.to ? displayTime(p.to) : t('approvals.unchanged'),
      changed: Boolean(p.to),
    }))
  }
  function timeCorrectionSummary(d) {
    return timeCorrectionParts(d)
      .map((p) => (p.changed ? `${p.label} ${p.fromText} → ${p.toText}` : `${p.label} ${p.toText} (${p.fromText})`))
      .join(' · ')
  }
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
      const leaveName = getLeaveTypeDisplayName(
        { name: d.leave_type_name, name_en: d.leave_type_name_en },
        lang,
        t,
      )
      return `${leaveName} · ${range} · ${leavePeriodLabel(d)} · ${leaveDaysLabel(d)}`
    }
    if (item?.type === 'asset') {
      const reqTypeKey = `assets.requestTypes.${d.request_type}`
      const reqTypeLabel = t(reqTypeKey) !== reqTypeKey ? t(reqTypeKey) : d.request_type
      const assetInfo = [d.asset_code, d.asset_name].filter(Boolean).join(' · ')
      return [reqTypeLabel, assetInfo, d.reason].filter(Boolean).join(' — ') || '-'
    }
    if (item?.type === 'early_leave') {
      const dateText = d.work_date ? formatDate(d.work_date) : '-'
      const timeText = d.leave_time
        ? /^\d{2}:\d{2}$/.test(d.leave_time)
          ? d.leave_time
          : formatTime(d.leave_time)
        : '-'
      return [dateText, timeText, d.reason].filter(Boolean).join(' · ')
    }
    if (item?.type === 'early_leave') {
      const dateText = d.work_date ? formatDate(d.work_date) : '-'
      const timeText = d.leave_time ? displayTime(d.leave_time) : '-'
      return [dateText, timeText, d.reason].filter(Boolean).join(' · ')
    }
    if (item?.type === 'resignation') {
      const dateText = d.end_date ? formatDate(d.end_date) : '-'
      return [t('resignationApprovals.colEndDate') + ' ' + dateText, d.end_reason_label, d.note].filter(Boolean).join(' · ')
    }
    if (!d.work_date && !d.current_check_in && !d.new_check_in) return item?.reason || '-'
    return `${formatDate(d.work_date)} · ${timeCorrectionSummary(d)}`
  }

  useEffect(() => {
    if (!isSuperAdmin || activeTab === 'asset' || activeTab === 'early_leave' || activeTab === 'resignation') return undefined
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
    setAssetLoaded(false)
    const reqStatus =
      activeTab === 'all' && filters.status !== 'all' ? filters.status : 'pending'

    Promise.all([
      listAllAssetRequests({ status: 'pending' }),
      reqStatus !== 'pending' && reqStatus !== 'need_reason'
        ? listAllAssetRequests({ status: reqStatus })
        : null,
    ])
      .then(([pendingRes, filteredRes]) => {
        if (cancelled) return
        const pendingItems = Array.isArray(pendingRes?.data) ? pendingRes.data : []
        setAssetPendingCount(pendingItems.length)
        updateNavBadge?.('/admin/assets', pendingItems.length)

        if (reqStatus === 'need_reason') {
          setAssetRows([])
        } else {
          const listItems = filteredRes
            ? Array.isArray(filteredRes?.data) ? filteredRes.data : []
            : pendingItems
          setAssetRows(listItems.map(normalizeAssetRow))
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAssetPendingCount(0)
          setAssetRows([])
        }
      })
      .finally(() => { if (!cancelled) setAssetLoaded(true) })
    return () => {
      cancelled = true
    }
  }, [refreshKey, isSuperAdmin, isAssetApprover, activeTab, filters.status, updateNavBadge])

  // โหลดรายการและจำนวนคำขอออกก่อนเวลา (ทั้ง SA สำหรับรวมในแท็บ "ทั้งหมด" และ HR/Admin)
  useEffect(() => {
    if (!isSuperAdmin && !isAssetApprover) return undefined
    let cancelled = false
    setEarlyLeaveLoaded(false)
    const reqStatus =
      activeTab === 'all' && filters.status !== 'all' ? filters.status : 'pending'

    if (reqStatus === 'need_reason') {
      setEarlyLeaveRows([])
      setEarlyLeaveLoaded(true)
      return undefined
    }

    listEarlyLeaveApprovals({ status: reqStatus, month: filters.month })
      .then((res) => {
        if (cancelled) return
        const items = Array.isArray(res?.data) ? res.data : []
        const pendingCount =
          res?.meta?.pending_count ?? items.filter((r) => r.status === 'pending').length
        setEarlyLeavePendingCount(pendingCount)
        setEarlyLeaveRows(items.map(normalizeEarlyLeaveRow))
      })
      .catch(() => {
        if (!cancelled) {
          setEarlyLeavePendingCount(0)
          setEarlyLeaveRows([])
        }
      })
      .finally(() => { if (!cancelled) setEarlyLeaveLoaded(true) })
    return () => {
      cancelled = true
    }
  }, [refreshKey, isSuperAdmin, isAssetApprover, activeTab, filters.status, filters.month])

  // โหลดรายการและจำนวนคำขอลาออก (เฉพาะ Super admin · รวมในแท็บ "ทั้งหมด" และตัวเลขบนเมนู)
  useEffect(() => {
    if (!isSuperAdmin) return undefined
    let cancelled = false
    setResignationLoaded(false)
    const reqStatus = activeTab === 'all' && filters.status !== 'all' ? filters.status : 'pending'
    if (reqStatus === 'need_reason') {
      setResignationRows([])
      setResignationLoaded(true)
      return undefined
    }
    listResignationApprovals({ status: reqStatus })
      .then((res) => {
        if (cancelled) return
        const items = Array.isArray(res?.data) ? res.data : []
        setResignationPendingCount(res?.meta?.pending_count ?? items.filter((r) => r.status === 'pending').length)
        setResignationRows(items.map(normalizeResignationRow))
      })
      .catch(() => {
        if (!cancelled) {
          setResignationPendingCount(0)
          setResignationRows([])
        }
      })
      .finally(() => { if (!cancelled) setResignationLoaded(true) })
    return () => {
      cancelled = true
    }
  }, [refreshKey, isSuperAdmin, activeTab, filters.status])

  // ซิงก์ Sidebar Badge /admin/approvals ให้ตรงกับแท็บ "ทั้งหมด" (tabAllCount) เสมอ · ใบลา + แก้เวลา + ออกก่อนเวลา + คำขออุปกรณ์
  const sidebarAllCount = useMemo(() => {
    const leaveN =
      meta?.gate?.leave ?? rows.filter((r) => r.type === 'leave' && r.is_open !== false).length
    const timeN =
      meta?.gate?.time_correction ??
      rows.filter((r) => r.type === 'time_correction' && r.is_open !== false).length
    const earlyN = meta?.gate?.early_leave ?? earlyLeavePendingCount
    return leaveN + timeN + earlyN + assetPendingCount
  }, [meta, rows, earlyLeavePendingCount, assetPendingCount])

  // แผงใบลา Intern ส่งจำนวนใบที่รอผู้ใช้คนนี้ตัดสิน (meta.awaiting_me_count) กลับมาทุกครั้งที่โหลด
  const handleInternChanged = useCallback((count) => {
    setInternAwaitingCount(Number(count) || 0)
    setInternLoaded(true)
  }, [])

  useEffect(() => {
    if (!updateNavBadge) return
    if (isLead) {
      if (!internLoaded) return
      updateNavBadge('/admin/approvals', internAwaitingCount)
    } else if (isSuperAdmin) {
      if (loading || !assetLoaded || !earlyLeaveLoaded || !resignationLoaded) return
      if (filters.company_id || filters.month) return
      const leaveCnt =
        meta?.gate?.leave ?? rows.filter((r) => r.type === 'leave' && r.is_open !== false).length
      const timeCnt =
        meta?.gate?.time_correction ??
        rows.filter((r) => r.type === 'time_correction' && r.is_open !== false).length
      updateNavBadge(
        '/admin/approvals',
        leaveCnt + timeCnt + earlyLeavePendingCount + assetPendingCount + resignationPendingCount,
      )
    } else if (isAssetApprover) {
      if (!assetLoaded || !earlyLeaveLoaded || !internLoaded) return
      updateNavBadge('/admin/approvals', earlyLeavePendingCount + assetPendingCount + internAwaitingCount)
    }
  }, [
    isLead,
    isSuperAdmin,
    isAssetApprover,
    internLoaded,
    internAwaitingCount,
    meta,
    rows,
    filters.company_id,
    filters.month,
    assetPendingCount,
    earlyLeavePendingCount,
    resignationPendingCount,
    resignationLoaded,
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
    const monthFilter = filters.month || ''

    const extraRows =
      activeTab === 'all'
        ? [...assetRows, ...earlyLeaveRows, ...resignationRows].filter((r) => {
            if (monthFilter) {
              const dateStr = r.work_date || r.submitted_at || ''
              if (!dateStr.startsWith(monthFilter)) return false
            }
            return true
          })
        : []

    return [...rows, ...extraRows].filter((r) => {
      if (activeTab === 'history' && r.is_open) return false
      if (activeTab !== 'history' && filters.status === 'all' && r.is_open === false) return false
      if (!q) return true
      // ชื่อทั้งไทยและอังกฤษ ชื่อเล่น รหัสพนักงาน และเลขคำขอ (test-plan NS2)
      return matchesEmployeeSearch(q, r.employee, [r.employee?.employee_code, r.detail?.request_code || r.id])
    })
  }, [rows, assetRows, earlyLeaveRows, resignationRows, searchQuery, activeTab, filters.status, filters.month])

  function closeDetailModal() {
    setSelected(null)
    setDetail(null)
    setDetailError(null)
  }

  function handleTabChange(nextTab) {
    setActiveTab(nextTab)
    closeDetailModal()
    if (nextTab === 'asset' || nextTab === 'early_leave' || nextTab === 'resignation') return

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

  if (isLead) {
    return (
      <div className="att-page">
        <div className="apr-scope-banner" role="status">
          <div>
            <strong>{t('approvals.intern.leadScopeTitle')}</strong>
          </div>
          <StatusBadge variant="info" label={t('approvals.intern.leadScopeBadge')} />
        </div>
        <InternLeaveApprovalsPanel onChanged={handleInternChanged} />
      </div>
    )
  }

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
        {/* HR และ Admin อนุมัติได้เฉพาะคำขอทรัพย์สิน (Feature 10) คำขอออกก่อนเวลา (16 ธ.ค. 2569) และใบลานักศึกษาฝึกงานขั้นที่ 2 (21 ธ.ค. 2569) */}
        <InternLeaveApprovalsPanel onChanged={handleInternChanged} />
        <EarlyLeaveApprovalsPanel onChanged={() => setRefreshKey((k) => k + 1)} />
        <AssetApprovalsPanel />
      </div>
    )
  }

  // ตัวเลขบน Tab อ่านจาก meta.gate เสมอ (นับรวมใบลา pending+need_reason + แก้เวลา + ออกก่อนเวลา + คำขออุปกรณ์)
  const tabLeaveCount = meta?.gate?.leave ?? rows.filter((r) => r.type === 'leave' && r.is_open !== false).length
  const tabTimeCount = meta?.gate?.time_correction ?? rows.filter((r) => r.type === 'time_correction' && r.is_open !== false).length
  const tabEarlyLeaveCount = earlyLeavePendingCount
  const tabAllCount = tabLeaveCount + tabTimeCount + tabEarlyLeaveCount + assetPendingCount + resignationPendingCount
  const isAllDataReady = !loading && assetLoaded && earlyLeaveLoaded && resignationLoaded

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
  const timePct = filterTotal > 0 ? Math.round((timeCount / filterTotal) * 100) : 0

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
        <div className="person-cell">
          <EmployeeAvatar code={r.employee.employee_code} name={r.employee.name} />
          <div className="att-cell">
            <span className="att-cell__main">
              {isNewRequest(r) && <span className="apr-new-badge">{t('approvals.newBadge')}</span>}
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
        </div>
      ),
    },
    {
      key: 'summary',
      label: t('approvals.colSummary'),
      render: (r) => {
        // ใบลา: ชื่อประเภทลาเป็นข้อมูลหลัก จึงแสดงตัวหนาบรรทัดแรก แล้วตามด้วยวันที่และจำนวนวันตัวเล็ก
        const d = r?.detail ?? r
        if (r?.type === 'leave' && d?.leave_type_name) {
          const range =
            d.start_date === d.end_date
              ? formatDate(d.start_date)
              : `${formatDate(d.start_date)} – ${formatDate(d.end_date)}`
          return (
            <div className="apr-summary">
              <span className="apr-summary__main">
                {getLeaveTypeDisplayName(
                  { name: d.leave_type_name, name_en: d.leave_type_name_en },
                  lang,
                  t,
                )}
              </span>
              <span className="att-note">
                {`${range} · ${leavePeriodLabel(d)} · ${leaveDaysLabel(d)}`}
              </span>
            </div>
          )
        }
        // คำขอแก้เวลา: วันที่ทำงานเป็นบรรทัดหลัก แล้วแยกเข้างาน / ออกงานคนละบรรทัด
        if (r?.type === 'time_correction' && d?.work_date) {
          return (
            <div className="apr-summary">
              <span className="apr-summary__main">{formatDate(d.work_date)}</span>
              {timeCorrectionParts(d).map((p) => (
                <span key={p.key} className="att-note">
                  {p.changed ? `${p.label} ${p.fromText} → ${p.toText}` : `${p.label} ${p.toText} (${p.fromText})`}
                </span>
              ))}
            </div>
          )
        }
        return <span className="att-note">{summaryOf(r)}</span>
      },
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
            if (r.type === 'asset') {
              handleTabChange('asset')
              return
            }
            if (r.type === 'early_leave') {
              handleTabChange('early_leave')
              return
            }
            if (r.type === 'resignation') {
              handleTabChange('resignation')
              return
            }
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
        // การ์ดสถานะออกรายงานแบบเดียวกับแจ้งเตือนหน้า Dashboard (หัวการ์ดมีไอคอน + รายการแยกประเภท)
        // แต่ใช้สีและกรอบของหน้าอนุมัติ: พื้นการ์ดปกติ กรอบเส้นบาง สีตามประเภทคำขอ
        <section
          className={`apr-gate apr-gate--${gatePassed ? 'ready' : gateOverdue > 0 ? 'overdue' : 'pending'}`}
          role="status"
          aria-label={gatePassed ? t('approvals.gateReadyTitle') : t('approvals.gatePendingTitle')}
        >
          <div className="apr-gate__head">
            <div className="apr-gate__head-left">
              <span className="apr-gate__icon" aria-hidden="true">
                {gatePassed ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                    <polyline points="22 4 12 14.01 9 11.01" />
                  </svg>
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                )}
              </span>
              <div className="apr-gate__text">
                <h2 className="apr-gate__title">
                  {gatePassed ? t('approvals.gateReadyTitle') : t('approvals.gatePendingTitle')}
                </h2>
                <p className="apr-gate__sub">
                  {gatePassed
                    ? t('approvals.gateReadySub')
                    : t('approvals.gatePendingSub', {
                        deadline: deadlineText,
                        overduePart:
                          gateOverdue > 0
                            ? t('approvals.gateOverduePart', { count: gateOverdue })
                            : '',
                      })}
                </p>
              </div>
            </div>
            <StatusBadge
              variant={gatePassed ? 'success' : gateOverdue > 0 ? 'danger' : 'neutral'}
              label={
                gatePassed
                  ? t('approvals.gateReadyBadge')
                  : gateOverdue > 0
                    ? t('approvals.gateOverdueBadge', { count: gateOverdue })
                    : t('approvals.gatePendingBadge', { count: gateTotal })
              }
            />
          </div>

          {/* แสดงเฉพาะรายการที่มีคำขอค้างจริง (ซ่อนรายการที่เป็น 0) */}
          {!gatePassed && (tabLeaveCount > 0 || tabTimeCount > 0 || gateOverdue > 0) && (
            <div className="apr-gate__grid">
              {tabLeaveCount > 0 && (
              <button
                type="button"
                className="apr-gate__item apr-gate__item--leave"
                onClick={() => handleTabChange('leave')}
              >
                <span className="apr-gate__item-label">
                  <span className="apr-dot apr-dot--leave" aria-hidden="true" />
                  {t('approvals.kpiLeave')}
                </span>
                <span className="apr-gate__item-count">
                  {t('approvals.gatePendingBadge', { count: tabLeaveCount })}
                </span>
              </button>
              )}
              {tabTimeCount > 0 && (
              <button
                type="button"
                className="apr-gate__item apr-gate__item--time"
                onClick={() => handleTabChange('time_correction')}
              >
                <span className="apr-gate__item-label">
                  <span className="apr-dot apr-dot--time" aria-hidden="true" />
                  {t('approvals.kpiTime')}
                </span>
                <span className="apr-gate__item-count">
                  {t('approvals.gatePendingBadge', { count: tabTimeCount })}
                </span>
              </button>
              )}
              {gateOverdue > 0 && (
                <div className="apr-gate__item apr-gate__item--overdue">
                  <span className="apr-gate__item-label">
                    <span className="apr-dot apr-dot--overdue" aria-hidden="true" />
                    {t('approvals.kpiOverdue')}
                  </span>
                  <span className="apr-gate__item-count">
                    {t('approvals.gateOverdueBadge', { count: gateOverdue })}
                  </span>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {meta && (
        <section className={`att-kpis apr-kpis${isSuperAdmin ? ' apr-kpis--six' : ''}`} aria-label={t('approvals.kpiAria')}>
          <Kpi label={t('approvals.kpiTotal')} value={filterTotal} tone="neutral" />
          <Kpi label={t('approvals.kpiLeave')} value={leaveCount} tone="warning" />
          <Kpi label={t('approvals.kpiTime')} value={timeCount} tone="info" />
          <Kpi label={t('approvals.tabEarlyLeave')} value={tabEarlyLeaveCount} tone="teal" />
          {isSuperAdmin && (
            <Kpi
              label={t('approvals.tabResignation')}
              value={resignationLoaded ? resignationPendingCount : '…'}
              tone="pink"
            />
          )}
          <Kpi
            label={t('approvals.kpiOverdue')}
            value={overdueCount}
            hint={t('approvals.kpiOverdueHint', { deadline: deadlineText })}
            tone="danger"
          />
        </section>
      )}

      {meta && activeTab !== 'history' && activeTab !== 'asset' && activeTab !== 'early_leave' && activeTab !== 'resignation' && (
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
          {meta && <span className="apr-tab__count">{isAllDataReady ? tabAllCount : '…'}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'leave'}
          className={`apr-tab ${activeTab === 'leave' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('leave')}
        >
          {t('approvals.tabLeave')}
          {meta && <span className="apr-tab__count">{isAllDataReady ? tabLeaveCount : '…'}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'time_correction'}
          className={`apr-tab ${activeTab === 'time_correction' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('time_correction')}
        >
          {t('approvals.tabTime')}
          {meta && <span className="apr-tab__count">{isAllDataReady ? tabTimeCount : '…'}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'asset'}
          className={`apr-tab ${activeTab === 'asset' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('asset')}
        >
          {t('approvals.tabAsset')}
          <span className="apr-tab__count">{assetLoaded ? assetPendingCount : '…'}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'early_leave'}
          className={`apr-tab ${activeTab === 'early_leave' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('early_leave')}
        >
          {t('approvals.tabEarlyLeave')}
          <span className="apr-tab__count">{earlyLeaveLoaded ? tabEarlyLeaveCount : '…'}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'resignation'}
          className={`apr-tab ${activeTab === 'resignation' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('resignation')}
        >
          {t('approvals.tabResignation')}
          <span className="apr-tab__count">{resignationLoaded ? resignationPendingCount : '…'}</span>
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
          <AssetApprovalsPanel onChanged={() => setRefreshKey((k) => k + 1)} />
        ) : activeTab === 'early_leave' ? (
          // คำขอออกก่อนเวลา (16 ธ.ค. 2569) · อนุมัติแล้วรีเฟรชตัวนับใน gate
          <EarlyLeaveApprovalsPanel onChanged={() => setRefreshKey((k) => k + 1)} />
        ) : activeTab === 'resignation' ? (
          // คำขอลาออก (18 ธ.ค. 2569) · อนุมัติแล้วรีเฟรชตัวนับบนแท็บและเมนู
          <ResignationApprovalsPanel onChanged={() => setRefreshKey((k) => k + 1)} />
        ) : (
          <DataTable
            columns={columns}
            rows={filteredRows}
            rowKey={(r) => `${r.type}-${r.id}`}
            loading={activeTab === 'all' ? !isAllDataReady : loading}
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

      {/* ใบลานักศึกษาฝึกงาน (Intern) กำกับไว้ด้านใต้ให้ Super admin ดูและอนุมัติได้เหมือนเดิม */}
      <InternLeaveApprovalsPanel onChanged={handleInternChanged} />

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
                  <p className="apr-person">
                    <span className="apr-person__name">
                      <EmployeeAvatar code={detail.employee.employee_code} name={detail.employee.name} size="sm" />
                      {detail.employee.name}
                    </span>
                    <span className="apr-person__code">{detail.employee.employee_code}</span>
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
                  <>
                    {/* ประเภทลาเป็นข้อมูลหลักที่ผู้อนุมัติต้องเห็นก่อน จึงแสดงเป็นแถบหัวตัวใหญ่ */}
                    <div className="apr-leave-hero apr-leave-hero--leave">
                      <span className="apr-leave-hero__label">{t('approvals.leaveTypeLabel')}</span>
                      <span className="apr-leave-hero__type">
                        {getLeaveTypeDisplayName(
                          { name: d.leave_type_name, name_en: d.leave_type_name_en },
                          lang,
                          t,
                        )}
                      </span>
                    </div>

                    <dl className="apr-leave-facts">
                      <div className="apr-leave-facts__row">
                        <dt>{t('approvals.leaveDatesLabel')}</dt>
                        <dd>
                          {d.start_date === d.end_date
                            ? formatDate(d.start_date)
                            : `${formatDate(d.start_date)} – ${formatDate(d.end_date)}`}
                        </dd>
                      </div>
                      <div className="apr-leave-facts__row">
                        <dt>{t('approvals.leavePeriodLabel')}</dt>
                        <dd>{leavePeriodLabel(d)}</dd>
                      </div>
                      <div className="apr-leave-facts__row">
                        <dt>{t('approvals.leaveDaysLabel')}</dt>
                        <dd>
                          <strong>{leaveDaysLabel(d)}</strong>
                        </dd>
                      </div>
                    </dl>

                    <section className="apr-leave-section">
                      <h3 className="apr-leave-section__title">{t('approvals.attachments')}</h3>
                      {d.attachments.length === 0 ? (
                        <span className="att-cell__sub">{t('approvals.noAttachments')}</span>
                      ) : (
                        <div className="apr-leave-section__files">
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
                      )}
                    </section>
                  </>
                ) : (
                  <>
                    {/* แสดงแบบเดียวกับใบลา: กล่องประเภทคำขอตัวใหญ่ แล้วตามด้วยตารางข้อมูล */}
                    <div className="apr-leave-hero apr-leave-hero--time">
                      <span className="apr-leave-hero__label">{t('approvals.requestTypeLabel')}</span>
                      <span className="apr-leave-hero__type">{typeLabel(detail.type)}</span>
                    </div>

                    <dl className="apr-leave-facts">
                      <div className="apr-leave-facts__row">
                        <dt>{t('approvals.workDateLabel')}</dt>
                        <dd>{formatDate(d.work_date)}</dd>
                      </div>
                      {/* แยกเข้างาน / ออกงาน: เวลาเดิม → ขอแก้เป็น (ไม่ขอแก้ช่องนั้น = คงเดิม) */}
                      {timeCorrectionParts(d).map((p) => (
                        <div key={p.key} className="apr-leave-facts__row">
                          <dt>{p.label}</dt>
                          <dd>
                            {p.changed ? (
                              <>
                                {t('approvals.timeFrom')} {p.fromText} → <strong>{p.toText}</strong>
                              </>
                            ) : (
                              <>
                                <strong>{p.toText}</strong> ({p.fromText})
                              </>
                            )}
                          </dd>
                        </div>
                      ))}
                      <div className="apr-leave-facts__row">
                        <dt>{t('approvals.origStatusLabel')}</dt>
                        <dd>
                          {d.current_status ? t(`attendance.status.${d.current_status}`) : t('approvals.noCheckIn')}
                          <span className="att-cell__sub apr-leave-facts__note">{t('approvals.recalcNote')}</span>
                        </dd>
                      </div>
                    </dl>

                    <section className="apr-leave-section">
                      <h3 className="apr-leave-section__title">{t('approvals.attachments')}</h3>
                      {d.attachment_url ? (
                        <a href={d.attachment_url} target="_blank" rel="noopener noreferrer">
                          <img
                            src={d.attachment_url}
                            alt={t('timeCorrection.attachmentPreviewAlt')}
                            className="att-attach-preview__img"
                          />
                        </a>
                      ) : Array.isArray(d.attachments) && d.attachments.length > 0 ? (
                        <div className="apr-leave-section__files">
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
                      ) : (
                        <span className="att-cell__sub">{t('approvals.noAttachments')}</span>
                      )}
                    </section>
                  </>
                )}

                <section className="apr-leave-section">
                  <h3 className="apr-leave-section__title">{t('approvals.empReason')}</h3>
                  <p className="apr-leave-section__text">{d?.reason || '-'}</p>
                </section>

                <section className="apr-leave-section">
                  <h3 className="apr-leave-section__title">{t('approvals.historyTitle')}</h3>
                  {(!detail.history || detail.history.length === 0) && (
                    <span className="att-cell__sub">{t('approvals.noHistory')}</span>
                  )}
                  {detail.history?.length > 0 && (
                    <div className="apr-timeline">
                      {detail.history.map((h) => {
                        const hKey = `approvals.historyAction.${h.action}`
                        const hLabel = t(hKey)
                        return (
                          <div key={h.id} className="apr-timeline__item">
                            <div className="apr-timeline__head">
                              <EmployeeAvatar employeeId={h.actor_employee_id} name={h.actor} size="sm" />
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
                </section>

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
