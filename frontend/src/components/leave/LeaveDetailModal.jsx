import { formatDays } from '../../api/leaveQuota.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDateTime } from '../../pages/attendanceFormat.js'
import AttachmentThumb from '../approvals/AttachmentThumb.jsx'
import RequestDetailModal, { RequestDetailSection } from '../approvals/RequestDetailModal.jsx'
import { StatusBadge } from '../common/index.js'
import { leaveDateRange, leavePeriodText, leaveStatusLabel, leaveStatusVariant } from './leaveDisplay.js'

/**
 * หน้าต่างรายละเอียดใบลาของตนเอง (25 ธ.ค. 2569) · รูปแบบเดียวกับหน้ารออนุมัติของผู้ดูแล
 * canEdit: แก้เหตุผลหรือแนบไฟล์ได้
 * ปุ่มยกเลิกคำขออยู่ที่หน้าต่างนี้ที่เดียว ไม่แสดงในตาราง (ผู้ใช้สั่ง 25 ธ.ค. 2569)
 * onError(error): เปิดไฟล์แนบไม่สำเร็จ ให้หน้าที่ใช้แสดง pop up
 */
export default function LeaveDetailModal({ leave, canEdit, canCancel, onClose, onEdit, onCancel, onError }) {
  const { t } = useLang()
  if (!leave) return null

  const attachments = leave.attachments ?? []
  const facts = [
    { key: 'dates', label: t('approvals.leaveDatesLabel'), value: <strong>{leaveDateRange(leave)}</strong> },
    { key: 'period', label: t('approvals.leavePeriodLabel'), value: leavePeriodText(leave, t) },
    {
      key: 'days',
      label: t('approvals.leaveDaysLabel'),
      value: (
        <>
          <strong>{t('leave.page.daysUnit', { days: formatDays(leave.total_days) })}</strong>
          {Number(leave.unpaid_days) > 0 &&
            ` · ${t('leave.page.unpaidDaysNote', { days: formatDays(leave.unpaid_days) })}`}
        </>
      ),
    },
  ]

  return (
    <RequestDetailModal
      title={t('leave.page.detailTitle')}
      submittedText={t('approvals.submittedOn', { date: formatDateTime(leave.created_at) })}
      editedAt={leave.edited_at}
      statusBadge={<StatusBadge variant={leaveStatusVariant(leave.status)} label={leaveStatusLabel(leave.status, t)} />}
      tone="leave"
      typeLabel={t('approvals.leaveTypeLabel')}
      typeName={leave.leave_type_name}
      facts={facts}
      onClose={onClose}
      actions={
        canEdit || canCancel ? (
          <>
            {canCancel && (
              <button type="button" className="btn btn-danger apr-touch-btn" onClick={() => onCancel(leave)}>
                {t('attendance.cancelRequestBtn')}
              </button>
            )}
            {canEdit && (
              <button type="button" className="btn btn-secondary apr-touch-btn" onClick={() => onEdit(leave)}>
                {t('requestEdit.editBtn')}
              </button>
            )}
          </>
        ) : null
      }
    >
      <RequestDetailSection title={t('approvals.attachments')}>
        {attachments.length === 0 ? (
          <span className="att-cell__sub">{t('approvals.noAttachments')}</span>
        ) : (
          <div className="apr-leave-section__files">
            {attachments.map((a) => (
              <AttachmentThumb key={a.id} attachment={a} basePath="/v1/me" onError={onError} />
            ))}
          </div>
        )}
      </RequestDetailSection>

      <RequestDetailSection title={t('leave.page.colReason')}>
        <p className="apr-leave-section__text">{leave.reason || '-'}</p>
        {leave.period_change_reason && (
          <p className="apr-leave-section__text">
            {t('leave.page.periodChangeReasonPrefix')}
            {leave.period_change_reason}
          </p>
        )}
      </RequestDetailSection>

      {leave.ceo_comment && (
        <RequestDetailSection title={t('attendance.colApproverComment')}>
          <p className="apr-leave-section__text">{leave.ceo_comment}</p>
        </RequestDetailSection>
      )}
    </RequestDetailModal>
  )
}
