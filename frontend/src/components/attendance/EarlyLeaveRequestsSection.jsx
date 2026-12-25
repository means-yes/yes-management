import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useState } from 'react'
import { toMappedError } from '../../api/attendance.js'
import { cancelEarlyLeaveRequest, listMyEarlyLeaveRequests } from '../../api/earlyLeave.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate, formatDateTime } from '../../pages/attendanceFormat.js'
import AttachmentThumb from '../approvals/AttachmentThumb.jsx'
import RequestDetailModal, { RequestDetailSection } from '../approvals/RequestDetailModal.jsx'
import { EarlyLeaveTimeLines } from '../approvals/RequestTimes.jsx'
import { ConfirmDialog, DataTable, ErrorMessage, StatusBadge } from '../common/index.js'
import EarlyLeaveRequestModal from './EarlyLeaveRequestModal.jsx'

// ชื่อสถานะอ่านจาก i18n attendance.correctionStatus.<status> (ชุดสถานะเดียวกับคำขอแก้เวลา)
const STATUS_VARIANTS = { pending: 'warning', approved: 'success', rejected: 'danger' }

/**
 * ส่วน "คำขอออกก่อนเวลา" ในหน้าลงเวลา (16 ธ.ค. 2569) · รายการของตนเอง ยื่นใหม่ แก้ไข และยกเลิกคำขอที่ยังรออนุมัติ
 * onNotify(message) / onError(error): ให้หน้าที่ใช้แสดง Toast เดียวกับส่วนอื่น
 */
const EarlyLeaveRequestsSection = forwardRef(function EarlyLeaveRequestsSection(
  { defaultDate, workOutTime, onNotify, onError, onPendingCountChange, className = '' },
  ref,
) {
  const { t } = useLang()
  const [rows, setRows] = useState([])
  const [pendingCount, setPendingCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  // request: คำขอเดิมที่กำลังแก้ (25 ธ.ค. 2569) · null = ยื่นใหม่
  const [modal, setModal] = useState({ open: false, request: null, key: 0 })
  const [detailTarget, setDetailTarget] = useState(null)
  const [cancelTarget, setCancelTarget] = useState(null)
  const [canceling, setCanceling] = useState(false)

  const openModal = useCallback((request = null) => {
    setModal((prev) => ({ open: true, request, key: prev.key + 1 }))
  }, [])

  // ต้องคงตัวเดิมทุก render ไม่ให้ฟอร์มที่เปิดอยู่ย้าย focus เมื่อ Toast ขึ้นหรือหายไป
  const closeModal = useCallback(() => {
    setModal((prev) => ({ ...prev, open: false }))
  }, [])

  useImperativeHandle(ref, () => ({ openModal: () => openModal() }))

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
    onNotify?.(t(modal.request ? 'requestEdit.savedSuccess' : 'earlyLeave.submittedSuccess'))
    load()
  }, [load, modal.request, onNotify, t])

  // คำขอถูกพิจารณาไปแล้วระหว่างที่เปิดฟอร์ม แก้ต่อไม่ได้ จึงปิดฟอร์มและโหลดสถานะล่าสุด
  const handleSubmitError = useCallback(
    (err) => {
      onError?.(err)
      if (err.code === 'REQUEST_NOT_EDITABLE') {
        closeModal()
        load()
      }
    },
    [closeModal, load, onError],
  )

  const handleConfirmCancel = useCallback(async () => {
    if (!cancelTarget) return
    setCanceling(true)
    try {
      await cancelEarlyLeaveRequest(cancelTarget.id)
      setCancelTarget(null)
      onNotify?.(t('earlyLeave.cancelledSuccess'))
      await load()
    } catch (err) {
      onError?.(err)
      setCancelTarget(null)
    } finally {
      setCanceling(false)
    }
  }, [cancelTarget, load, onError, onNotify, t])

  const closeDetail = useCallback(() => setDetailTarget(null), [])

  const renderStatus = useCallback(
    (row) => {
      const key = STATUS_VARIANTS[row.status] ? row.status : 'pending'
      return <StatusBadge variant={STATUS_VARIANTS[key]} label={t(`attendance.correctionStatus.${key}`)} />
    },
    [t],
  )

  // รายการและหน้าต่างรายละเอียดใช้รูปแบบเดียวกับหน้ารออนุมัติของผู้ดูแล (ผู้ใช้สั่ง 25 ธ.ค. 2569)
  const columns = useMemo(
    () => [
      {
        key: 'work_date',
        label: t('earlyLeave.colDate'),
        render: (row) => <strong className="apr-summary__date">{formatDate(row.work_date)}</strong>,
      },
      {
        key: 'leave_time',
        label: t('earlyLeave.colTime'),
        render: (row) => (
          <div className="apr-summary">
            <EarlyLeaveTimeLines leaveTime={row.leave_time} actualCheckOut={row.actual_check_out} />
          </div>
        ),
      },
      { key: 'reason', label: t('attendance.colReason'), className: 'att-col-hide-mobile', render: (row) => row.reason || '-' },
      {
        key: 'status',
        label: t('attendance.statusLabel'),
        render: renderStatus,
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
              className="att-btn att-btn--secondary att-btn--sm"
              onClick={() => setDetailTarget(row)}
            >
              {t('attendance.viewMoreBtn')}
            </button>
          </div>
        ),
      },
    ],
    [renderStatus, t],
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
          onClick={() => openModal()}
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
        request={modal.request}
        defaultDate={defaultDate}
        workOutTime={workOutTime}
        onClose={closeModal}
        onSubmitted={handleSubmitted}
        onError={handleSubmitError}
      />

      {detailTarget && (
        <RequestDetailModal
          title={t('earlyLeave.detailTitle')}
          submittedText={t('approvals.submittedOn', { date: formatDateTime(detailTarget.created_at) })}
          editedAt={detailTarget.edited_at}
          statusBadge={renderStatus(detailTarget)}
          tone="early"
          typeLabel={t('approvals.requestTypeLabel')}
          typeName={t('approvals.types.early_leave')}
          facts={[
            { key: 'date', label: t('earlyLeave.dateLabel'), value: <strong>{formatDate(detailTarget.work_date)}</strong> },
            { key: 'time', label: t('earlyLeave.timeLabel'), value: <strong>{detailTarget.leave_time}</strong> },
            { key: 'actual', label: t('approvals.checkOutLabel'), value: detailTarget.actual_check_out || t('earlyLeave.notCheckedOut') },
          ]}
          onClose={closeDetail}
          actions={
            detailTarget.can_edit || detailTarget.status === 'pending' ? (
              <>
                {detailTarget.status === 'pending' && (
                  <button
                    type="button"
                    className="btn btn-danger apr-touch-btn"
                    onClick={() => {
                      closeDetail()
                      setCancelTarget(detailTarget)
                    }}
                  >
                    {t('attendance.cancelRequestBtn')}
                  </button>
                )}
                {detailTarget.can_edit && (
                  <button
                    type="button"
                    className="btn btn-secondary apr-touch-btn"
                    onClick={() => {
                      closeDetail()
                      openModal(detailTarget)
                    }}
                  >
                    {t('requestEdit.editBtn')}
                  </button>
                )}
              </>
            ) : null
          }
        >
          <RequestDetailSection title={t('approvals.attachments')}>
            {detailTarget.attachments?.length > 0 ? (
              <div className="apr-leave-section__files">
                {detailTarget.attachments.map((a) => (
                  <AttachmentThumb key={a.id} attachment={a} basePath="/v1/me" onError={onError} />
                ))}
              </div>
            ) : (
              <span className="att-cell__sub">{t('approvals.noAttachments')}</span>
            )}
          </RequestDetailSection>
          <RequestDetailSection title={t('attendance.colReason')}>
            <p className="apr-leave-section__text">{detailTarget.reason || '-'}</p>
          </RequestDetailSection>
          {detailTarget.approver_comment && (
            <RequestDetailSection title={t('attendance.colApproverComment')}>
              <p className="apr-leave-section__text">{detailTarget.approver_comment}</p>
            </RequestDetailSection>
          )}
        </RequestDetailModal>
      )}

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
