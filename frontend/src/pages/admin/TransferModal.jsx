import { useEffect, useId, useRef, useState } from 'react'
import { listTransferCompanies, normalizeEmployeeError, transferEmployee } from '../../api/employees.js'
import { EmployeeAvatar, ErrorMessage, FormField, InternTag, SelectDropdown, StatusBadge } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'

/**
 * ย้ายพนักงานไปบริษัทอื่น นับอายุงานต่อเนื่อง (ตกลง 17 ธ.ค. 2569 · test-plan TR1–TR5)
 * SA, Admin, HR · Backend ตรวจสิทธิ์ซ้ำ และล้างทีม ตำแหน่ง ปฏิทินวันหยุด ประธานเจ้าหน้าที่บริหารของบริษัทเดิม
 */
export default function TransferModal({ employee, isSuperAdmin, onClose, onTransferred }) {
  if (!employee) return null
  return (
    <TransferModalContent
      key={employee.id}
      employee={employee}
      isSuperAdmin={isSuperAdmin}
      onClose={onClose}
      onTransferred={onTransferred}
    />
  )
}

function TransferModalContent({ employee, isSuperAdmin, onClose, onTransferred }) {
  const { t } = useLang()
  const baseId = useId()
  const titleId = `${baseId}-title`
  const cancelBtnRef = useRef(null)

  useBodyScrollLock(true)

  const [companies, setCompanies] = useState([])
  const [loadError, setLoadError] = useState(null)
  const [companyId, setCompanyId] = useState('')
  const [note, setNote] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [submitError, setSubmitError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const currentCompanyId = employee.company?.id ?? employee.company_id
  const targets = companies.filter((c) => c.id !== currentCompanyId)

  useEffect(() => {
    cancelBtnRef.current?.focus()
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !submitting) onClose?.()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [submitting, onClose])

  useEffect(() => {
    let cancelled = false
    listTransferCompanies()
      .then((res) => {
        if (!cancelled) setCompanies(res?.data || [])
      })
      .catch((err) => {
        if (!cancelled) setLoadError(normalizeEmployeeError(err))
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function handleSubmit(event) {
    event.preventDefault()
    if (!companyId) {
      setFieldErrors({ company_id: t('employees.transferModal.errCompany') })
      return
    }

    setFieldErrors({})
    setSubmitError(null)
    setSubmitting(true)
    try {
      const response = await transferEmployee(employee.id, { company_id: companyId, note })
      onTransferred?.(response)
    } catch (err) {
      const normalized = normalizeEmployeeError(err)
      setSubmitError(normalized)
      if (normalized.errors && Object.keys(normalized.errors).length > 0) setFieldErrors(normalized.errors)
    } finally {
      setSubmitting(false)
    }
  }

  const companyText = (c) => (c.branch ? `${c.name} — ${c.branch}` : c.name)

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose?.()
      }}
    >
      <div
        className="dialog-panel emp-modal-panel emp-modal-panel--narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="emp-modal-head">
          <div>
            <h2 id={titleId} className="emp-modal-title">
              <span>{t('employees.transferModal.title')}</span>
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

        {(submitError || loadError) && (
          <ErrorMessage
            title={t('employees.transferModal.submitError')}
            error={submitError || loadError}
            onDismiss={() => {
              setSubmitError(null)
              setLoadError(null)
            }}
            showCode
          />
        )}

        <form onSubmit={handleSubmit} className="emp-modal-body" noValidate>
          <FormField
            label={t('employees.transferModal.companyLabel')}
            htmlFor={`${baseId}-company`}
            required
            error={fieldErrors.company_id}
          >
            <SelectDropdown
              id={`${baseId}-company`}
              className="input-control"
              value={companyId}
              onChange={(e) => {
                setCompanyId(e.target.value)
                if (fieldErrors.company_id) setFieldErrors({})
              }}
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.company_id)}
            >
              <option value="">{t('employees.transferModal.selectCompany')}</option>
              {targets.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {companyText(c)}
                </option>
              ))}
            </SelectDropdown>
          </FormField>

          <FormField label={t('employees.transferModal.noteLabel')} htmlFor={`${baseId}-note`} error={fieldErrors.note}>
            <textarea
              id={`${baseId}-note`}
              rows={2}
              className="input-control"
              value={note}
              maxLength={500}
              placeholder={t('employees.transferModal.notePlaceholder')}
              onChange={(e) => setNote(e.target.value)}
              disabled={submitting}
            />
          </FormField>

          <div className="info-note">{t('employees.transferModal.keepNote')}</div>
          <div className="emp-warn-note">{t('employees.transferModal.clearNote')}</div>
          {!isSuperAdmin && <div className="emp-warn-note">{t('employees.transferModal.scopeNote')}</div>}

          <div className="emp-modal-foot">
            <span className="mut">{t('employees.transferModal.auditNote')}</span>
            <div className="emp-modal-foot__actions">
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? t('common.processing') : t('employees.transferModal.confirmBtn')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
