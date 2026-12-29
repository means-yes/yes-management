import { useCallback, useEffect, useMemo, useState } from 'react'
import { toMappedError } from '../../api/attendance.js'
import { approveResignation, listResignationApprovals, rejectResignation } from '../../api/resignations.js'
import ApprovalStep from '../../components/approvals/ApprovalStep.jsx'
import RequestDetailModal, { RequestDetailSection } from '../../components/approvals/RequestDetailModal.jsx'
import RequestSummary from '../../components/approvals/RequestSummary.jsx'
import { ConfirmDialog, DataTable, EmployeeAvatar, ErrorMessage, InternTag, SelectDropdown, StatusBadge, Toast } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { showsApprovalStep } from '../../utils/approvalStep.js'
import { formatDate, formatDateTime } from '../attendanceFormat.js'

const STATUS_VARIANTS = { pending: 'neutral', approved: 'success', rejected: 'danger' }

/**
 * แผงอนุมัติคำขอลาออก (Feature 3 · ผู้ใช้ยืนยันกติกา 18 ธ.ค. 2569) · ผู้อนุมัติตามลำดับขั้นในหน้าตั้งค่าระบบ (Backend ตรวจซ้ำเสมอ)
 * อนุมัติแล้วการลาออกมีผลเมื่อพ้นวันที่มีผล 23:59:59 · ปฏิเสธต้องระบุเหตุผล และข้อมูลพนักงานไม่เปลี่ยน
 * ตัดสินในหน้าต่าง "ดูรายละเอียด" แบบเดียวกับคำขออื่น (23 ธ.ค. 2569)
 * onChanged: เรียกหลังตัดสินสำเร็จ ให้หน้าอนุมัติอัปเดตจำนวนคำขอค้างและตัวเลขบนเมนู
 * request + onClose: แสดงเฉพาะหน้าต่างรายละเอียดของคำขอนั้น ใช้จากแท็บ "ทั้งหมด" (23 ธ.ค. 2569) · onChanged ได้ข้อความผลการตัดสิน
 */
export default function ResignationApprovalsPanel({ request = null, onClose, onChanged } = {}) {
  const { t } = useLang()
  const [statusFilter, setStatusFilter] = useState('pending')
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [toast, setToast] = useState('')
  const [selected, setSelected] = useState(request)
  const [detailError, setDetailError] = useState(null)
  const [action, setAction] = useState(null) // 'approve' | 'reject'
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await listResignationApprovals({ status: statusFilter })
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

  async function confirmAction(comment) {
    if (!action || !selected) return
    setSaving(true)
    setDetailError(null)
    try {
      const res =
        action === 'approve'
          ? await approveResignation(selected.id, comment || '')
          : await rejectResignation(selected.id, comment)
      const message = `${res?.message || ''} · ${selected.employee?.name || ''}`
      setToast(message)
      closeDetail()
      if (!request) await load()
      onChanged?.(message)
    } catch (err) {
      setDetailError(toMappedError(err))
    } finally {
      setAction(null)
      setSaving(false)
    }
  }

  const renderStatus = useCallback(
    (row) => {
      const label =
        row.status === 'approved'
          ? t(row.completed_at ? 'resignationApprovals.statusCompleted' : 'resignationApprovals.statusApproved')
          : t(`resignationApprovals.status.${STATUS_VARIANTS[row.status] ? row.status : 'pending'}`)
      return <StatusBadge variant={STATUS_VARIANTS[row.status] || 'neutral'} label={label} />
    },
    [t],
  )

  const columns = useMemo(
    () => [
      {
        key: 'employee',
        label: t('resignationApprovals.colEmployee'),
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
            title={row.end_reason_label}
            prefix={t('resignationApprovals.colEndDate')}
            highlight={formatDate(row.end_date)}
            lines={[row.note]}
          />
        ),
      },
      {
        key: 'requested_by',
        label: t('resignationApprovals.colRequestedBy'),
        render: (row) =>
          row.requested_by?.name ? (
            <span>
              <EmployeeAvatar employeeId={row.requested_by.employee_id} name={row.requested_by.name} size="sm" />
              {row.requested_by.name}
            </span>
          ) : (
            '-'
          ),
      },
      {
        key: 'status',
        label: t('attendance.statusLabel'),
        className: 'apr-col-status',
        render: (row) => (
          <div className="att-cell">
            <span>{renderStatus(row)}</span>
            {showsApprovalStep(row.approval) && <ApprovalStep approval={row.approval} />}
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
            onClick={() => {
              setDetailError(null)
              setSelected(row)
            }}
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
      <Toast message={toast} onClose={() => setToast('')} />

      <div className="att-card__header">
        <div>
          <h2 className="att-card__title">{t('resignationApprovals.title')}</h2>
          <p className="att-card__desc">{t('resignationApprovals.desc')}</p>
        </div>
      </div>

      {error && <ErrorMessage error={error} onRetry={load} showCode />}

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
        emptyMessage={t('resignationApprovals.empty')}
        mobileStack
        tabletStack
        filters={
          <div className="att-filters apr-panel-filters">
            <SelectDropdown
              className="input-control"
              aria-label={t('resignationApprovals.filterAria')}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="pending">{t('resignationApprovals.status.pending')}</option>
              <option value="approved">{t('resignationApprovals.status.approved')}</option>
              <option value="rejected">{t('resignationApprovals.status.rejected')}</option>
              <option value="all">{t('resignationApprovals.allStatuses')}</option>
            </SelectDropdown>
          </div>
        }
      />
    </>
  )

  const dialogs = (
    <>
      {selected && (
        <RequestDetailModal
          employee={selected.employee}
          submittedText={t('approvals.submittedOn', { date: formatDateTime(selected.created_at) })}
          statusBadge={renderStatus(selected)}
          tone="resign"
          typeLabel={t('approvals.requestTypeLabel')}
          typeName={t('approvals.types.resignation')}
          facts={[
            { key: 'end', label: t('resignationApprovals.colEndDate'), value: <strong>{formatDate(selected.end_date)}</strong> },
            { key: 'by', label: t('resignationApprovals.colRequestedBy'), value: selected.requested_by?.name || '-' },
            ...(showsApprovalStep(selected.approval)
              ? [{ key: 'step', label: t('approvals.intern.colStep'), value: <ApprovalStep approval={selected.approval} /> }]
              : []),
          ]}
          error={detailError}
          onDismissError={() => setDetailError(null)}
          closeOnEscape={!action}
          onClose={closeDetail}
          actions={
            selected.approval?.can_decide && (
              <>
                <button type="button" className="btn btn-danger apr-touch-btn" onClick={() => setAction('reject')}>
                  {t('resignationApprovals.rejectBtn')}
                </button>
                <button type="button" className="btn btn-primary apr-touch-btn" onClick={() => setAction('approve')}>
                  {t('resignationApprovals.approveBtn')}
                </button>
              </>
            )
          }
        >
          <RequestDetailSection title={t('resignationApprovals.colReason')}>
            <p className="apr-leave-section__text">
              {[selected.end_reason_label, selected.note].filter(Boolean).join('\n') || '-'}
            </p>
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
        title={action === 'approve' ? t('resignationApprovals.approveTitle') : t('resignationApprovals.rejectTitle')}
        description={
          action && selected
            ? t(action === 'approve' ? 'resignationApprovals.approveDesc' : 'resignationApprovals.rejectDesc', {
                name: selected.employee?.name || '-',
                date: formatDate(selected.end_date),
              })
            : ''
        }
        confirmLabel={action === 'approve' ? t('resignationApprovals.approveBtn') : t('resignationApprovals.rejectBtn')}
        variant={action === 'approve' ? 'danger' : 'primary'}
        showReason={action === 'approve'}
        requireReason={action === 'reject'}
        reasonLabel={action === 'approve' ? t('resignationApprovals.commentLabel') : t('resignationApprovals.rejectReasonLabel')}
        loading={saving}
        onConfirm={confirmAction}
        onCancel={() => setAction(null)}
      />
    </>
  )

  if (request) return dialogs

  return (
    <section className="att-card apr-panel" aria-label={t('resignationApprovals.title')}>
      {list}
      {dialogs}
    </section>
  )
}
