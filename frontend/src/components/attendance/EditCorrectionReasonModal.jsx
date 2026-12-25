import { useId, useState } from 'react'
import { editTimeCorrectionReason, toMappedError } from '../../api/attendance.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { FormField, FormModal } from '../common/index.js'

/**
 * ชี้แจงเหตุผลเพิ่มของคำขอแก้เวลาเมื่อผู้อนุมัติขอเหตุผลเพิ่ม (status === 'need_reason' · 24 ธ.ค. 2569)
 * onError(error): ให้หน้าที่ใช้แสดง Toast (25 ธ.ค. 2569)
 */
export default function EditCorrectionReasonModal({ correction, onClose, onSaved, onError }) {
  if (!correction) return null
  return (
    <EditCorrectionReasonForm key={correction.id} correction={correction} onClose={onClose} onSaved={onSaved} onError={onError} />
  )
}

function EditCorrectionReasonForm({ correction, onClose, onSaved, onError }) {
  const { t } = useLang()
  const reasonId = useId()
  const [reason, setReason] = useState(correction.reason_detail || '')
  const [submitting, setSubmitting] = useState(false)
  const [reasonError, setReasonError] = useState(null)

  async function handleSubmit(event) {
    event.preventDefault()
    if (!reason.trim() || submitting) return
    setSubmitting(true)
    setReasonError(null)
    try {
      await editTimeCorrectionReason(correction, reason)
      onSaved?.()
    } catch (err) {
      const mapped = toMappedError(err)
      setReasonError(mapped.errors.reason ?? null)
      onError?.(mapped)
      setSubmitting(false)
    }
  }

  return (
    <FormModal open title={t('timeCorrection.editReasonTitle')} size="sm" busy={submitting} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <dl className="att-detail-list">
          <div className="att-detail-row">
            <dt>{t('attendance.colReqDate')}</dt>
            <dd>{formatDate(correction.work_date)}</dd>
          </div>
          <div className="att-detail-row">
            <dt>{t('attendance.colApproverComment')}</dt>
            <dd>{correction.approver_comment || '-'}</dd>
          </div>
        </dl>
        <FormField label={t('timeCorrection.detailLabel')} htmlFor={reasonId} required error={reasonError}>
          <textarea
            id={reasonId}
            className="att-textarea"
            value={reason}
            disabled={submitting}
            placeholder={t('timeCorrection.detailPlaceholder')}
            onChange={(e) => setReason(e.target.value)}
          />
        </FormField>
        <div className="dialog-panel__actions">
          <button type="submit" className="att-btn att-btn--primary" disabled={submitting || !reason.trim()}>
            {submitting ? t('leave.editReason.saving') : t('leave.editReason.submit')}
          </button>
        </div>
      </form>
    </FormModal>
  )
}
