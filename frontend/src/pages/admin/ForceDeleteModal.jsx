import { useEffect, useId, useRef, useState } from 'react'
import { forceDeleteEmployee, normalizeEmployeeError } from '../../api/employees.js'
import { EmployeeAvatar, ErrorMessage, FormField, InternTag, StatusBadge } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'

/**
 * ลบพนักงานถาวร (Feature 3 · Super admin เท่านั้น)
 * ต้องพิมพ์รหัสพนักงานให้ตรงก่อนปุ่มลบจะกดได้ เพราะการลบย้อนกลับไม่ได้ Backend ตรวจซ้ำอีกชั้น
 */
export default function ForceDeleteModal({ employee, onClose, onDeleted }) {
  if (!employee) return null
  return <ForceDeleteModalContent key={employee.id} employee={employee} onClose={onClose} onDeleted={onDeleted} />
}

function ForceDeleteModalContent({ employee, onClose, onDeleted }) {
  const { t } = useLang()
  const baseId = useId()
  const titleId = `${baseId}-title`
  const cancelBtnRef = useRef(null)

  useBodyScrollLock(true)

  const [confirmCode, setConfirmCode] = useState('')
  const [reason, setReason] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [submitError, setSubmitError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const codeMatches = confirmCode.trim() === employee.employee_code

  useEffect(() => {
    cancelBtnRef.current?.focus()
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !submitting) onClose?.()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [submitting, onClose])

  async function handleSubmit(event) {
    event.preventDefault()
    if (!codeMatches) {
      setFieldErrors({ confirm_code: t('employees.forceDeleteModal.errCode') })
      return
    }

    setFieldErrors({})
    setSubmitError(null)
    setSubmitting(true)
    try {
      const response = await forceDeleteEmployee(employee.id, { confirm_code: confirmCode.trim(), reason })
      onDeleted?.(response, employee)
    } catch (err) {
      const normalized = normalizeEmployeeError(err)
      setSubmitError(normalized)
      if (normalized.errors && Object.keys(normalized.errors).length > 0) setFieldErrors(normalized.errors)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose?.()
      }}
    >
      <div className="dialog-panel emp-modal-panel emp-modal-panel--narrow" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="emp-modal-head">
          <div>
            <h2 id={titleId} className="emp-modal-title">
              <span>{t('employees.forceDeleteModal.title')}</span>
              <StatusBadge variant="neutral" label={employee.employee_code} showDot={false} />
            </h2>
            <p className="emp-modal-sub">
              <EmployeeAvatar code={employee.employee_code} name={employee.full_name_th} size="sm" />
              {employee.full_name_th || '-'} · {employee.company?.name || '-'} · {employee.team?.name || '-'}
              <InternTag code={employee.employee_code} />
            </p>
          </div>
          <button
            ref={cancelBtnRef}
            type="button"
            className="dialog-panel__close"
            onClick={onClose}
            disabled={submitting}
            aria-label={t('common.cancel')}
            title={t('common.cancel')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {submitError && (
          <ErrorMessage
            title={t('employees.forceDeleteModal.submitError')}
            error={submitError}
            onDismiss={() => setSubmitError(null)}
            showCode
          />
        )}

        <div className="emp-warn-note" role="alert">
          <strong>{t('employees.forceDeleteModal.warning')}</strong>
          <span>{t('employees.forceDeleteModal.keepNote', { code: employee.employee_code })}</span>
        </div>

        <form onSubmit={handleSubmit} className="emp-modal-body" noValidate>
          <div className="info-note">{t('employees.forceDeleteModal.resignHint')}</div>

          <FormField
            label={t('employees.forceDeleteModal.codeLabel', { code: employee.employee_code })}
            htmlFor={`${baseId}-code`}
            required
            error={fieldErrors.confirm_code}
          >
            <input
              id={`${baseId}-code`}
              className="input-control mono"
              value={confirmCode}
              onChange={(e) => {
                setConfirmCode(e.target.value)
                if (fieldErrors.confirm_code) setFieldErrors((prev) => ({ ...prev, confirm_code: undefined }))
              }}
              autoComplete="off"
              placeholder={employee.employee_code}
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.confirm_code)}
            />
          </FormField>

          <FormField label={t('employees.forceDeleteModal.reasonLabel')} htmlFor={`${baseId}-reason`} error={fieldErrors.reason}>
            <textarea
              id={`${baseId}-reason`}
              className="input-control"
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('employees.forceDeleteModal.reasonPlaceholder')}
              disabled={submitting}
            />
          </FormField>

          <div className="emp-modal-foot">
            <span className="mut">{t('employees.forceDeleteModal.auditNote')}</span>
            <div className="emp-modal-foot__actions">
              <button type="submit" className="btn btn-danger-solid" disabled={submitting || !codeMatches}>
                {submitting ? t('common.processing') : t('employees.forceDeleteModal.confirmBtn')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
