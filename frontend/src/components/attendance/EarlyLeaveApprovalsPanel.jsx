import { useCallback, useEffect, useMemo, useState } from 'react'
import { toMappedError } from '../../api/attendance.js'
import { approveEarlyLeave, listEarlyLeaveApprovals, rejectEarlyLeave } from '../../api/earlyLeave.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate, formatDateTime } from '../../pages/attendanceFormat.js'
import { showsApprovalStep } from '../../utils/approvalStep.js'
import ApprovalStep from '../approvals/ApprovalStep.jsx'
import AttachmentThumb from '../approvals/AttachmentThumb.jsx'
import RequestDetailModal, { RequestDetailSection } from '../approvals/RequestDetailModal.jsx'
import RequestSummary from '../approvals/RequestSummary.jsx'
import { EarlyLeaveTimeLines } from '../approvals/RequestTimes.jsx'
import { ConfirmDialog, DataTable, EmployeeAvatar, ErrorMessage, InternTag, SelectDropdown, StatusBadge, Toast } from '../common/index.js'

const STATUS_VARIANTS = { pending: 'neutral', approved: 'success', rejected: 'danger' }

const ATTACHMENT_BASE = '/v1/approvals/early-leave'

/**
 * แผงอนุมัติคำขอออกก่อนเวลา (16 ธ.ค. 2569) · ผู้อนุมัติตามลำดับขั้นในหน้าตั้งค่าระบบ (Backend ส่ง approval.can_decide และตรวจซ้ำเสมอ)
 * ตัดสินในหน้าต่าง "ดูรายละเอียด" แบบเดียวกับคำขออื่น (23 ธ.ค. 2569)
 * onChanged: เรียกหลังตัดสินสำเร็จ ให้หน้าที่ใช้แผงนี้อัปเดตจำนวนคำขอค้าง
 * request + onClose: แสดงเฉพาะหน้าต่างรายละเอียดของคำขอนั้น ใช้จากแท็บ "ทั้งหมด" (23 ธ.ค. 2569) · onChanged ได้ข้อความผลการตัดสิน
 */
export default function EarlyLeaveApprovalsPanel({ request = null, onClose, onChanged } = {}) {
  const { t } = useLang()

  const [statusFilter, setStatusFilter] = useState('pending')
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [toast, setToast] = useState(null) // { message, variant }
  const [selected, setSelected] = useState(request)
  const [action, setAction] = useState(null) // 'approve' | 'reject'
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await listEarlyLeaveApprovals({ status: statusFilter })
      setRows(res?.data || [])
    } catch (err) {
      setError(toMappedError(err))
    } finally {
      setLoading(false)
    }
  }, [statusFilter])

  const closeDetail = () => {
    setSelected(null)
    onClose?.()
  }

  useEffect(() => {
    if (request) return undefined
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) load()
    })
    return () => {
      cancelled = true
    }
  }, [load, request])

  const attachments = selected?.attachments ?? []

  // การอนุมัติหรือเปิดไฟล์ไม่สำเร็จแจ้งด้วย pop up ไม่ใช้กรอบในหน้าต่างรายละเอียด (25 ธ.ค. 2569)
  const notifyError = (err) => setToast({ message: toMappedError(err).message || t('common.unexpectedError'), variant: 'danger' })

  async function confirmAction(comment) {
    if (!action || !selected) return
    setSaving(true)
    try {
      const res =
        action === 'approve'
          ? await approveEarlyLeave(selected.id, comment || '')
          : await rejectEarlyLeave(selected.id, comment)
      const message = `${res?.message || ''} · ${selected.employee?.name || ''}`
      setToast({ message, variant: 'success' })
      closeDetail()
      if (!request) await load()
      onChanged?.(message)
    } catch (err) {
      notifyError(err)
    } finally {
      setAction(null)
      setSaving(false)
    }
  }

  const renderStatus = useCallback(
    (row) => {
      const key = STATUS_VARIANTS[row.status] ? row.status : 'pending'
      return <StatusBadge variant={STATUS_VARIANTS[key]} label={t(`attendance.correctionStatus.${key}`)} />
    },
    [t],
  )

  const columns = useMemo(
    () => [
      {
        key: 'employee',
        label: t('earlyLeave.colEmployee'),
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
            title={t('approvals.types.early_leave')}
            highlight={formatDate(row.work_date)}
            lines={[row.reason]}
          >
            <EarlyLeaveTimeLines leaveTime={row.leave_time} actualCheckOut={row.actual_check_out} />
          </RequestSummary>
        ),
      },
      {
        key: 'status',
        label: t('attendance.statusLabel'),
        className: 'apr-col-status',
        render: (row) => (
          <div className="att-cell">
            <span>{renderStatus(row)}</span>
            {showsApprovalStep(row.approval, row.employee?.is_own) && <ApprovalStep approval={row.approval} isOwn={row.employee?.is_own} />}
          </div>
        ),
      },
      {
        key: 'actions',
        label: t('attendance.colAction'),
        align: 'right',
        render: (row) => (
          <button
            type="button"
            className="btn btn-secondary btn-sm apr-touch-btn"
            onClick={() => setSelected(row)}
          >
            {t('approvals.viewDetails')}
          </button>
        ),
      },
    ],
    [renderStatus, t],
  )

  const list = (
    <>
      <div className="att-card__header">
        <div>
          <h2 className="att-card__title">{t('earlyLeave.approvalsTitle')}</h2>
          <p className="att-card__desc">{t('earlyLeave.approvalsDesc')}</p>
        </div>
      </div>

      {error && <ErrorMessage error={error} onRetry={load} showCode />}

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
        emptyMessage={t('earlyLeave.approvalsEmpty')}
        mobileStack
        tabletStack
        filters={
          <div className="att-filters apr-panel-filters">
            <SelectDropdown
              className="input-control"
              aria-label={t('earlyLeave.filterAria')}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="pending">{t('attendance.correctionStatus.pending')}</option>
              <option value="approved">{t('attendance.correctionStatus.approved')}</option>
              <option value="rejected">{t('attendance.correctionStatus.rejected')}</option>
              <option value="all">{t('earlyLeave.allStatuses')}</option>
            </SelectDropdown>
          </div>
        }
      />
    </>
  )

  // Toast อยู่ในส่วนนี้ เพื่อให้แสดงเมื่อเปิดเฉพาะหน้าต่างรายละเอียดจากแท็บ "ทั้งหมด" ด้วย
  const dialogs = (
    <>
      <Toast message={toast?.message} variant={toast?.variant} onClose={() => setToast(null)} />

      {selected && (
        <RequestDetailModal
          employee={selected.employee}
          submittedText={t('approvals.submittedOn', { date: formatDateTime(selected.created_at) })}
          editedAt={selected.edited_at}
          statusBadge={renderStatus(selected)}
          tone="early"
          typeLabel={t('approvals.requestTypeLabel')}
          typeName={t('approvals.types.early_leave')}
          facts={[
            { key: 'date', label: t('earlyLeave.dateLabel'), value: <strong>{formatDate(selected.work_date)}</strong> },
            { key: 'time', label: t('earlyLeave.timeLabel'), value: <strong>{selected.leave_time}</strong> },
            { key: 'actual', label: t('approvals.checkOutLabel'), value: selected.actual_check_out || t('earlyLeave.notCheckedOut') },
            ...(showsApprovalStep(selected.approval, selected.employee?.is_own)
              ? [{ key: 'step', label: t('approvals.intern.colStep'), value: <ApprovalStep approval={selected.approval} isOwn={selected.employee?.is_own} /> }]
              : []),
          ]}
          closeOnEscape={!action}
          onClose={closeDetail}
          actions={
            selected.approval?.can_decide ? (
              <>
                <button type="button" className="btn btn-danger apr-touch-btn" onClick={() => setAction('reject')}>
                  {t('earlyLeave.rejectBtn')}
                </button>
                <button type="button" className="btn btn-primary apr-touch-btn" onClick={() => setAction('approve')}>
                  {t('earlyLeave.approveBtn')}
                </button>
              </>
            ) : (
              selected.status === 'pending' && (
                <span className="att-cell__sub">
                  {selected.employee?.is_own ? t('earlyLeave.ownRequest') : t('earlyLeave.noPermission')}
                </span>
              )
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
            <p className="apr-leave-section__text">{selected.reason || '-'}</p>
          </RequestDetailSection>
          {selected.approver_comment && (
            <RequestDetailSection title={t('attendance.colApproverComment')}>
              <p className="apr-leave-section__text">{selected.approver_comment}</p>
            </RequestDetailSection>
          )}
        </RequestDetailModal>
      )}

      <ConfirmDialog
        open={Boolean(action)}
        title={action === 'approve' ? t('earlyLeave.approveTitle') : t('earlyLeave.rejectTitle')}
        description={
          action && selected
            ? t('earlyLeave.decideDesc', {
                name: selected.employee?.name || '-',
                date: formatDate(selected.work_date),
                time: selected.leave_time,
              })
            : ''
        }
        confirmLabel={action === 'approve' ? t('earlyLeave.approveBtn') : t('earlyLeave.rejectBtn')}
        variant={action === 'approve' ? 'primary' : 'danger'}
        showReason={action === 'approve'}
        requireReason={action === 'reject'}
        reasonLabel={action === 'approve' ? t('earlyLeave.commentLabel') : t('earlyLeave.rejectReasonLabel')}
        loading={saving}
        onConfirm={confirmAction}
        onCancel={() => setAction(null)}
      />
    </>
  )

  if (request) return dialogs

  return (
    <section className="att-card apr-panel" aria-label={t('earlyLeave.approvalsTitle')}>
      {list}
      {dialogs}
    </section>
  )
}
