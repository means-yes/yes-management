import { useCallback, useEffect, useMemo, useState } from 'react'
import { toMappedError } from '../../api/attendance.js'
import { cancelEarlyLeaveRequest, listMyEarlyLeaveRequests } from '../../api/earlyLeave.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { ConfirmDialog, DataTable, ErrorMessage, StatusBadge } from '../common/index.js'
import EarlyLeaveRequestModal from './EarlyLeaveRequestModal.jsx'

// ชื่อสถานะอ่านจาก i18n attendance.correctionStatus.<status> (ชุดสถานะเดียวกับคำขอแก้เวลา)
const STATUS_VARIANTS = { pending: 'warning', approved: 'success', rejected: 'danger' }

/**
 * ส่วน "คำขอออกก่อนเวลา" ในหน้าลงเวลา (16 ธ.ค. 2569) · รายการของตนเอง ยื่นใหม่ และยกเลิกคำขอที่ยังรออนุมัติ
 * onNotify(message): ให้หน้าที่ใช้แสดง Toast เดียวกับส่วนอื่น
 */
export default function EarlyLeaveRequestsSection({ defaultDate, workOutTime, onNotify }) {
  const { t } = useLang()
  const [rows, setRows] = useState([])
  const [pendingCount, setPendingCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [modal, setModal] = useState({ open: false, key: 0 })
  const [cancelTarget, setCancelTarget] = useState(null)
  const [canceling, setCanceling] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await listMyEarlyLeaveRequests()
      setRows(res?.data || [])
      setPendingCount(res?.meta?.pending_count ?? 0)
    } catch (err) {
      setError(toMappedError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) load()
    })
    return () => {
      cancelled = true
    }
  }, [load])

  const handleSubmitted = useCallback(() => {
    onNotify?.(t('earlyLeave.submittedSuccess'))
    load()
  }, [load, onNotify, t])

  const handleConfirmCancel = useCallback(async () => {
    if (!cancelTarget) return
    setCanceling(true)
    setError(null)
    try {
      await cancelEarlyLeaveRequest(cancelTarget.id)
      setCancelTarget(null)
      onNotify?.(t('earlyLeave.cancelledSuccess'))
      await load()
    } catch (err) {
      setError(toMappedError(err))
      setCancelTarget(null)
    } finally {
      setCanceling(false)
    }
  }, [cancelTarget, load, onNotify, t])

  const columns = useMemo(
    () => [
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
          return <StatusBadge variant={STATUS_VARIANTS[key]} label={t(`attendance.correctionStatus.${key}`)} />
        },
      },
      { key: 'approver_comment', label: t('attendance.colApproverComment'), render: (row) => row.approver_comment || '-' },
      {
        key: 'actions',
        label: t('attendance.colAction'),
        align: 'right',
        render: (row) =>
          row.status === 'pending' ? (
            <button type="button" className="att-btn att-btn--danger att-btn--sm" onClick={() => setCancelTarget(row)}>
              {t('attendance.cancelRequestBtn')}
            </button>
          ) : (
            '-'
          ),
      },
    ],
    [t],
  )

  return (
    <section className="att-card" aria-label={t('earlyLeave.sectionTitle')}>
      <div className="att-card__header">
        <div>
          <h2 className="att-card__title">
            {t('earlyLeave.sectionTitle')}
            {pendingCount > 0 && (
              <span className="att-tab__badge" style={{ marginLeft: '8px' }}>
                {t('attendance.pendingBadge', { count: pendingCount })}
              </span>
            )}
          </h2>
          <p className="att-card__desc">{t('earlyLeave.sectionDesc')}</p>
        </div>
        <button
          type="button"
          className="att-btn att-btn--primary"
          onClick={() => setModal((prev) => ({ open: true, key: prev.key + 1 }))}
        >
          {t('earlyLeave.requestBtn')}
        </button>
      </div>

      {error && <ErrorMessage error={error} onRetry={load} showCode />}

      <DataTable columns={columns} rows={rows} loading={loading} emptyMessage={t('earlyLeave.empty')} />

      <EarlyLeaveRequestModal
        key={modal.key}
        open={modal.open}
        defaultDate={defaultDate}
        workOutTime={workOutTime}
        onClose={() => setModal((prev) => ({ ...prev, open: false }))}
        onSubmitted={handleSubmitted}
      />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={t('earlyLeave.cancelTitle')}
        description={cancelTarget ? t('earlyLeave.cancelDesc', { date: formatDate(cancelTarget.work_date) }) : ''}
        confirmLabel={t('attendance.cancelConfirm')}
        cancelLabel={t('attendance.cancelKeep')}
        variant="danger"
        loading={canceling}
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancelTarget(null)}
      />
    </section>
  )
}
