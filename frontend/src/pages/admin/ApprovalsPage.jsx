import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { useLocation, useOutletContext } from 'react-router-dom'
import {
  approvalBoxOf,
  approvalsApi,
  getMyApprovalFlows,
  internLeavesApi,
  listMyApprovalBoxes,
  sumAwaiting,
} from '../../api/approvals.js'
import { listAllAssetRequests } from '../../api/assets.js'
import { listEarlyLeaveApprovals } from '../../api/earlyLeave.js'
import { listResignationApprovals } from '../../api/resignations.js'
import ResignationApprovalsPanel from './ResignationApprovalsPanel.jsx'
import { ConfirmDialog,
  DataTable,
  EmployeeAvatar,
  InternTag,
  ErrorMessage,
  LoadingState,
  StatusBadge, SelectDropdown } from '../../components/common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useAutoRefresh from '../../hooks/useAutoRefresh.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { getLeavePeriodLabel, getLeaveTypeDisplayName } from '../../utils/leaveTypeDisplay.js'
import { showsApprovalStep } from '../../utils/approvalStep.js'
import { matchesEmployeeSearch } from '../../utils/employeeName.js'
import { displayTime, timeCorrectionParts } from '../../utils/timeCorrectionDisplay.js'
import { formatDate, formatDateTime } from '../attendanceFormat.js'
import { Kpi, Toast } from '../attendanceShared.jsx'
import AssetApprovalsPanel from '../../components/assets/AssetApprovalsPanel.jsx'
import EarlyLeaveApprovalsPanel from '../../components/attendance/EarlyLeaveApprovalsPanel.jsx'
import TimeCorrectionApprovalsPanel from '../../components/attendance/TimeCorrectionApprovalsPanel.jsx'
import LeaveApprovalsPanel from '../../components/leave/LeaveApprovalsPanel.jsx'
import ApprovalStep from '../../components/approvals/ApprovalStep.jsx'
import AttachmentThumb from '../../components/approvals/AttachmentThumb.jsx'
import RequestSummary from '../../components/approvals/RequestSummary.jsx'
import { CorrectionTimeLines, EarlyLeaveTimeLines } from '../../components/approvals/RequestTimes.jsx'
import './approvals.css'

// สีสถานะแยกจากสีประเภทคำขอ (ใบลา ส้ม · แก้เวลา น้ำเงิน · ออกก่อนเวลา เขียวอมฟ้า · ทรัพย์สิน น้ำตาล · ลาออก ชมพู)
const DETAIL_PANELS = {
  asset: AssetApprovalsPanel,
  early_leave: EarlyLeaveApprovalsPanel,
  resignation: ResignationApprovalsPanel,
}
const TYPE_TONES = {
  leave: 'leave',
  time_correction: 'time',
  early_leave: 'early',
  asset: 'asset',
  resignation: 'resign',
}
const STATUS_VARIANTS = {
  pending: 'neutral',
  need_reason: 'purple',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
}

function normalizeAssetRow(r) {
  return {
    id: r.id,
    type: 'asset',
    raw: r,
    status: r.status,
    is_open: r.status === 'pending',
    approval: r.approval,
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
      asset_condition: r.asset_condition,
      reason: r.reason,
    },
  }
}

function normalizeEarlyLeaveRow(r) {
  return {
    id: r.id,
    type: 'early_leave',
    raw: r,
    status: r.status,
    is_open: r.status === 'pending',
    approval: r.approval,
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
      actual_check_out: r.actual_check_out,
      reason: r.reason,
    },
  }
}

// คำขอลาออก (Feature 3 · 18 ธ.ค. 2569) ในแท็บ "คำขอลาออก"
function normalizeResignationRow(r) {
  return {
    id: r.id,
    type: 'resignation',
    raw: r,
    status: r.status,
    is_open: r.status === 'pending',
    approval: r.approval,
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
  // Lead เห็นเฉพาะคำขอของทีมที่ตนเป็นหัวหน้า
  const isLead = role === 'LEAD'

  const searchInputId = useId()
  const statusSelectId = useId()
  const monthInputId = useId()
  const detailModalTitleId = useId()

  // หน้าแรกส่วนตัวส่ง state.tab มาเพื่อเปิดแท็บของประเภทที่กด (23 ธ.ค. 2569)
  const requestedTab = useLocation().state?.tab
  const [selectedTab, setActiveTab] = useState(
    TYPE_TONES[requestedTab] || requestedTab === 'intern_leave' ? requestedTab : 'all',
  )
  const [filters, setFilters] = useState({
    type: requestedTab === 'leave' || requestedTab === 'time_correction' ? requestedTab : '',
    status: 'all',
    month: '',
  })
  const [searchQuery, setSearchQuery] = useState('')
  const [rows, setRows] = useState([])
  const [meta, setMeta] = useState(null)
  const [assetPendingCount, setAssetPendingCount] = useState(0)
  const [earlyLeavePendingCount, setEarlyLeavePendingCount] = useState(0)
  const [earlyLeaveOverdueCount, setEarlyLeaveOverdueCount] = useState(0)
  const [assetRows, setAssetRows] = useState([])
  const [earlyLeaveRows, setEarlyLeaveRows] = useState([])
  const [assetLoaded, setAssetLoaded] = useState(false)
  const [earlyLeaveLoaded, setEarlyLeaveLoaded] = useState(false)
  const [resignationRows, setResignationRows] = useState([])
  const [resignationPendingCount, setResignationPendingCount] = useState(0)
  const [resignationLoaded, setResignationLoaded] = useState(false)
  const [internAwaitingCount, setInternAwaitingCount] = useState(0)
  const [internLoaded, setInternLoaded] = useState(false)
  // ประเภทที่ผู้ใช้เป็นผู้อนุมัติ ลำดับขั้น และจำนวนที่รอตนตัดสิน ตามหน้าตั้งค่าระบบ (null = ยังโหลดไม่เสร็จ)
  const [myFlows, setMyFlows] = useState(null)
  const [myFlowsError, setMyFlowsError] = useState(null)
  // HR และ Admin ใช้หน้ารูปแบบเดียวกับ Super admin แต่เห็นเฉพาะประเภทที่ตนเป็นผู้อนุมัติ (ผู้ใช้สั่ง 25 ธ.ค. 2569)
  // myTypesKey เป็นข้อความ เพื่อให้โหลดรายการใหม่เฉพาะเมื่อสิทธิ์เปลี่ยนจริง ไม่ใช่ทุกครั้งที่ดึงสิทธิ์ซ้ำ
  const myTypesKey = myFlows?.types?.join(',') ?? null
  const handles = (type) => isSuperAdmin || (myTypesKey ?? '').split(',').includes(type)
  const handlesAsset = handles('asset')
  const handlesEarlyLeave = handles('early_leave')
  const handlesResignation = handles('resignation')
  const handlesInternLeave = handles('intern_leave')
  // แท็บที่เปิดอยู่ถูกถอนสิทธิ์ระหว่างใช้งาน ให้กลับไปแท็บ "ทั้งหมด"
  const activeTab =
    myTypesKey === null || ['all', 'history'].includes(selectedTab) || handles(selectedTab) ? selectedTab : 'all'
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [sortBy, setSortBy] = useState('submitted_desc')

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
  const isNewRequest = useCallback(
    (r) => {
      if (previousSeenAt === null || !r?.submitted_at) return false
      const submitted = Date.parse(String(r.submitted_at).replace(' ', 'T'))
      return !Number.isNaN(submitted) && submitted > previousSeenAt
    },
    [previousSeenAt],
  )

  function timeCorrectionSummary(d) {
    return timeCorrectionParts(d, t)
      .map((p) => p.text)
      .join(' · ')
  }
  const [toast, setToast] = useState(null)

  const [panelRequest, setPanelRequest] = useState(null) // คำขอที่เปิดด้วยหน้าต่างของแผง (DETAIL_PANELS)
  const closePanelRequest = useCallback(() => setPanelRequest(null), [])
  const [selected, setSelected] = useState(null)
  const [detail, setDetail] = useState(null)

  useBodyScrollLock(Boolean(selected))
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

  const leavePeriodLabel = (d) => getLeavePeriodLabel(d, t)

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
    if (activeTab === 'asset' || activeTab === 'early_leave' || activeTab === 'resignation') return undefined
    if (!isSuperAdmin && (!isAssetApprover || !myTypesKey)) return undefined
    let cancelled = false
    async function fetchRows() {
      setLoading(true)
      setError(null)
      try {
        const res = isSuperAdmin
          ? await approvalsApi.list(filters)
          : await listMyApprovalBoxes(myTypesKey.split(','), {
              ...filters,
              type: activeTab === 'leave' || activeTab === 'time_correction' ? activeTab : '',
            })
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
  }, [filters, refreshKey, isSuperAdmin, isAssetApprover, myTypesKey, activeTab, updateNavBadge])

  // Super admin แก้ลำดับขั้นระหว่างที่หน้านี้เปิดอยู่: ดึงสิทธิ์ใหม่เมื่อกลับมาที่หน้าและทุก 1 นาที แท็บจึงเพิ่มหรือหายเอง
  useAutoRefresh(() => {
    if (!isAssetApprover && !isLead) return
    getMyApprovalFlows()
      .then((res) => setMyFlows({ ...res.data, deadlineDays: res.meta?.approval_deadline_days }))
      .catch(() => {})
  })

  useEffect(() => {
    if (!isSuperAdmin && !isAssetApprover && !isLead) return undefined
    let cancelled = false
    getMyApprovalFlows()
      .then((res) => {
        if (cancelled) return
        setMyFlows({ ...res.data, deadlineDays: res.meta?.approval_deadline_days })
        setMyFlowsError(null)
      })
      .catch((e) => {
        if (!cancelled) setMyFlowsError(e)
      })
    return () => {
      cancelled = true
    }
  }, [refreshKey, isSuperAdmin, isAssetApprover, isLead])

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

  // โหลดรายการและจำนวนคำขอออกก่อนเวลา (ผู้อนุมัติของประเภทนี้ ยกเว้น Lead · รวมในแท็บ "ทั้งหมด")
  useEffect(() => {
    if (isLead || !handlesEarlyLeave) return undefined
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
        setEarlyLeaveOverdueCount(res?.meta?.overdue_count ?? 0)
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
  }, [refreshKey, isLead, handlesEarlyLeave, activeTab, filters.status, filters.month])

  // โหลดรายการและจำนวนคำขอลาออก (ผู้อนุมัติของประเภทนี้ ยกเว้น Lead · รวมในแท็บ "ทั้งหมด" และตัวเลขบนเมนู)
  useEffect(() => {
    if (isLead || !handlesResignation) return undefined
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
  }, [refreshKey, isLead, handlesResignation, activeTab, filters.status])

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

  const handleInternChanged = useCallback((count) => {
    setInternAwaitingCount(Number(count) || 0)
    setInternLoaded(true)
  }, [])

  // แผงอยู่ในแท็บจึงยังไม่โหลดจนกว่าจะเปิด ต้องโหลดตัวเลขบนแท็บแยก
  // ตัวเลขนี้แสดงบนแท็บเท่านั้น ห้ามบวกในยอดรวม เพราะ meta.gate.leave นับใบลา Intern อยู่แล้ว
  useEffect(() => {
    if (isLead || !handlesInternLeave) return undefined
    let cancelled = false
    internLeavesApi
      .listOpen()
      .then((res) => {
        if (!cancelled) handleInternChanged(res.data.length)
      })
      .catch(() => {
        if (!cancelled) handleInternChanged(0)
      })
    return () => {
      cancelled = true
    }
  }, [refreshKey, isLead, handlesInternLeave, handleInternChanged])

  useEffect(() => {
    if (!updateNavBadge) return
    if (isSuperAdmin) {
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
    } else if (myFlows) {
      updateNavBadge('/admin/approvals', sumAwaiting(myFlows))
    }
  }, [
    isSuperAdmin,
    myFlows,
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
    approvalBoxOf(selected, isSuperAdmin)
      .show(selected.id)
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
  }, [selected, refreshKey, isSuperAdmin])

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
        ? [
            ...(handlesAsset ? assetRows : []),
            ...(handlesEarlyLeave ? earlyLeaveRows : []),
            ...(handlesResignation ? resignationRows : []),
          ].filter((r) => {
            if (monthFilter) {
              const dateStr = r.work_date || r.submitted_at || ''
              if (!dateStr.startsWith(monthFilter)) return false
            }
            return true
          })
        : []

    const parseTs = (val) => {
      if (!val) return null
      const ms = Date.parse(String(val).replace(' ', 'T'))
      return Number.isNaN(ms) ? null : ms
    }
    const detailDateTs = (r) =>
      parseTs(r.work_date || r.detail?.start_date || r.detail?.work_date || r.submitted_at)

    const result = [...rows, ...extraRows].filter((r) => {
      if (activeTab === 'history' && r.is_open) return false
      if (activeTab !== 'history' && filters.status === 'all' && r.is_open === false) return false
      if (!q) return true
      // ชื่อทั้งไทยและอังกฤษ ชื่อเล่น รหัสพนักงาน และเลขคำขอ (test-plan NS2)
      return matchesEmployeeSearch(q, r.employee, [r.employee?.employee_code, r.detail?.request_code || r.id])
    })

    result.sort((a, b) => {
      // รายการใหม่ (isNewRequest) ขึ้นอันดับแรกเสมอ
      const aNew = isNewRequest(a) ? 1 : 0
      const bNew = isNewRequest(b) ? 1 : 0
      if (aNew !== bNew) return bNew - aNew

      if (sortBy === 'submitted_asc') {
        return (parseTs(a.submitted_at) ?? Infinity) - (parseTs(b.submitted_at) ?? Infinity)
      }
      if (sortBy === 'detail_date_desc') {
        return (detailDateTs(b) ?? 0) - (detailDateTs(a) ?? 0)
      }
      if (sortBy === 'detail_date_asc') {
        return (detailDateTs(a) ?? Infinity) - (detailDateTs(b) ?? Infinity)
      }
      if (sortBy === 'deadline_asc') {
        return (parseTs(a.deadline) ?? Infinity) - (parseTs(b.deadline) ?? Infinity)
      }
      // default: submitted_desc (ล่าสุดไปเก่าสุด)
      return (parseTs(b.submitted_at) ?? 0) - (parseTs(a.submitted_at) ?? 0)
    })

    return result
  }, [rows, assetRows, earlyLeaveRows, resignationRows, handlesAsset, handlesEarlyLeave, handlesResignation, searchQuery, activeTab, filters.status, filters.month, sortBy, isNewRequest])

  function closeDetailModal() {
    setSelected(null)
    setDetail(null)
    setDetailError(null)
  }

  function handleTabChange(nextTab) {
    setActiveTab(nextTab)
    closeDetailModal()
    if (nextTab === 'asset' || nextTab === 'early_leave' || nextTab === 'resignation' || nextTab === 'intern_leave') return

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

  // การอนุมัติหรือเปิดไฟล์ไม่สำเร็จแจ้งด้วย pop up · detailError เหลือเฉพาะการโหลดรายละเอียด (25 ธ.ค. 2569)
  const notifyError = (e) => setToast({ type: 'error', message: e?.message || t('common.unexpectedError') })

  async function confirmAction(comment) {
    setSaving(true)
    try {
      const res = await approvalBoxOf(detail, isSuperAdmin)[action](detail.id, comment)
      setToast({
        type: 'success',
        message: `${res.message} · ${detail.employee.name}`,
      })
      setDetail(res.data)
      setRefreshKey((k) => k + 1)
    } catch (e) {
      notifyError(e)
    } finally {
      setSaving(false)
      setAction(null)
    }
  }

  const setFilter = (key) => (e) => setFilters((prev) => ({ ...prev, [key]: e.target.value }))

  const canApprove = isSuperAdmin || isAssetApprover || isLead
  if (!isSuperAdmin && canApprove && !myFlows) {
    return (
      <div className="att-page">
        {myFlowsError ? (
          <ErrorMessage error={myFlowsError} showCode onRetry={() => setRefreshKey((k) => k + 1)} />
        ) : (
          <LoadingState />
        )}
      </div>
    )
  }

  if (!canApprove || (!isSuperAdmin && myFlows.types.length === 0)) {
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

  if (isLead) {
    // แสดงเฉพาะแผงของประเภทที่ผู้ใช้อยู่ในลำดับขั้นอนุมัติ (หน้าตั้งค่าระบบ · ADR-0009)
    const { types, steps = {} } = myFlows
    const reloadCounts = () => setRefreshKey((k) => k + 1)
    return (
      <div className="att-page">
        <div className="apr-scope-banner" role="status">
          <div className="apr-scope-banner__main">
            <span className="apr-scope-banner__icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <polyline points="16 11 18 13 22 9" />
              </svg>
            </span>
            <h2 className="apr-scope-banner__title">{t('approvals.intern.leadScopeTitle')}</h2>
          </div>
          <StatusBadge variant="neutral" label={t('approvals.intern.leadScopeBadge')} />
        </div>
        {types.includes('leave') && <LeaveApprovalsPanel steps={steps.leave} onDecided={reloadCounts} />}
        {types.includes('time_correction') && <TimeCorrectionApprovalsPanel steps={steps.time_correction} onDecided={reloadCounts} />}
        {types.includes('intern_leave') && <LeaveApprovalsPanel intern steps={steps.intern_leave} onDecided={reloadCounts} />}
        {types.includes('early_leave') && <EarlyLeaveApprovalsPanel onChanged={reloadCounts} />}
        {types.includes('asset') && <AssetApprovalsPanel onChanged={reloadCounts} />}
        {types.includes('resignation') && <ResignationApprovalsPanel onChanged={reloadCounts} />}
      </div>
    )
  }

  // ตัวเลขบน Tab อ่านจาก meta.gate เสมอ (นับรวมใบลา pending+need_reason + แก้เวลา + ออกก่อนเวลา + คำขออุปกรณ์)
  const tabLeaveCount = meta?.gate?.leave ?? rows.filter((r) => r.type === 'leave' && r.is_open !== false).length
  const tabTimeCount = meta?.gate?.time_correction ?? rows.filter((r) => r.type === 'time_correction' && r.is_open !== false).length
  const tabEarlyLeaveCount = handlesEarlyLeave ? earlyLeavePendingCount : 0
  const tabAssetCount = handlesAsset ? assetPendingCount : 0
  const tabResignationCount = handlesResignation ? resignationPendingCount : 0
  const tabAllCount = tabLeaveCount + tabTimeCount + tabEarlyLeaveCount + tabAssetCount + tabResignationCount
  const isAllDataReady =
    !loading &&
    (!handlesAsset || assetLoaded) &&
    (!handlesEarlyLeave || earlyLeaveLoaded) &&
    (!handlesResignation || resignationLoaded)

  // ตัวเลขบน KPI และแถบสัดส่วนคำนวณจากรายการที่แสดงจริง (ไม่นับรวมรายการที่ปิดไปแล้ว)
  const leaveCount = filteredRows.filter((r) => r.type === 'leave').length
  const timeCount = filteredRows.filter((r) => r.type === 'time_correction').length
  const filterTotal = filteredRows.length
  // กล่องรวมของ Super admin นับคำขอออกก่อนเวลาที่เลยกำหนดใน gate แล้ว · HR และ Admin บวกจากกล่องออกก่อนเวลา
  const overdueCount =
    (meta?.gate?.overdue ?? meta?.overdue ?? 0) + (!isSuperAdmin && handlesEarlyLeave ? earlyLeaveOverdueCount : 0)
  const gateOverdue = overdueCount
  const gatePassed = meta?.gate
    ? meta.gate.passed
    : filters.status === 'pending' && filterTotal === 0
  const deadlineDays = isSuperAdmin ? meta?.approval_deadline_days : myFlows.deadlineDays
  const deadlineText =
    deadlineDays === null || deadlineDays === undefined
      ? t('approvals.deadlineDefault')
      : deadlineDays === 0
        ? t('approvals.deadlineEndOfMonth')
        : t('approvals.deadlineDaysBefore', { days: deadlineDays })
  // คำขอทุกประเภทในหน้านี้ ใช้ร่วมกันทั้งการ์ดแจ้งเตือน (pending = คำขอค้าง ตรงกับตัวเลขบนแท็บ)
  // และแถบสัดส่วน (count = ตามตัวกรอง) ให้ยอดรวมตรงกับแท็บ "ทั้งหมด" (ผู้ใช้สั่ง 23 ธ.ค. 2569)
  const requestTypes = [
    // tab: ผู้ที่อนุมัติเฉพาะใบลา Intern ไม่มีแท็บใบลาทั่วไป
    { type: 'leave', tab: handles('leave') ? 'leave' : 'intern_leave', tone: 'leave', pending: tabLeaveCount },
    { type: 'time_correction', tab: 'time_correction', tone: 'time', pending: tabTimeCount },
    { type: 'early_leave', tab: 'early_leave', tone: 'early', pending: tabEarlyLeaveCount },
    { type: 'asset', tab: 'asset', tone: 'asset', pending: tabAssetCount },
    { type: 'resignation', tab: 'resignation', tone: 'resign', pending: tabResignationCount },
  ].filter((item) => handles(item.tab)).map((item) => {
    const count = filteredRows.filter((r) => r.type === item.type).length
    const share = filterTotal > 0 ? (count / filterTotal) * 100 : 0
    return { ...item, label: typeLabel(item.type), count, share, pct: Math.round(share) }
  })

  const columns = [
    {
      key: 'type',
      label: t('approvals.colType'),
      render: (r) => (
        <span className={`status-badge apr-type apr-type--${TYPE_TONES[r.type] || 'other'}`}>{typeLabel(r.type)}</span>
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
            <InternTag code={r.employee.employee_code} />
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
            <RequestSummary
              title={getLeaveTypeDisplayName({ name: d.leave_type_name, name_en: d.leave_type_name_en }, lang, t)}
              highlight={range}
              parts={[leavePeriodLabel(d), leaveDaysLabel(d)]}
            />
          )
        }
        // คำขอแก้เวลา: แยกเข้างาน / ออกงานคนละบรรทัด
        if (r?.type === 'time_correction' && d?.work_date) {
          return (
            <RequestSummary
              title={typeLabel(r.type)}
              highlight={formatDate(d.work_date)}
            >
              <CorrectionTimeLines detail={d} />
            </RequestSummary>
          )
        }
        // ออกก่อนเวลา ลาออก ทรัพย์สิน: เนื้อหาเดียวกับแท็บของประเภทนั้น
        if (r?.type === 'early_leave') {
          return (
            <RequestSummary
              title={typeLabel(r.type)}
              highlight={formatDate(d.work_date)}
              lines={[d.reason]}
            >
              <EarlyLeaveTimeLines leaveTime={displayTime(d.leave_time)} actualCheckOut={d.actual_check_out} />
            </RequestSummary>
          )
        }
        if (r?.type === 'resignation') {
          return (
            <RequestSummary
              title={d.end_reason_label}
              prefix={t('resignationApprovals.colEndDate')}
              highlight={formatDate(d.end_date)}
              lines={[d.note]}
            />
          )
        }
        if (r?.type === 'asset') {
          return (
            <RequestSummary
              title={t(`assets.requestTypes.${d.request_type}`)}
              highlight={d.asset_code}
              parts={[d.asset_name, d.asset_condition, d.request_code]}
              lines={[d.reason]}
            />
          )
        }
        return <span className="att-note">{summaryOf(r)}</span>
      },
    },
    {
      key: 'submitted_at',
      label: t('approvals.colSubmittedAt'),
      render: (r) => {
        const overdue =
          r.is_open && r.deadline && meta?.server_date && r.deadline < meta.server_date
        return (
          <div className="att-cell-stack">
            <span>{r.submitted_at ? formatDateTime(r.submitted_at) : '-'}</span>
            {overdue && (
              <StatusBadge
                variant="danger"
                showDot
                label={`${t('approvals.colDeadline')} ${formatDate(r.deadline)}${t('approvals.overdueTag')}`}
              />
            )}
          </div>
        )
      },
    },
    {
      key: 'status',
      label: t('approvals.colStatus'),
      className: 'apr-col-status',
      // แสดงขั้นที่รออยู่ใต้สถานะ เพราะ Super admin ตัดสินได้เฉพาะขั้นที่ตนเป็นผู้อนุมัติ
      render: (r) =>
        r.is_open && showsApprovalStep(r.approval, r.employee.is_own) ? (
          <div className="att-cell">
            <span>{renderStatusBadge(r.status)}</span>
            <ApprovalStep approval={r.approval} isOwn={r.employee.is_own} />
          </div>
        ) : (
          renderStatusBadge(r.status)
        ),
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
            // ทรัพย์สิน ออกก่อนเวลา ลาออก: เปิดหน้าต่างรายละเอียดของแผงนั้นทันที ไม่สลับแท็บ (ผู้ใช้สั่ง 23 ธ.ค. 2569)
            if (DETAIL_PANELS[r.type]) {
              setPanelRequest({ type: r.type, raw: r.raw })
              return
            }
            setDetail(null)
            setDetailError(null)
            setSelected({ type: r.type, id: r.id, is_intern_flow: r.is_intern_flow })
          }}
        >
          {t('approvals.viewDetails')}
        </button>
      ),
    },
  ]

  const showsLeaveKpi = handles('leave') || handlesInternLeave
  const kpiCount = 2 + [showsLeaveKpi, handles('time_correction'), handlesEarlyLeave, handlesResignation].filter(Boolean).length

  const DetailPanel = panelRequest ? DETAIL_PANELS[panelRequest.type] : null
  const d = detail?.detail
  const isOwn = Boolean(detail?.employee?.is_own)
  // คำขอที่ยังรอผู้อนุมัติขั้นอื่น: Backend ส่ง can_decide = false จึงไม่แสดงปุ่มตัดสิน
  const isOtherStep = !isOwn && Boolean(detail?.is_open) && detail?.can_decide === false
  const canDecide = !isOwn && !isOtherStep && detail?.status === 'pending'
  const canReject =
    !isOwn && !isOtherStep && Boolean(detail) && ['pending', 'need_reason'].includes(detail.status)

  return (
    <div className="att-page">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {error && (
        <ErrorMessage error={error} showCode onRetry={() => setRefreshKey((k) => k + 1)} />
      )}

      {meta && (isSuperAdmin || tabAllCount > 0) && (
        // HR และ Admin เห็นการ์ดนี้เฉพาะเมื่อมีคำขอค้าง เพราะเห็นไม่ครบทุกประเภทจึงบอกว่าพร้อมออกรายงานไม่ได้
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
                    : t('approvals.gatePendingBadge', { count: isAllDataReady ? tabAllCount : '…' })
              }
            />
          </div>

          {/* แสดงเฉพาะรายการที่มีคำขอค้างจริง (ซ่อนรายการที่เป็น 0) */}
          {!gatePassed && (requestTypes.some((item) => item.pending > 0) || gateOverdue > 0) && (
            <div className="apr-gate__grid">
              {requestTypes
                .filter((item) => item.pending > 0)
                .map((item) => (
                  <button
                    key={item.type}
                    type="button"
                    className={`apr-gate__item apr-gate__item--${item.tone}`}
                    onClick={() => handleTabChange(item.tab)}
                  >
                    <span className="apr-gate__item-label">
                      <span className={`apr-dot apr-dot--${item.tone}`} aria-hidden="true" />
                      {item.label}
                    </span>
                    <span className="apr-gate__item-count">
                      {t('approvals.gatePendingBadge', { count: item.pending })}
                    </span>
                  </button>
                ))}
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
        <section className="att-kpis apr-kpis" style={{ '--apr-kpi-count': kpiCount }} aria-label={t('approvals.kpiAria')}>
          <Kpi label={t('approvals.kpiTotal')} value={filterTotal} tone="neutral" />
          {showsLeaveKpi && <Kpi label={t('approvals.kpiLeave')} value={leaveCount} tone="warning" />}
          {handles('time_correction') && <Kpi label={t('approvals.kpiTime')} value={timeCount} tone="info" />}
          {handlesEarlyLeave && <Kpi label={t('approvals.tabEarlyLeave')} value={tabEarlyLeaveCount} tone="teal" />}
          {handlesResignation && (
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

      {meta && activeTab !== 'history' && activeTab !== 'asset' && activeTab !== 'early_leave' && activeTab !== 'resignation' && activeTab !== 'intern_leave' && (
        <section className="apr-prop-card" aria-label={t('approvals.propAria')}>
          <div className="apr-prop-head">
            <strong>{t('approvals.propTitle', { total: filterTotal })}</strong>
            <div className="apr-prop-legend">
              {requestTypes.map((item) => (
                <button
                  key={item.type}
                  type="button"
                  className="apr-prop-btn"
                  onClick={() => handleTabChange(item.tab)}
                >
                  <span className={`apr-dot apr-dot--${item.tone}`} />
                  {item.label} <strong>{item.count}</strong> ({item.pct}%)
                </button>
              ))}
            </div>
          </div>
          <div className="apr-bar">
            {filterTotal > 0 ? (
              requestTypes
                .filter((item) => item.count > 0)
                .map((item) => (
                  <button
                    key={item.type}
                    type="button"
                    className={`apr-seg apr-seg--${item.tone}`}
                    style={{ width: `${item.share}%` }}
                    title={`${item.label}: ${item.count} (${item.pct}%)`}
                    onClick={() => handleTabChange(item.tab)}
                  />
                ))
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
          <span className="apr-tab__label">{t('approvals.tabAll')}</span>
          {meta && <span className="apr-tab__count">{isAllDataReady ? tabAllCount : '…'}</span>}
        </button>
        {handles('leave') && (
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'leave'}
          className={`apr-tab ${activeTab === 'leave' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('leave')}
        >
          <span className="apr-tab__label">{t('approvals.tabLeave')}</span>
          {meta && <span className="apr-tab__count">{isAllDataReady ? tabLeaveCount : '…'}</span>}
        </button>
        )}
        {handlesInternLeave && (
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'intern_leave'}
          className={`apr-tab ${activeTab === 'intern_leave' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('intern_leave')}
        >
          <span className="apr-tab__label">{t('approvals.intern.title')}</span>
          <span className="apr-tab__count">{internLoaded ? internAwaitingCount : '…'}</span>
        </button>
        )}
        {handles('time_correction') && (
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'time_correction'}
          className={`apr-tab ${activeTab === 'time_correction' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('time_correction')}
        >
          <span className="apr-tab__label">{t('approvals.tabTime')}</span>
          {meta && <span className="apr-tab__count">{isAllDataReady ? tabTimeCount : '…'}</span>}
        </button>
        )}
        {handlesAsset && (
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'asset'}
          className={`apr-tab ${activeTab === 'asset' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('asset')}
        >
          <span className="apr-tab__label">{t('approvals.tabAsset')}</span>
          <span className="apr-tab__count">{assetLoaded ? assetPendingCount : '…'}</span>
        </button>
        )}
        {handlesEarlyLeave && (
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'early_leave'}
          className={`apr-tab ${activeTab === 'early_leave' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('early_leave')}
        >
          <span className="apr-tab__label">{t('approvals.tabEarlyLeave')}</span>
          <span className="apr-tab__count">{earlyLeaveLoaded ? tabEarlyLeaveCount : '…'}</span>
        </button>
        )}
        {handlesResignation && (
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'resignation'}
          className={`apr-tab ${activeTab === 'resignation' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('resignation')}
        >
          <span className="apr-tab__label">{t('approvals.tabResignation')}</span>
          <span className="apr-tab__count">{resignationLoaded ? resignationPendingCount : '…'}</span>
        </button>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'history'}
          className={`apr-tab ${activeTab === 'history' ? 'apr-tab--active' : ''}`}
          onClick={() => handleTabChange('history')}
        >
          <span className="apr-tab__label">{t('approvals.tabHistory')}</span>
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
        ) : activeTab === 'intern_leave' ? (
          // ใบลานักศึกษาฝึกงาน (23 ธ.ค. 2569 ย้ายจากใต้ตารางมาเป็นแท็บ) · ตัดสินแล้วรีเฟรชตัวนับบนแท็บและเมนู
          <LeaveApprovalsPanel intern steps={myFlows?.steps?.intern_leave} onDecided={() => setRefreshKey((k) => k + 1)} />
        ) : (
          <DataTable
            columns={columns}
            rows={filteredRows}
            rowKey={(r) => `${r.type}-${r.id}`}
            loading={activeTab === 'all' ? !isAllDataReady : loading}
            emptyMessage={t('approvals.emptyList')}
            mobileStack
            tabletStack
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
                <SelectDropdown
                  className="input-control apr-touch-input"
                  aria-label={t('approvals.sortLabel')}
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                >
                  <option value="submitted_desc">{t('approvals.sort.submittedDesc')}</option>
                  <option value="submitted_asc">{t('approvals.sort.submittedAsc')}</option>
                  <option value="detail_date_desc">{t('approvals.sort.detailDateDesc')}</option>
                  <option value="detail_date_asc">{t('approvals.sort.detailDateAsc')}</option>
                  <option value="deadline_asc">{t('approvals.sort.deadlineAsc')}</option>
                </SelectDropdown>
              </div>
            }
          />
        )}
      </section>

      {DetailPanel && (
        <DetailPanel
          key={`${panelRequest.type}-${panelRequest.raw.id}`}
          request={panelRequest.raw}
          onClose={closePanelRequest}
          onChanged={(message) => {
            setToast({ type: 'success', message })
            setRefreshKey((k) => k + 1)
          }}
        />
      )}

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
                {detail && <InternTag code={detail.employee.employee_code} />}
              </div>
              <button
                type="button"
                className="dialog-panel__close"
                onClick={closeDetailModal}
                aria-label={t('common.close')}
                title={t('common.close')}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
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
                  <div className="att-cell">
                    <span className="att-cell__sub">
                      {t('approvals.submittedAt', {
                        date: formatDateTime(detail.submitted_at),
                        deadline: formatDate(detail.deadline),
                      })}
                    </span>
                    {detail.edited_at && (
                      <span className="att-cell__sub">
                        {t('requestEdit.editedAt', { date: formatDateTime(detail.edited_at) })}
                      </span>
                    )}
                  </div>
                  {detail.deadline && meta?.server_date && detail.deadline < meta.server_date && ['pending', 'need_reason'].includes(detail.status) && (
                    <StatusBadge
                      variant="danger"
                      showDot
                      label={`${t('approvals.colDeadline')} ${formatDate(detail.deadline)}${t('approvals.overdueTag')}`}
                    />
                  )}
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
                          <strong>
                            {d.start_date === d.end_date
                              ? formatDate(d.start_date)
                              : `${formatDate(d.start_date)} – ${formatDate(d.end_date)}`}
                          </strong>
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
                      {showsApprovalStep(detail.approval, isOwn) && (
                        <div className="apr-leave-facts__row">
                          <dt>{t('approvals.intern.colStep')}</dt>
                          <dd>
                            <ApprovalStep approval={detail.approval} isOwn={isOwn} />
                          </dd>
                        </div>
                      )}
                    </dl>

                    <section className="apr-leave-section">
                      <h3 className="apr-leave-section__title">{t('approvals.attachments')}</h3>
                      {d.attachments.length === 0 ? (
                        <span className="att-cell__sub">{t('approvals.noAttachments')}</span>
                      ) : (
                        <div className="apr-leave-section__files">
                          {d.attachments.map((a) => (
                            <AttachmentThumb key={a.id} attachment={a} basePath={approvalBoxOf(detail, isSuperAdmin).basePath} onError={notifyError} />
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
                        <dd>
                          <strong>{formatDate(d.work_date)}</strong>
                        </dd>
                      </div>
                      {/* แยกเข้างาน / ออกงาน: เวลาเดิม → ขอแก้เป็น (ไม่ขอแก้ช่องนั้น = คงเดิม) */}
                      {timeCorrectionParts(d, t).map((p) => (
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
                      <div className="apr-leave-facts__row">
                        <dt>{t('approvals.intern.colStep')}</dt>
                        <dd>
                          <ApprovalStep approval={detail.approval} isOwn={isOwn} />
                        </dd>
                      </div>
                    </dl>

                    <section className="apr-leave-section">
                      <h3 className="apr-leave-section__title">{t('approvals.attachments')}</h3>
                      {d.attachments?.length > 0 ? (
                        <div className="apr-leave-section__files">
                          {d.attachments.map((a) => (
                            <AttachmentThumb key={a.id} attachment={a} basePath={approvalBoxOf(detail, isSuperAdmin).basePath} onError={notifyError} />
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
                  <div className="apr-own-notice" role="note">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <circle cx="12" cy="12" r="9.5" />
                      <line x1="12" y1="11" x2="12" y2="16" />
                      <circle cx="12" cy="7.75" r="1" fill="currentColor" stroke="none" />
                    </svg>
                    {t('approvals.ownNotice')}
                  </div>
                )}

                {(canDecide || canReject) && (
                <div className="apr-modal__foot">
                  {canDecide && (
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
                )}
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
