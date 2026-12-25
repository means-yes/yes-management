import { useId, useState } from 'react'
import { editLeaveReason, editLeaveRequest, mapLeaveError, uploadLeaveMedicalCert } from '../../api/leaves.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { FormField, FormModal } from '../common/index.js'
import { LEAVE_FILE_ACCEPT, leaveFileError } from './leaveFile.js'
import './leave-quota.css'

/**
 * แก้ไขใบลาและแนบไฟล์ในหน้าต่างเดียว (25 ธ.ค. 2569) · ประเภท วันที่ และช่วงเวลาแก้ไม่ได้
 * - ก่อนอนุมัติขั้นแรก (can_edit): แก้เหตุผล และเพิ่มหรือเปลี่ยนไฟล์
 * - ผู้อนุมัติขอเหตุผลเพิ่ม (needsReason): ตอบเหตุผล และแนบไฟล์เมื่อ can_attach
 * - แนบได้อย่างเดียว เช่น ลาป่วยที่อนุมัติแล้ว: เหตุผลอ่านได้อย่างเดียว
 * ผู้เรียกต้องใส่ key เป็น id ของใบลา เพื่อให้ฟอร์มเริ่มจากค่าของใบนั้น
 * onClose(changed): changed = true เมื่อแนบไฟล์สำเร็จแล้วแต่ยังส่งเหตุผลไม่สำเร็จ ต้องโหลดรายการใหม่
 * onSaved(message) · onError(mappedError): ให้หน้าที่ใช้แสดง pop up
 */
export default function EditLeaveRequestModal({ leave, needsReason, remainingEdits, onClose, onSaved, onError }) {
  const { t } = useLang()
  const reasonId = useId()
  const fileId = useId()

  const [reason, setReason] = useState(leave.reason || '')
  const [file, setFile] = useState(null)
  const [uploadedName, setUploadedName] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)

  const canEditReason = leave.can_edit || needsReason
  const canChangeFile = leave.can_edit || (leave.can_attach && !uploadedName)
  const currentFile = uploadedName || leave.attachments?.[0]?.name
  const canSubmit = !submitting && (canEditReason ? Boolean(reason.trim()) : Boolean(file))

  function handleFileChange(event) {
    const selected = event.target.files?.[0] || null
    const err = leaveFileError(selected, t)
    if (err) event.target.value = ''
    setFile(err ? null : selected)
    setFieldErrors((prev) => ({ ...prev, medical_cert: err }))
  }

  async function save() {
    if (leave.can_edit) return editLeaveRequest(leave.id, { reason, file })
    // แนบไฟล์ก่อนส่งเหตุผล เพราะเมื่อส่งเหตุผลแล้วใช้สิทธิ์ตอบซ้ำไม่ได้
    let res = null
    if (file) {
      res = await uploadLeaveMedicalCert(leave.id, file)
      setUploadedName(file.name)
      setFile(null)
    }
    return needsReason ? editLeaveReason(leave.id, { reason }) : res
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!canSubmit) return
    setSubmitting(true)
    setFieldErrors({})
    try {
      const res = await save()
      onSaved(res?.message || t('requestEdit.savedSuccess'))
    } catch (err) {
      const mapped = mapLeaveError(err)
      if (mapped.errors.reason || mapped.errors.medical_cert) setFieldErrors(mapped.errors)
      else onError(mapped)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <FormModal
      open
      title={t('leave.editRequest.title')}
      size="sm"
      busy={submitting}
      onClose={() => onClose(Boolean(uploadedName))}
    >
      <form onSubmit={handleSubmit} noValidate>
        {needsReason && leave.ceo_comment && (
          <div className="lq-banner lq-banner--warning" role="note">
            <strong>{t('leave.editReason.reviewerComment')}</strong> {leave.ceo_comment}
          </div>
        )}

        <FormField
          label={t('leave.editRequest.reasonLabel')}
          htmlFor={reasonId}
          required={canEditReason}
          helperText={needsReason ? t('leave.editReason.remaining', { count: remainingEdits }) : undefined}
          error={fieldErrors.reason}
        >
          <textarea
            id={reasonId}
            className="input-control lq-textarea"
            rows={4}
            value={reason}
            disabled={submitting || !canEditReason}
            onChange={(e) => setReason(e.target.value)}
          />
        </FormField>

        {(canChangeFile || currentFile) && (
          <FormField
            label={canEditReason && canChangeFile ? t('leave.editRequest.fileLabel') : t('approvals.attachments')}
            htmlFor={canChangeFile ? fileId : undefined}
            required={!canEditReason}
            helperText={
              canChangeFile
                ? t(currentFile ? 'leave.editRequest.fileReplaceHint' : 'leave.editRequest.fileHint')
                : undefined
            }
            error={fieldErrors.medical_cert}
          >
            {currentFile && (
              <p className="form-field__helper">{t('requestEdit.currentFile', { name: currentFile })}</p>
            )}
            {canChangeFile && (
              <input
                id={fileId}
                type="file"
                accept={LEAVE_FILE_ACCEPT}
                className="input-control lq-file-input"
                disabled={submitting}
                onChange={handleFileChange}
              />
            )}
          </FormField>
        )}

        <div className="dialog-panel__actions">
          <button type="submit" className="btn btn-primary" disabled={!canSubmit}>
            {submitting ? t('requestEdit.saving') : t('requestEdit.save')}
          </button>
        </div>
      </form>
    </FormModal>
  )
}
