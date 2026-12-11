import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { formatDays } from '../../api/leaveQuota.js'
import {
  cancelLeaveRequest,
  LEAVE_CANCEL_ENABLED,
  REPLACEABLE_STATUSES,
  formatThaiDateLabel,
  listCompanyHolidays,
  listMyLeaves,
  listTeamLeaves,
  mapLeaveError,
  normalizeLeaveTypeRule,
} from '../../api/leaves.js'
import { listLeaveTypes } from '../../api/settings.js'
import { ConfirmDialog, DataTable, ErrorMessage, StatusBadge } from '../../components/common/index.js'
import EditLeaveReasonModal from '../../components/leave/EditLeaveReasonModal.jsx'
import LeavePolicyModal from '../../components/leave/LeavePolicyModal.jsx'
import LeaveQuotaCards from '../../components/leave/LeaveQuotaCards.jsx'
import LeaveQuotaTable from '../../components/leave/LeaveQuotaTable.jsx'
import LeaveRequestForm from '../../components/leave/LeaveRequestForm.jsx'
import TeamLeaveCalendar from '../../components/leave/TeamLeaveCalendar.jsx'
import '../../components/leave/leave-quota.css'

const STATUS_META = {
  pending: { label: 'รออนุมัติ', variant: 'warning' },
  need_reason: { label: 'ขอเหตุผลเพิ่ม', variant: 'info' },
  approved: { label: 'อนุมัติแล้ว', variant: 'success' },
  rejected: { label: 'ไม่อนุมัติ', variant: 'danger' },
  cancelled: { label: 'ยกเลิกแล้ว', variant: 'neutral' },
}

const PERIOD_LABELS = {
  full: 'เต็มวัน',
  am: 'ครึ่งเช้า',
  pm: 'ครึ่งบ่าย',
  hourly: 'รายชั่วโมง',
}

/** ป้ายช่วงเวลาที่ลา · ใบเต็มวันที่คร่อมหลายวันแสดงเป็น "หลายวัน" · รายชั่วโมงแสดงเวลา */
function periodLabel(row) {
  if (row.period === 'hourly' && row.start_time && row.end_time) {
    return `รายชั่วโมง ${row.start_time}–${row.end_time} น. (${formatDays(row.hours)} ชม.)`
  }
  if (row.period === 'full' && row.end_date && row.end_date !== row.start_date) return 'หลายวัน'
  return PERIOD_LABELS[row.period] || row.period
}

/**
 * หน้าใบลาและโควตาวันลา (`/leave`) — รวม Feature 5 (การลา) + Feature 6 (โควตาวันลา)
 * อ้างอิง mockup `leave.html` และ `frontend-plan.md` บรรทัดที่ 84
 */
export default function LeavePage() {
  const yearFilterId = useId()
  const statusFilterId = useId()

  const [policyOpen, setPolicyOpen] = useState(false)
  const [showQuotaTable, setShowQuotaTable] = useState(true)
  const [quotaRefreshKey, setQuotaRefreshKey] = useState(0)

  const [quotaPayload, setQuotaPayload] = useState(null)
  const [leaveTypes, setLeaveTypes] = useState([])
  const [holidays, setHolidays] = useState([])
  const [teamLeaves, setTeamLeaves] = useState([])

  const [myLeaves, setMyLeaves] = useState([])
  // วันที่และปีมาจากเซิร์ฟเวอร์ (GET /me/leaves meta) ไม่ตั้งค่าตายตัว มิฉะนั้นปฏิทินเปิดผิดเดือน
  const [leavesMeta, setLeavesMeta] = useState({
    reason_edit_limit: 1,
    server_date: null,
    current_year: null,
    available_years: [],
  })
  const [leavesLoading, setLeavesLoading] = useState(true)
  const [leavesError, setLeavesError] = useState(null)
  const [leavesReloadTick, setLeavesReloadTick] = useState(0)

  const [filterYear, setFilterYear] = useState('')
  const [filterStatus, setFilterStatus] = useState('')

  const [formKey, setFormKey] = useState(0)
  const [formDraft, setFormDraft] = useState(null)

  const [editingLeave, setEditingLeave] = useState(null)
  const [cancellingLeave, setCancellingLeave] = useState(null)
  const [cancelLoading, setCancelLoading] = useState(false)
  const [actionBanner, setActionBanner] = useState('')
  const [actionError, setActionError] = useState(null)

  // โหลดข้อมูลอ้างอิง (ประเภทการลา, วันหยุดบริษัท, ปฏิทินการลาของทีม)
  useEffect(() => {
    let cancelled = false
    Promise.all([listLeaveTypes(), listCompanyHolidays(), listTeamLeaves()])
      .then(([typesRes, holidaysRes, teamRes]) => {
        if (cancelled) return
        const normalizedTypes = (Array.isArray(typesRes?.data) ? typesRes.data : [])
          .map(normalizeLeaveTypeRule)
          .filter(Boolean)
        setLeaveTypes(normalizedTypes)
        setHolidays(Array.isArray(holidaysRes?.data) ? holidaysRes.data : [])
        setTeamLeaves(Array.isArray(teamRes?.data) ? teamRes.data : [])
      })
      .catch(() => {
        // คงค่าเดิมไว้หากโหลดข้อมูลเสริมบางส่วนไม่สำเร็จ
      })
    return () => {
      cancelled = true
    }
  }, [leavesReloadTick])

  // โหลดรายการประวัติใบลาของฉัน
  useEffect(() => {
    let cancelled = false
    listMyLeaves({ year: filterYear, status: filterStatus })
      .then((res) => {
        if (cancelled) return
        setMyLeaves(Array.isArray(res?.data) ? res.data : [])
        if (res?.meta) {
          setLeavesMeta((prev) => ({ ...prev, ...res.meta }))
        }
        setLeavesError(null)
      })
      .catch((err) => {
        if (cancelled) return
        setLeavesError(mapLeaveError(err))
      })
      .finally(() => {
        if (!cancelled) setLeavesLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [filterYear, filterStatus, leavesReloadTick])

  const handleQuotaDataLoaded = useCallback((payload) => {
    setQuotaPayload(payload)
  }, [])

  function handleFormSubmitted() {
    setLeavesLoading(true)
    setLeavesReloadTick((t) => t + 1)
    setQuotaRefreshKey((k) => k + 1)
  }

  function handleSelectCalendarDate(isoDate) {
    setFormDraft({
      start_date: isoDate,
      end_date: isoDate,
      period: 'full',
    })
    setFormKey((k) => k + 1)
  }

  // ลาครึ่งวันกลับไม่ทัน: ใบที่ยังมีผล (รออนุมัติ/ขอเหตุผล/อนุมัติแล้ว) ยื่นเต็มวันแทน ส่วนใบที่ไม่อนุมัติแค่เติมฟอร์มใหม่
  function handlePrefillFullDay(row) {
    const replaces = REPLACEABLE_STATUSES.includes(row.status)
    setFormDraft({
      leave_type_id: row.leave_type_id,
      period: 'full',
      start_date: row.start_date,
      end_date: row.start_date,
      reason: row.reason || '',
      ...(replaces
        ? {
            replaces_leave_id: row.id,
            original_period: row.period,
            // ใบที่อนุมัติแล้วถูกหักโควตาไปแล้ว ระบบจะคืนให้ตอนยื่นแทน
            replace_credit: row.status === 'approved' ? Number(row.total_days || 0) : 0,
          }
        : {}),
    })
    setFormKey((k) => k + 1)
    setActionBanner(
      replaces
        ? 'นำข้อมูลเข้าแบบฟอร์มเต็มวันแล้ว กรุณาระบุเหตุผลที่เปลี่ยน เมื่อส่ง ระบบจะยกเลิกใบครึ่งวันเดิมให้'
        : 'นำข้อมูลใบลาเข้าสู่แบบฟอร์มแบบเต็มวันเรียบร้อยแล้ว กรุณาตรวจสอบก่อนส่งคำขอ',
    )
  }

  function handleReasonSaved(_updated, message) {
    setEditingLeave(null)
    setActionBanner(message || 'ส่งเหตุผลการลาเพิ่มเติมเรียบร้อยแล้ว')
    setLeavesLoading(true)
    setLeavesReloadTick((t) => t + 1)
  }

  async function handleConfirmCancel() {
    if (!cancellingLeave) return
    setCancelLoading(true)
    setActionError(null)
    try {
      const res = await cancelLeaveRequest(cancellingLeave.id)
      setCancellingLeave(null)
      setActionBanner(res?.message || 'ยกเลิกคำขอใบลาเรียบร้อยแล้ว')
      setLeavesLoading(true)
      setLeavesReloadTick((t) => t + 1)
      setQuotaRefreshKey((k) => k + 1)
    } catch (err) {
      setActionError(mapLeaveError(err))
      setCancellingLeave(null)
    } finally {
      setCancelLoading(false)
    }
  }

  const reasonEditLimit = Number(leavesMeta.reason_edit_limit ?? 1)
  const quotas = quotaPayload?.quotas || []
  const isProbation = Boolean(quotaPayload?.is_probation)

  const leaveColumns = useMemo(
    () => [
      {
        key: 'leave_type_name',
        label: 'ประเภทการลา',
        render: (row) => (
          <div className="lq-type-cell">
            <span className="lq-type-cell__name">{row.leave_type_name}</span>
            <span className="lq-sub-note">
              {periodLabel(row)}
              {row.original_period &&
                ` (เปลี่ยนจาก${PERIOD_LABELS[row.original_period] || row.original_period})`}
            </span>
          </div>
        ),
      },
      {
        key: 'dates',
        label: 'วันที่ลา',
        render: (row) => (
          <span className="lq-num">
            {formatThaiDateLabel(row.start_date)}
            {row.end_date && row.end_date !== row.start_date
              ? ` – ${formatThaiDateLabel(row.end_date)}`
              : ''}
          </span>
        ),
      },
      {
        key: 'total_days',
        label: 'จำนวนวัน',
        align: 'right',
        render: (row) => (
          <div>
            <span className="lq-num">{formatDays(row.total_days)} วัน</span>
            {Number(row.unpaid_days) > 0 && (
              <span className="lq-sub-note">ไม่รับค่าจ้าง {formatDays(row.unpaid_days)} วัน</span>
            )}
          </div>
        ),
      },
      {
        key: 'reason',
        label: 'เหตุผลการลา',
        render: (row) => (
          <div>
            <span>{row.reason || '-'}</span>
            {row.period_change_reason && (
              <span className="lq-sub-note">เหตุผลที่เปลี่ยนเป็นเต็มวัน: {row.period_change_reason}</span>
            )}
            {row.ceo_comment && (
              <span className="lq-ceo-comment-note">ความเห็นผู้พิจารณา: {row.ceo_comment}</span>
            )}
          </div>
        ),
      },
      {
        key: 'status',
        label: 'สถานะ',
        render: (row) => {
          const meta = STATUS_META[row.status] || { label: row.status, variant: 'neutral' }
          return <StatusBadge variant={meta.variant} label={meta.label} />
        },
      },
      {
        key: 'actions',
        label: 'จัดการ',
        align: 'right',
        render: (row) => {
          const canEditReason =
            row.status === 'need_reason' && Number(row.edit_count || 0) < reasonEditLimit
          const canCancel =
            LEAVE_CANCEL_ENABLED && (row.status === 'pending' || row.status === 'need_reason')
          // ลาครึ่งวันกลับไม่ทัน: ยื่นเต็มวันแทนได้ทั้งใบที่ยังรออนุมัติและที่อนุมัติแล้ว (Backend ยกเลิกใบเดิมให้)
          const canRequestFullDay =
            row.period !== 'full' && (row.status === 'rejected' || REPLACEABLE_STATUSES.includes(row.status))

          if (!canEditReason && !canCancel && !canRequestFullDay) {
            return <span className="lq-sub-note">-</span>
          }

          return (
            <div className="lq-row-actions">
              {canEditReason && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm lq-action-btn"
                  onClick={() => setEditingLeave(row)}
                >
                  แก้เหตุผล
                </button>
              )}
              {canRequestFullDay && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm lq-action-btn"
                  onClick={() => handlePrefillFullDay(row)}
                >
                  ยื่นเต็มวัน
                </button>
              )}
              {canCancel && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm lq-action-btn"
                  onClick={() => setCancellingLeave(row)}
                >
                  ยกเลิก
                </button>
              )}
            </div>
          )
        },
      },
    ],
    [reasonEditLimit],
  )

  return (
    <div className="page-stack">
      {/* Header + ปุ่มดูกติกาวันลา */}
      <div className="lq-page-head">
        <div>
          <h2 className="lq-page-head__title">ใบลาและโควตาวันลาของฉัน</h2>
          <p className="lq-page-head__sub">
            ตรวจสอบโควตาวันลา ยื่นคำขอใบลา ดูปฏิทินการลาของทีม และติดตามสถานะการอนุมัติ
          </p>
        </div>
        <div className="lq-toolbar__controls">
          <button
            type="button"
            className="btn btn-secondary lq-touch-btn"
            onClick={() => setShowQuotaTable((v) => !v)}
          >
            {showQuotaTable ? 'ซ่อนตารางโควตา' : 'แสดงตารางโควตา'}
          </button>
          <button
            type="button"
            className="btn btn-secondary lq-touch-btn"
            onClick={() => setPolicyOpen(true)}
          >
            ดูกติกาวันลา
          </button>
        </div>
      </div>

      {/* SECTION 1: การ์ดโควตาวันลาแบบ Ring Chart + ตารางโควตา */}
      <LeaveQuotaCards quotas={quotas} myLeaves={myLeaves} loading={!quotaPayload} />

      {showQuotaTable && (
        <section className="card card-stack" aria-label="ตารางโควตาวันลาของตนเอง">
          <LeaveQuotaTable
            mode="self"
            refreshKey={quotaRefreshKey}
            onDataLoaded={handleQuotaDataLoaded}
          />
        </section>
      )}

      {/* SECTION 2: แบบฟอร์มยื่นใบลาใหม่ + ปฏิทินการลาของทีม */}
      <LeaveRequestForm
        key={formKey}
        leaveTypes={leaveTypes}
        quotas={quotas}
        holidays={holidays}
        teamLeaves={teamLeaves}
        isProbation={isProbation}
        quotaYear={quotaPayload?.year ?? null}
        timeRules={leavesMeta.leave_time_rules ?? null}
        initialValues={formDraft}
        onSubmitted={handleFormSubmitted}
      />

      {/* แสดงเมื่อได้วันที่จากเซิร์ฟเวอร์แล้ว ปฏิทินจึงเปิดที่เดือนปัจจุบันเสมอ (useState ในปฏิทินอ่านเดือนเริ่มต้นครั้งเดียว) */}
      {leavesMeta.server_date && (
        <TeamLeaveCalendar
          key={leavesMeta.server_date}
          serverDate={leavesMeta.server_date}
          myLeaves={myLeaves}
          teamLeaves={teamLeaves}
          holidays={holidays}
          onSelectDate={handleSelectCalendarDate}
        />
      )}

      {/* SECTION 3: ตารางประวัติและติดตามสถานะใบลาของฉัน */}
      <section className="card card-stack" aria-label="ประวัติและติดตามสถานะใบลาของฉัน">
        <div className="lq-toolbar">
          <div className="lq-toolbar__title-group">
            <h3 className="lq-toolbar__title">ประวัติและสถานะใบลาของฉัน</h3>
            {!leavesLoading && !leavesError && (
              <StatusBadge variant="neutral" label={`${myLeaves.length} รายการ`} showDot={false} />
            )}
          </div>

          <div className="lq-filter-row">
            <label htmlFor={yearFilterId} className="sr-only">
              กรองตามปี
            </label>
            <select
              id={yearFilterId}
              className="input-control lq-touch-input"
              aria-label="กรองประวัติใบลาตามปี"
              value={filterYear}
              onChange={(e) => {
                setLeavesLoading(true)
                setFilterYear(e.target.value)
              }}
            >
              <option value="">ทุกปี</option>
              {(leavesMeta.available_years || []).map((yr) => (
                <option key={yr} value={String(yr)}>
                  ปี {yr} (พ.ศ. {yr + 543})
                </option>
              ))}
            </select>

            <label htmlFor={statusFilterId} className="sr-only">
              กรองตามสถานะ
            </label>
            <select
              id={statusFilterId}
              className="input-control lq-touch-input"
              aria-label="กรองประวัติใบลาตามสถานะ"
              value={filterStatus}
              onChange={(e) => {
                setLeavesLoading(true)
                setFilterStatus(e.target.value)
              }}
            >
              <option value="">ทุกสถานะ</option>
              <option value="pending">รออนุมัติ</option>
              <option value="need_reason">ขอเหตุผลเพิ่ม</option>
              <option value="approved">อนุมัติแล้ว</option>
              <option value="rejected">ไม่อนุมัติ</option>
              {LEAVE_CANCEL_ENABLED && <option value="cancelled">ยกเลิกแล้ว</option>}
            </select>
          </div>
        </div>

        {actionBanner && (
          <div className="lq-banner lq-banner--success" role="status">
            <span>{actionBanner}</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setActionBanner('')}
            >
              ปิด
            </button>
          </div>
        )}

        {actionError && (
          <ErrorMessage
            title="ไม่สามารถดำเนินการกับใบลาได้"
            error={actionError}
            showCode
            onDismiss={() => setActionError(null)}
          />
        )}

        {leavesError ? (
          <ErrorMessage
            title="ไม่สามารถโหลดประวัติใบลาได้"
            error={leavesError}
            showCode
            onRetry={() => {
              setLeavesLoading(true)
              setLeavesReloadTick((t) => t + 1)
            }}
          />
        ) : (
          <DataTable
            columns={leaveColumns}
            rows={myLeaves}
            rowKey="id"
            loading={leavesLoading}
            emptyMessage="ยังไม่มีประวัติการยื่นใบลาตามเงื่อนไขที่เลือก"
          />
        )}
      </section>

      <LeavePolicyModal open={policyOpen} onClose={() => setPolicyOpen(false)} />

      <EditLeaveReasonModal
        open={Boolean(editingLeave)}
        leave={editingLeave}
        reasonEditLimit={reasonEditLimit}
        onClose={() => setEditingLeave(null)}
        onSaved={handleReasonSaved}
      />

      <ConfirmDialog
        open={Boolean(cancellingLeave)}
        title="ยืนยันการยกเลิกคำขอใบลา"
        description={
          cancellingLeave
            ? `ท่านต้องการยกเลิกคำขอ${cancellingLeave.leave_type_name} วันที่ ${formatThaiDateLabel(cancellingLeave.start_date)} ใช่หรือไม่`
            : ''
        }
        confirmLabel="ยืนยันการยกเลิก"
        cancelLabel="กลับ"
        variant="danger"
        loading={cancelLoading}
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancellingLeave(null)}
      />
    </div>
  )
}
