import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useState } from 'react'
import { toMappedError } from '../../api/attendance.js'
import { cancelEarlyLeaveRequest, listMyEarlyLeaveRequests } from '../../api/earlyLeave.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { ConfirmDialog, DataTable, ErrorMessage, FormModal, StatusBadge } from '../common/index.js'
import EarlyLeaveRequestModal from './EarlyLeaveRequestModal.jsx'

// ชื่อสถานะอ่านจาก i18n attendance.correctionStatus.<status> (ชุดสถานะเดียวกับคำขอแก้เวลา)
const STATUS_VARIANTS = { pending: 'warning', approved: 'success', rejected: 'danger' }

/**
 * ส่วน "คำขอออกก่อนเวลา" ในหน้าลงเวลา (16 ธ.ค. 2569) · รายการของตนเอง ยื่นใหม่ และยกเลิกคำขอที่ยังรออนุมัติ
 * onNotify(message): ให้หน้าที่ใช้แสดง Toast เดียวกับส่วนอื่น
 */
const EarlyLeaveRequestsSection = forwardRef(function EarlyLeaveRequestsSection(
  { defaultDate, workOutTime, onNotify, onPendingCountChange, className = '' },
  ref,
) {
  const { t } = useLang()
  const [rows, setRows] = useState([])
  const [pendingCount, setPendingCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [modal, setModal] = useState({ open: false, key: 0 })
  const [detailTarget, setDetailTarget] = useState(null)
  const [cancelTarget, setCancelTarget] = useState(null)
  const [canceling, setCanceling] = useState(false)

  useImperativeHandle(ref, () => ({
    openModal: () => setModal((prev) => ({ open: true, key: prev.key + 1 })),
  }))

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await listMyEarlyLeaveRequests()
      const nextCount = res?.meta?.pending_count ?? 0
      setRows(res?.data || [])
      setPendingCount(nextCount)
      onPendingCountChange?.(nextCount)
    } catch (err) {
      setError(toMappedError(err))
    } finally {
      setLoading(false)
    }
  }, [onPendingCountChange])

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
      { key: 'reason', label: t('attendance.colReason'), className: 'att-col-hide-mobile', render: (row) => row.reason || '-' },
      {
        key: 'status',
        label: t('attendance.statusLabel'),
        render: (row) => {
          const key = STATUS_VARIANTS[row.status] ? row.status : 'pending'
          return <StatusBadge variant={STATUS_VARIANTS[key]} label={t(`attendance.correctionStatus.${key}`)} />
        },
      },
      { key: 'approver_comment', label: t('attendance.colApproverComment'), className: 'att-col-hide-mobile', render: (row) => row.approver_comment || '-' },
      {
        key: 'actions',
        label: t('attendance.colAction'),
        align: 'right',
        render: (row) => (
          <div className="att-row-actions">
            <button
              type="button"
              className="att-btn att-btn--secondary att-btn--sm att-btn-mobile-only"
              onClick={() => setDetailTarget(row)}
            >
              {t('attendance.viewMoreBtn')}
            </button>
            {row.status === 'pending' && (
              <button type="button" className="att-btn att-btn--danger att-btn--sm" onClick={() => setCancelTarget(row)}>
                {t('attendance.cancelRequestBtn')}
              </button>
            )}
            {row.status !== 'pending' && <span className="att-col-hide-mobile">-</span>}
          </div>
        ),
      },
    ],
    [t],
  )

  return (
    <section id="early-leave" className={`att-card ${className}`.trim()} aria-label={t('earlyLeave.sectionTitle')}>
      <div className="att-card__header att-req-desktop-head">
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

      <DataTable
        columns={columns}
        rows={rows}
        loading={loading}
        emptyMessage={t('earlyLeave.empty')}
        mobileStack
      />

      <EarlyLeaveRequestModal
        key={modal.key}
        open={modal.open}
        defaultDate={defaultDate}
        workOutTime={workOutTime}
        onClose={() => setModal((prev) => ({ ...prev, open: false }))}
        onSubmitted={handleSubmitted}
      />

      <FormModal
        open={Boolean(detailTarget)}
        title={t('earlyLeave.detailTitle')}
        size="sm"
        onClose={() => setDetailTarget(null)}
      >
        {detailTarget && (
          <>
            <dl className="att-detail-list">
              <div className="att-detail-row">
                <dt>{t('earlyLeave.colDate')}</dt>
                <dd>{formatDate(detailTarget.work_date)}</dd>
              </div>
              <div className="att-detail-row">
                <dt>{t('earlyLeave.colTime')}</dt>
                <dd>
                  <div className="att-cell-stack">
                    <span>{t('earlyLeave.requestedAt', { time: detailTarget.leave_time })}</span>
                    <span className="att-cell-sub">
                      {detailTarget.actual_check_out
                        ? t('earlyLeave.actualAt', { time: detailTarget.actual_check_out })
                        : t('earlyLeave.notCheckedOut')}
                    </span>
                  </div>
                </dd>
              </div>
              <div className="att-detail-row">
                <dt>{t('attendance.colReason')}</dt>
                <dd>{detailTarget.reason || '-'}</dd>
              </div>
              <div className="att-detail-row">
                <dt>{t('attendance.statusLabel')}</dt>
                <dd>
                  <StatusBadge
                    variant={STATUS_VARIANTS[detailTarget.status] || 'warning'}
                    label={t(`attendance.correctionStatus.${STATUS_VARIANTS[detailTarget.status] ? detailTarget.status : 'pending'}`)}
                  />
                </dd>
              </div>
              <div className="att-detail-row">
                <dt>{t('attendance.colApproverComment')}</dt>
                <dd>{detailTarget.approver_comment || '-'}</dd>
              </div>
            </dl>

            <div className="dialog-panel__actions">
              {detailTarget.status === 'pending' && (
                <button
                  type="button"
                  className="att-btn att-btn--danger att-btn--sm"
                  onClick={() => {
                    const target = detailTarget
                    setDetailTarget(null)
                    setCancelTarget(target)
                  }}
                >
                  {t('attendance.cancelRequestBtn')}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDetailTarget(null)}
              >
                {t('common.close')}
              </button>
            </div>
          </>
        )}
      </FormModal>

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
})

export default EarlyLeaveRequestsSection
