import { useCallback, useEffect, useMemo, useState } from 'react'
import { internLeavesApi } from '../../api/approvals.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate, formatDateTime } from '../../pages/attendanceFormat.js'
import { getLeavePeriodLabel, getLeaveTypeDisplayName } from '../../utils/leaveTypeDisplay.js'
import AttachmentThumb from '../approvals/AttachmentThumb.jsx'
import RequestDetailModal, { RequestDetailSection } from '../approvals/RequestDetailModal.jsx'
import RequestSummary from '../approvals/RequestSummary.jsx'
import { ConfirmDialog, DataTable, EmployeeAvatar, ErrorMessage, InternTag, SelectDropdown, StatusBadge, Toast } from '../common/index.js'

const STATUS_VARIANTS = { pending: 'neutral', need_reason: 'purple', approved: 'success', rejected: 'danger' }
const ATTACHMENT_BASE = '/v1/approvals/intern-leaves'

/**
 * แผงอนุมัติใบลานักศึกษาฝึกงาน 2 ขั้น (21 ธ.ค. 2569)
 * - Lead: ขั้นที่ 1 เฉพาะทีมที่ตนเป็นหัวหน้า · HR และ Admin: ขั้นที่ 2 บริษัทตน
 * - อนุมัติ ปฏิเสธ และขอเหตุผลเพิ่มในหน้าต่าง "ดูรายละเอียด" แบบเดียวกับคำขออื่น (23 ธ.ค. 2569)
 * - ปุ่มแสดงตาม can_decide ที่ Backend คำนวณ (Backend ตรวจสิทธิ์ซ้ำทุกครั้งที่กด)
 * onChanged(awaitingCount): เรียกหลังโหลดรายการ ให้หน้าที่ใช้แผงนี้อัปเดตตัวเลขบนเมนู (ต้องเป็นฟังก์ชันคงที่ มิฉะนั้นจะโหลดซ้ำ)
 * onDecided(): เรียกหลังตัดสินสำเร็จ ให้หน้าที่ใช้แผงนี้โหลดตัวนับอื่นใหม่
 */
export default function InternLeaveApprovalsPanel({ onChanged, onDecided } = {}) {
  const { role } = useAuth()
  const { t, lang } = useLang()
  const isLead = role === 'LEAD'

  // Super admin เริ่มที่ใบที่ค้างทั้งหมดทุกขั้น ให้ตรงกับแท็บ "คำขอลา" (ผู้ใช้สั่ง 23 ธ.ค. 2569) · role อื่นเริ่มที่ใบที่รอตนตัดสิน
  const isSuperAdmin = role === 'SA'
  const [statusFilter, setStatusFilter] = useState(isSuperAdmin ? 'open' : 'pending')
  const [stepFilter, setStepFilter] = useState(isSuperAdmin ? '' : 'mine') // '' | 'mine' | 'lead' | 'hr'
  const isClosedStatus = statusFilter === 'approved' || statusFilter === 'rejected'
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [toast, setToast] = useState(null) // { message, variant }
  const [selected, setSelected] = useState(null)
  const [history, setHistory] = useState(null) // null = กำลังโหลด
  const [detailError, setDetailError] = useState(null)
  const [action, setAction] = useState(null) // 'approve' | 'reject' | 'askReason'
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      // awaiting_me=0: ขอทุกขั้น แล้วกรองขั้นอนุมัติจากช่อง stepFilter ในหน้าจอ
      const res =
        statusFilter === 'open'
          ? await internLeavesApi.listOpen()
          : await internLeavesApi.list({ status: statusFilter, awaiting_me: '0' })
      setRows(Array.isArray(res?.data) ? res.data : [])
      onChanged?.(res?.meta?.awaiting_me_count ?? 0)
    } catch (err) {
      setError(err)
    } finally {
      setLoading(false)
    }
  }, [statusFilter, onChanged])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) load()
    })
    return () => {
      cancelled = true
    }
  }, [load])

  // รายการมีข้อมูลใบลาครบแล้ว โหลดเพิ่มเฉพาะประวัติการอนุมัติ
  const selectedId = selected?.id
  useEffect(() => {
    if (!selectedId) return undefined
    let cancelled = false
    internLeavesApi
      .show(selectedId)
      .then((res) => {
        if (cancelled) return
        setSelected(res.data)
        setHistory(res.data?.history ?? [])
      })
      .catch((err) => {
        if (cancelled) return
        setHistory([])
        setDetailError(err)
      })
    return () => {
      cancelled = true
    }
  }, [selectedId])

  const visibleRows = useMemo(
    () =>
      stepFilter === ''
        ? rows
        : rows.filter((r) => r.is_open && (stepFilter === 'mine' ? r.can_decide : r.approval_step === stepFilter)),
    [rows, stepFilter],
  )

  function changeStatus(value) {
    setStatusFilter(value)
    // ใบที่ตัดสินแล้วไม่มีขั้นที่รออยู่ จึงล้างช่องขั้นอนุมัติเพื่อไม่ให้ตารางว่าง
    if (value === 'approved' || value === 'rejected' || value === 'all') setStepFilter('')
  }

  function openDetail(row) {
    setHistory(null)
    setDetailError(null)
    setSelected(row)
  }

  const leaveParts = useCallback(
    (row) => {
      const d = row?.detail || {}
      const name = getLeaveTypeDisplayName({ name: d.leave_type_name, name_en: d.leave_type_name_en }, lang, t)
      const range = d.start_date === d.end_date ? formatDate(d.start_date) : `${formatDate(d.start_date)} – ${formatDate(d.end_date)}`
      const days =
        Number(d.unpaid_days) > 0
          ? t('approvals.daysWithUnpaid', { days: d.total_days, unpaid: d.unpaid_days })
          : t('leave.page.daysUnit', { days: d.total_days })
      return { name, range, period: getLeavePeriodLabel(d, t), days }
    },
    [lang, t],
  )

  const summaryOf = (row) => {
    const p = leaveParts(row)
    return `${p.name} · ${p.range} · ${p.period} · ${p.days}`
  }

  // การอนุมัติหรือเปิดไฟล์ไม่สำเร็จแจ้งด้วย pop up · error ในหน้าต่างเหลือเฉพาะการโหลดรายละเอียด (25 ธ.ค. 2569)
  const notifyError = (err) => setToast({ message: err?.message || t('common.unexpectedError'), variant: 'danger' })

  async function confirmAction(comment) {
    if (!action || !selected) return
    const fn = { approve: internLeavesApi.approve, reject: internLeavesApi.reject, askReason: internLeavesApi.askReason }[action]
    setSaving(true)
    try {
      const res = await fn(selected.id, comment)
      setToast({ message: `${res?.message || ''} · ${selected.employee?.name || ''}`, variant: 'success' })
      setSelected(null)
      await load()
      onDecided?.()
    } catch (err) {
      notifyError(err)
    } finally {
      setAction(null)
      setSaving(false)
    }
  }

  const renderStep = useCallback(
    (row) => (
      <div className="att-cell">
        {row.is_open ? (
          <span>
            <StatusBadge
              variant={row.approval_step === 'lead' ? 'warning' : 'info'}
              showDot={false}
              label={row.approval_step === 'lead' ? t('approvals.intern.stepLead') : t('approvals.intern.stepHr')}
            />
          </span>
        ) : (
          !row.lead_approver && <span>-</span>
        )}
        {row.lead_approver && (
          <span className="att-cell__sub">{t('approvals.intern.leadApprovedBy', { name: row.lead_approver })}</span>
        )}
        {row.is_open && !row.can_decide && (
          <span className="att-cell__sub">
            {row.employee?.is_own ? t('approvals.ownRequest') : t('approvals.intern.waitingOther')}
          </span>
        )}
      </div>
    ),
    [t],
  )

  const renderStatus = useCallback(
    (row) => <StatusBadge variant={STATUS_VARIANTS[row.status] || 'neutral'} label={t(`approvals.status.${row.status}`)} />,
    [t],
  )

  const columns = useMemo(
    () => [
      {
        key: 'employee',
        label: t('approvals.colEmployee'),
        render: (row) => (
          <div className="person-cell">
            <EmployeeAvatar employeeId={row.employee?.id} name={row.employee?.name} />
            <div className="att-cell">
              <span className="att-cell__main">{row.employee?.name || '-'}</span>
              <InternTag employeeId={row.employee?.id} />
              <span className="att-cell__sub">
                {[row.employee?.employee_code, row.employee?.team || t('approvals.noTeam'), row.employee?.company].filter(Boolean).join(' · ')}
              </span>
            </div>
          </div>
        ),
      },
      {
        key: 'summary',
        label: t('approvals.colSummary'),
        render: (row) => {
          // ขนาดเดียวกับคำขออื่นในหน้าอนุมัติ · เน้นประเภทลาและวันที่ลาด้วยตัวหนา (ผู้ใช้สั่ง 23 ธ.ค. 2569)
          const p = leaveParts(row)
          return <RequestSummary title={p.name} highlight={p.range} parts={[p.period, p.days]} />
        },
      },
      { key: 'step', label: t('approvals.intern.colStep'), render: renderStep },
      { key: 'status', label: t('approvals.colStatus'), render: renderStatus },
      {
        key: 'actions',
        label: t('approvals.colAction'),
        align: 'right',
        render: (row) => (
          <button type="button" className="btn btn-secondary btn-sm apr-touch-btn" onClick={() => openDetail(row)}>
            {t('approvals.viewDetails')}
          </button>
        ),
      },
    ],
    [leaveParts, renderStatus, renderStep, t],
  )

  const actionConfig = {
    approve: { title: t('approvals.actions.approveTitle'), confirm: t('approvals.actions.approveConfirm'), variant: 'primary', requireReason: false, label: t('approvals.actions.approveLabel') },
    reject: { title: t('approvals.actions.rejectTitle'), confirm: t('approvals.actions.rejectConfirm'), variant: 'danger', requireReason: true, label: t('approvals.actions.rejectLabel') },
    askReason: { title: t('approvals.actions.askReasonTitle'), confirm: t('approvals.actions.askReasonConfirm'), variant: 'primary', requireReason: true, label: t('approvals.actions.askReasonLabel') },
  }
  const current = action ? actionConfig[action] : null
  const parts = selected ? leaveParts(selected) : null
  const attachments = selected?.detail?.attachments ?? []
  const canDecide = Boolean(selected?.can_decide)
  const isPending = selected?.status === 'pending'

  return (
    <section className="att-card apr-panel" aria-label={t('approvals.intern.title')}>
      <Toast message={toast?.message} variant={toast?.variant} onClose={() => setToast(null)} />

      <div className="att-card__header">
        <div>
          <h2 className="att-card__title">{t('approvals.intern.title')}</h2>
          <p className="att-card__desc">{isLead ? t('approvals.intern.descLead') : t('approvals.intern.descHr')}</p>
        </div>
      </div>

      {error && <ErrorMessage error={error} onRetry={load} showCode />}

      <DataTable
        columns={columns}
        rows={visibleRows}
        rowKey={(r) => r.id}
        loading={loading}
        emptyMessage={t('approvals.intern.empty')}
        mobileStack
        filters={
          <div className="att-filters apr-panel-filters">
            <SelectDropdown
              className="input-control"
              aria-label={t('approvals.intern.filterAria')}
              value={statusFilter}
              onChange={(e) => changeStatus(e.target.value)}
            >
              <option value="open">{t('approvals.intern.openAll')}</option>
              <option value="pending">{t('approvals.status.pending')}</option>
              <option value="need_reason">{t('approvals.status.need_reason')}</option>
              <option value="approved">{t('approvals.status.approved')}</option>
              <option value="rejected">{t('approvals.status.rejected')}</option>
              <option value="all">{t('approvals.allStatuses')}</option>
            </SelectDropdown>
            <SelectDropdown
              className="input-control"
              aria-label={t('approvals.intern.colStep')}
              value={stepFilter}
              disabled={isClosedStatus}
              onChange={(e) => setStepFilter(e.target.value)}
            >
              <option value="">{t('approvals.intern.allSteps')}</option>
              <option value="mine">{t('approvals.intern.pendingMine')}</option>
              <option value="lead">{t('approvals.intern.stepLead')}</option>
              <option value="hr">{t('approvals.intern.stepHr')}</option>
            </SelectDropdown>
          </div>
        }
      />

      {selected && (
        <RequestDetailModal
          employee={selected.employee}
          submittedText={t('approvals.submittedAt', {
            date: formatDateTime(selected.submitted_at),
            deadline: formatDate(selected.deadline),
          })}
          editedAt={selected.edited_at}
          statusBadge={renderStatus(selected)}
          tone="leave"
          typeLabel={t('approvals.leaveTypeLabel')}
          typeName={parts.name}
          facts={[
            { key: 'dates', label: t('approvals.leaveDatesLabel'), value: <strong>{parts.range}</strong> },
            { key: 'period', label: t('approvals.leavePeriodLabel'), value: parts.period },
            { key: 'days', label: t('approvals.leaveDaysLabel'), value: <strong>{parts.days}</strong> },
            { key: 'step', label: t('approvals.intern.colStep'), value: renderStep(selected) },
          ]}
          error={detailError}
          onDismissError={() => setDetailError(null)}
          closeOnEscape={!action}
          onClose={() => setSelected(null)}
          actions={
            canDecide && (
              <>
                {isPending && (
                  <button type="button" className="btn btn-secondary apr-touch-btn" onClick={() => setAction('askReason')}>
                    {t('approvals.askReasonBtn')}
                  </button>
                )}
                <button type="button" className="btn btn-danger apr-touch-btn" onClick={() => setAction('reject')}>
                  {t('approvals.rejectBtn')}
                </button>
                {isPending && (
                  <button type="button" className="btn btn-primary apr-touch-btn" onClick={() => setAction('approve')}>
                    {t('approvals.approveBtn')}
                  </button>
                )}
              </>
            )
          }
        >
          <RequestDetailSection title={t('approvals.attachments')}>
            {attachments.length === 0 ? (
              <span className="att-cell__sub">{t('approvals.noAttachments')}</span>
            ) : (
              <div className="apr-leave-section__files">
                {attachments.map((a) => (
                  <AttachmentThumb key={a.id} attachment={a} basePath={ATTACHMENT_BASE} onError={notifyError} />
                ))}
              </div>
            )}
          </RequestDetailSection>

          <RequestDetailSection title={t('approvals.empReason')}>
            <p className="apr-leave-section__text">{selected.detail?.reason || '-'}</p>
          </RequestDetailSection>

          <RequestDetailSection title={t('approvals.historyTitle')}>
            {history === null ? (
              <span className="att-cell__sub">{t('approvals.detailLoading')}</span>
            ) : history.length === 0 ? (
              <span className="att-cell__sub">{t('approvals.noHistory')}</span>
            ) : (
              <div className="apr-timeline">
                {history.map((h) => (
                  <div key={h.id} className="apr-timeline__item">
                    <div className="apr-timeline__head">
                      <EmployeeAvatar employeeId={h.actor_employee_id} name={h.actor} size="sm" />
                      {h.actor} · {t(`approvals.historyAction.${h.action}`)}
                    </div>
                    <div className="att-cell__sub">
                      {formatDateTime(h.acted_at)}
                      {h.comment ? ` — ${h.comment}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </RequestDetailSection>
        </RequestDetailModal>
      )}

      <ConfirmDialog
        open={Boolean(action)}
        title={current?.title || ''}
        description={action && selected ? t('approvals.intern.confirmDesc', { name: selected.employee?.name || '-', summary: summaryOf(selected) }) : ''}
        confirmLabel={current?.confirm || t('common.confirm')}
        variant={current?.variant || 'primary'}
        showReason
        requireReason={current?.requireReason || false}
        reasonLabel={current?.label || ''}
        loading={saving}
        onConfirm={confirmAction}
        onCancel={() => setAction(null)}
      />
    </section>
  )
}
