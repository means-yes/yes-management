import { useCallback, useEffect, useMemo, useState } from 'react'
import { toMappedError } from '../../api/attendance.js'
import { approveEarlyLeave, listEarlyLeaveApprovals, rejectEarlyLeave } from '../../api/earlyLeave.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { ConfirmDialog, DataTable, EmployeeAvatar, ErrorMessage, StatusBadge, Toast } from '../common/index.js'

const STATUS_VARIANTS = { pending: 'neutral', approved: 'success', rejected: 'danger' }

// HR และ Admin ตัดสินได้เฉพาะ Employee และ Lead · Super admin ได้ทุก role (Backend ตรวจซ้ำเสมอ)
const GENERAL_ROLES = ['EMP', 'LEAD']

/**
 * แผงอนุมัติคำขอออกก่อนเวลา (16 ธ.ค. 2569) · HR, Admin (บริษัทตน) และ Super admin
 * onChanged: เรียกหลังตัดสินสำเร็จ ให้หน้าที่ใช้แผงนี้อัปเดตจำนวนคำขอค้าง
 */
export default function EarlyLeaveApprovalsPanel({ onChanged } = {}) {
  const { role } = useAuth()
  const { t } = useLang()
  const isSuperAdmin = role === 'SA'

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
      const res = await listEarlyLeaveApprovals({ status: statusFilter })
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

  const canDecide = useCallback(
    (row) =>
      row.status === 'pending' &&
      !row.employee?.is_own &&
      (isSuperAdmin || !row.employee?.role || GENERAL_ROLES.includes(row.employee.role)),
    [isSuperAdmin],
  )

  async function confirmAction(comment) {
    if (!action) return
    setSaving(true)
    setError(null)
    try {
      const res =
        action.type === 'approve'
          ? await approveEarlyLeave(action.row.id, comment || '')
          : await rejectEarlyLeave(action.row.id, comment)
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

  const columns = useMemo(
    () => [
      {
        key: 'employee',
        label: t('earlyLeave.colEmployee'),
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
      { key: 'work_date', label: t('earlyLeave.colDate'), render: (row) => formatDate(row.work_date) },
      {
        key: 'leave_time',
        label: t('earlyLeave.colTime'),
        render: (row) => (
          <div className="att-cell-stack">
            <span>{t('earlyLeave.requestedAt', { time: row.leave_time })}</span>
            <span className="att-cell-sub">
              {row.actual_check_out ? t('earlyLeave.actualAt', { time: row.actual_check_out }) : t('earlyLeave.notCheckedOut')}
            </span>
          </div>
        ),
      },
      { key: 'reason', label: t('attendance.colReason'), render: (row) => row.reason || '-' },
      {
        key: 'status',
        label: t('attendance.statusLabel'),
        render: (row) => {
          const key = STATUS_VARIANTS[row.status] ? row.status : 'pending'
          return (
            <div className="att-cell-stack">
              <StatusBadge variant={STATUS_VARIANTS[key]} label={t(`attendance.correctionStatus.${key}`)} />
              {row.approver_comment && <span className="att-cell-sub">{row.approver_comment}</span>}
            </div>
          )
        },
      },
      {
        key: 'actions',
        label: t('attendance.colAction'),
        align: 'right',
        render: (row) =>
          canDecide(row) ? (
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button type="button" className="att-btn att-btn--secondary att-btn--sm" onClick={() => setAction({ type: 'reject', row })}>
                {t('earlyLeave.rejectBtn')}
              </button>
              <button type="button" className="att-btn att-btn--primary att-btn--sm" onClick={() => setAction({ type: 'approve', row })}>
                {t('earlyLeave.approveBtn')}
              </button>
            </div>
          ) : row.status === 'pending' ? (
            <span className="att-cell-sub">{row.employee?.is_own ? t('earlyLeave.ownRequest') : t('earlyLeave.noPermission')}</span>
          ) : (
            '-'
          ),
      },
    ],
    [canDecide, t],
  )

  return (
    <section className="att-card" aria-label={t('earlyLeave.approvalsTitle')}>
      <Toast message={toast} onClose={() => setToast('')} />

      <div className="att-card__header">
        <div>
          <h2 className="att-card__title">{t('earlyLeave.approvalsTitle')}</h2>
          <p className="att-card__desc">{t('earlyLeave.approvalsDesc')}</p>
        </div>
        <select
          className="att-select"
          aria-label={t('earlyLeave.filterAria')}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="pending">{t('attendance.correctionStatus.pending')}</option>
          <option value="approved">{t('attendance.correctionStatus.approved')}</option>
          <option value="rejected">{t('attendance.correctionStatus.rejected')}</option>
          <option value="all">{t('earlyLeave.allStatuses')}</option>
        </select>
      </div>

      {error && <ErrorMessage error={error} onRetry={load} showCode />}

      <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} loading={loading} emptyMessage={t('earlyLeave.approvalsEmpty')} />

      <ConfirmDialog
        open={Boolean(action)}
        title={action?.type === 'approve' ? t('earlyLeave.approveTitle') : t('earlyLeave.rejectTitle')}
        description={
          action
            ? t('earlyLeave.decideDesc', {
                name: action.row.employee?.name || '-',
                date: formatDate(action.row.work_date),
                time: action.row.leave_time,
              })
            : ''
        }
        confirmLabel={action?.type === 'approve' ? t('earlyLeave.approveBtn') : t('earlyLeave.rejectBtn')}
        variant={action?.type === 'approve' ? 'primary' : 'danger'}
        showReason={action?.type === 'approve'}
        requireReason={action?.type === 'reject'}
        reasonLabel={action?.type === 'approve' ? t('earlyLeave.commentLabel') : t('earlyLeave.rejectReasonLabel')}
        loading={saving}
        onConfirm={confirmAction}
        onCancel={() => setAction(null)}
      />
    </section>
  )
}
