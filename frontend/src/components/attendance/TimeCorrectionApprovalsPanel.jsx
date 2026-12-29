import { useCallback, useEffect, useMemo, useState } from 'react'
import { timeCorrectionApprovalsApi } from '../../api/approvals.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate, formatDateTime } from '../../pages/attendanceFormat.js'
import { waitingStepText } from '../../utils/approvalStep.js'
import { timeCorrectionParts } from '../../utils/timeCorrectionDisplay.js'
import ApprovalStep from '../approvals/ApprovalStep.jsx'
import AttachmentThumb from '../approvals/AttachmentThumb.jsx'
import RequestDetailModal, { RequestDetailSection } from '../approvals/RequestDetailModal.jsx'
import RequestSummary from '../approvals/RequestSummary.jsx'
import { CorrectionTimeLines } from '../approvals/RequestTimes.jsx'
import { ConfirmDialog, DataTable, EmployeeAvatar, ErrorMessage, InternTag, SelectDropdown, StatusBadge, Toast } from '../common/index.js'

const STATUS_VARIANTS = { pending: 'neutral', need_reason: 'purple', approved: 'success', rejected: 'danger' }

/**
 * แผงอนุมัติคำขอแก้เวลาของ Lead (เฉพาะทีมที่ตนเป็นหัวหน้า) และ HR / Admin (บริษัทตน) ตามลำดับขั้นในหน้าตั้งค่าระบบ (24 และ 25 ธ.ค. 2569)
 * Super admin ใช้หน้ารออนุมัติเดิม · รูปแบบเดียวกับแผงใบลา
 * - ปุ่มแสดงตาม can_decide ที่ Backend คำนวณ (Backend ตรวจสิทธิ์ซ้ำทุกครั้งที่กด)
 * steps: ลำดับขั้นของคำขอแก้เวลา [[role, ...], ...] ใช้เป็นตัวเลือกกรองขั้นอนุมัติ
 * onDecided(): เรียกหลังตัดสินสำเร็จ ให้หน้าที่ใช้แผงนี้โหลดตัวนับใหม่
 */
export default function TimeCorrectionApprovalsPanel({ steps = [], onDecided } = {}) {
  const { t } = useLang()

  const [statusFilter, setStatusFilter] = useState('pending')
  const [stepFilter, setStepFilter] = useState('mine') // '' | 'mine' | เลขขั้น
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
      const res = await timeCorrectionApprovalsApi.list({ status: statusFilter, awaiting_me: '0' })
      setRows(Array.isArray(res?.data) ? res.data : [])
    } catch (err) {
      setError(err)
    } finally {
      setLoading(false)
    }
  }, [statusFilter])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) load()
    })
    return () => {
      cancelled = true
    }
  }, [load])

  // รายการมีข้อมูลคำขอครบแล้ว โหลดเพิ่มเฉพาะประวัติการอนุมัติ
  const selectedId = selected?.id
  useEffect(() => {
    if (!selectedId) return undefined
    let cancelled = false
    timeCorrectionApprovalsApi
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
        : rows.filter((r) => r.is_open && (stepFilter === 'mine' ? r.can_decide : String(r.approval?.number) === stepFilter)),
    [rows, stepFilter],
  )

  function changeStatus(value) {
    setStatusFilter(value)
    // คำขอที่ตัดสินแล้วไม่มีขั้นที่รออยู่ จึงล้างช่องขั้นอนุมัติเพื่อไม่ให้ตารางว่าง
    if (value === 'approved' || value === 'rejected' || value === 'all') setStepFilter('')
  }

  function openDetail(row) {
    setHistory(null)
    setDetailError(null)
    setSelected(row)
  }

  // การอนุมัติหรือเปิดไฟล์ไม่สำเร็จแจ้งด้วย pop up · error ในหน้าต่างเหลือเฉพาะการโหลดรายละเอียด (25 ธ.ค. 2569)
  const notifyError = (err) => setToast({ message: err?.message || t('common.unexpectedError'), variant: 'danger' })

  async function confirmAction(comment) {
    if (!action || !selected) return
    setSaving(true)
    try {
      const res = await timeCorrectionApprovalsApi[action](selected.id, comment)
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
        render: (row) => (
          <RequestSummary
            title={t('approvals.types.time_correction')}
            highlight={formatDate(row.detail?.work_date)}
          >
            <CorrectionTimeLines detail={row.detail} />
          </RequestSummary>
        ),
      },
      {
        key: 'step',
        label: t('approvals.intern.colStep'),
        className: 'apr-col-status',
        render: (row) => <ApprovalStep approval={row.approval} isOwn={row.employee?.is_own} />,
      },
      { key: 'status', label: t('approvals.colStatus'), className: 'apr-col-status', render: renderStatus },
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
    [renderStatus, t],
  )

  const actionConfig = {
    approve: { title: t('approvals.actions.approveTitle'), confirm: t('approvals.actions.approveConfirm'), variant: 'primary', requireReason: false, label: t('approvals.actions.approveLabel') },
    reject: { title: t('approvals.actions.rejectTitle'), confirm: t('approvals.actions.rejectConfirm'), variant: 'danger', requireReason: true, label: t('approvals.actions.rejectLabel') },
    askReason: { title: t('approvals.actions.askReasonTitle'), confirm: t('approvals.actions.askReasonConfirm'), variant: 'primary', requireReason: true, label: t('approvals.actions.askReasonLabel') },
  }
  const current = action ? actionConfig[action] : null
  const detail = selected?.detail
  const parts = selected ? timeCorrectionParts(detail, t) : []
  const attachments = detail?.attachments ?? []
  const isPending = selected?.status === 'pending'

  return (
    <section className="att-card apr-panel" aria-label={t('approvals.tabTime')}>
      <Toast message={toast?.message} variant={toast?.variant} onClose={() => setToast(null)} />

      <div className="att-card__header">
        <h2 className="att-card__title">{t('approvals.tabTime')}</h2>
      </div>

      {error && <ErrorMessage error={error} onRetry={load} showCode />}

      <DataTable
        columns={columns}
        rows={visibleRows}
        rowKey={(r) => r.id}
        loading={loading}
        emptyMessage={t('approvals.emptyList')}
        mobileStack
        tabletStack
        filters={
          <div className="att-filters apr-panel-filters">
            <SelectDropdown
              className="input-control"
              aria-label={t('approvals.colStatus')}
              value={statusFilter}
              onChange={(e) => changeStatus(e.target.value)}
            >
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
              {steps.map((approvers, index) => (
                <option key={index} value={String(index + 1)}>
                  {waitingStepText(approvers, index + 1, t)}
                </option>
              ))}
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
          tone="time"
          typeLabel={t('approvals.requestTypeLabel')}
          typeName={t('approvals.types.time_correction')}
          facts={[
            { key: 'date', label: t('approvals.workDateLabel'), value: <strong>{formatDate(detail?.work_date)}</strong> },
            ...parts.map((p) => ({
              key: p.key,
              label: p.label,
              value: p.changed ? (
                <>
                  {t('approvals.timeFrom')} {p.fromText} → <strong>{p.toText}</strong>
                </>
              ) : (
                <>
                  <strong>{p.toText}</strong> ({p.fromText})
                </>
              ),
            })),
            {
              key: 'status',
              label: t('approvals.origStatusLabel'),
              value: detail?.current_status ? t(`attendance.status.${detail.current_status}`) : t('approvals.noCheckIn'),
            },
            { key: 'step', label: t('approvals.intern.colStep'), value: <ApprovalStep approval={selected.approval} isOwn={selected.employee?.is_own} /> },
          ]}
          error={detailError}
          onDismissError={() => setDetailError(null)}
          closeOnEscape={!action}
          onClose={() => setSelected(null)}
          actions={
            selected.can_decide && (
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
                  <AttachmentThumb key={a.id} attachment={a} basePath={timeCorrectionApprovalsApi.basePath} onError={notifyError} />
                ))}
              </div>
            )}
          </RequestDetailSection>

          <RequestDetailSection title={t('approvals.empReason')}>
            <p className="apr-leave-section__text">{detail?.reason || '-'}</p>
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
        description={
          action && selected
            ? t('approvals.confirmDesc', {
                type: t('approvals.types.time_correction'),
                name: selected.employee?.name || '-',
                summary: [formatDate(detail?.work_date), ...parts.map((p) => p.text)].join(' · '),
              })
            : ''
        }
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
