import { useCallback, useEffect, useMemo, useState } from 'react'
import { toMappedError } from '../../api/attendance.js'
import { approveResignation, listResignationApprovals, rejectResignation } from '../../api/resignations.js'
import { ConfirmDialog, DataTable, EmployeeAvatar, ErrorMessage, StatusBadge, Toast } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate } from '../attendanceFormat.js'

const STATUS_VARIANTS = { pending: 'neutral', approved: 'success', rejected: 'danger' }

/**
 * แผงอนุมัติคำขอลาออก (Feature 3 · ผู้ใช้ยืนยันกติกา 18 ธ.ค. 2569) · เฉพาะ Super admin (Backend ตรวจ role ซ้ำ)
 * อนุมัติแล้วการลาออกมีผลเมื่อพ้นวันที่มีผล 23:59:59 · ปฏิเสธต้องระบุเหตุผล และข้อมูลพนักงานไม่เปลี่ยน
 * onChanged: เรียกหลังตัดสินสำเร็จ ให้หน้าอนุมัติอัปเดตจำนวนคำขอค้างและตัวเลขบนเมนู
 */
export default function ResignationApprovalsPanel({ onChanged } = {}) {
  const { t } = useLang()
  const [statusFilter, setStatusFilter] = useState('pending')
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [toast, setToast] = useState('')
  const [action, setAction] = useState(null) // { type: 'approve' | 'reject', row }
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

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) load()
    })
    return () => {
      cancelled = true
    }
  }, [load])

  async function confirmAction(comment) {
    if (!action) return
    setSaving(true)
    setError(null)
    try {
      const res =
        action.type === 'approve'
          ? await approveResignation(action.row.id, comment || '')
          : await rejectResignation(action.row.id, comment)
      setToast(`${res?.message || ''} · ${action.row.employee?.name || ''}`)
      setAction(null)
      await load()
      onChanged?.()
    } catch (err) {
      setError(toMappedError(err))
      setAction(null)
    } finally {
      setSaving(false)
    }
  }

  const statusLabel = useCallback(
    (row) => {
      if (row.status === 'approved') {
        return row.completed_at ? t('resignationApprovals.statusCompleted') : t('resignationApprovals.statusApproved')
      }
      return t(`resignationApprovals.status.${STATUS_VARIANTS[row.status] ? row.status : 'pending'}`)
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
            <div className="att-cell-stack">
              <strong>{row.employee?.name || '-'}</strong>
              <span className="att-cell-sub">
                {[row.employee?.employee_code, row.employee?.team, row.employee?.company].filter(Boolean).join(' · ')}
              </span>
            </div>
          </div>
        ),
      },
      { key: 'end_date', label: t('resignationApprovals.colEndDate'), render: (row) => formatDate(row.end_date) },
      {
        key: 'reason',
        label: t('resignationApprovals.colReason'),
        render: (row) => (
          <div className="att-cell-stack">
            <span>{row.end_reason_label || '-'}</span>
            {row.note && <span className="att-cell-sub">{row.note}</span>}
          </div>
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
        render: (row) => (
          <div className="att-cell-stack">
            <StatusBadge variant={STATUS_VARIANTS[row.status] || 'neutral'} label={statusLabel(row)} />
            {row.approver_comment && <span className="att-cell-sub">{row.approver_comment}</span>}
          </div>
        ),
      },
      {
        key: 'actions',
        label: t('attendance.colAction'),
        align: 'right',
        render: (row) =>
          row.status === 'pending' ? (
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button type="button" className="att-btn att-btn--secondary att-btn--sm" onClick={() => setAction({ type: 'reject', row })}>
                {t('resignationApprovals.rejectBtn')}
              </button>
              <button type="button" className="att-btn att-btn--primary att-btn--sm" onClick={() => setAction({ type: 'approve', row })}>
                {t('resignationApprovals.approveBtn')}
              </button>
            </div>
          ) : (
            '-'
          ),
      },
    ],
    [statusLabel, t],
  )

  return (
    <section className="att-card" aria-label={t('resignationApprovals.title')}>
      <Toast message={toast} onClose={() => setToast('')} />

      <div className="att-card__header">
        <div>
          <h2 className="att-card__title">{t('resignationApprovals.title')}</h2>
          <p className="att-card__desc">{t('resignationApprovals.desc')}</p>
        </div>
        <select
          className="att-select"
          aria-label={t('resignationApprovals.filterAria')}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="pending">{t('resignationApprovals.status.pending')}</option>
          <option value="approved">{t('resignationApprovals.status.approved')}</option>
          <option value="rejected">{t('resignationApprovals.status.rejected')}</option>
          <option value="all">{t('resignationApprovals.allStatuses')}</option>
        </select>
      </div>

      {error && <ErrorMessage error={error} onRetry={load} showCode />}

      <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} loading={loading} emptyMessage={t('resignationApprovals.empty')} />

      <ConfirmDialog
        open={Boolean(action)}
        title={action?.type === 'approve' ? t('resignationApprovals.approveTitle') : t('resignationApprovals.rejectTitle')}
        description={
          action
            ? t(action.type === 'approve' ? 'resignationApprovals.approveDesc' : 'resignationApprovals.rejectDesc', {
                name: action.row.employee?.name || '-',
                date: formatDate(action.row.end_date),
              })
            : ''
        }
        confirmLabel={action?.type === 'approve' ? t('resignationApprovals.approveBtn') : t('resignationApprovals.rejectBtn')}
        variant={action?.type === 'approve' ? 'danger' : 'primary'}
        showReason={action?.type === 'approve'}
        requireReason={action?.type === 'reject'}
        reasonLabel={action?.type === 'approve' ? t('resignationApprovals.commentLabel') : t('resignationApprovals.rejectReasonLabel')}
        loading={saving}
        onConfirm={confirmAction}
        onCancel={() => setAction(null)}
      />
    </section>
  )
}
