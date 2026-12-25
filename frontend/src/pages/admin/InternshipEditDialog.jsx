import { useEffect, useId, useRef, useState } from 'react'
import { normalizeProbationError, updateInternship } from '../../api/probation.js'
import { DateInput, EmployeeAvatar, ErrorMessage, FormField, SelectDropdown } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { calculateInternshipDuration, internshipEndDate } from '../../utils/internshipDuration.js'

/**
 * แก้ช่วงฝึกงานรายคนจากแท็บนักศึกษาฝึกงานในหน้าทดลองงาน (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan IN32)
 * แก้วันเริ่มฝึกงาน วิธีกำหนดวันสิ้นสุด (ตามค่าบริษัท / กำหนดเอง ว่าง = ยังไม่ทราบ) และจำนวนวันแจ้งเตือนรายคน (ว่าง = ใช้ค่าบริษัท)
 * บันทึกที่ PUT /v1/probations/internships/{id} ซึ่งเป็นข้อมูลเดียวกับหน้ารายละเอียดพนักงาน · Backend ตรวจค่าและคำนวณวันสิ้นสุดเอง
 */
export default function InternshipEditDialog({ row, internshipDays, onCancel, onSaved }) {
  if (!row) return null
  return <InternshipEditDialogContent row={row} internshipDays={internshipDays} onCancel={onCancel} onSaved={onSaved} />
}

function InternshipEditDialogContent({ row, internshipDays, onCancel, onSaved }) {
  const { t, lang } = useLang()
  const baseId = useId()
  const titleId = `${baseId}-title`
  const panelRef = useRef(null)
  useBodyScrollLock(true)

  const [startDate, setStartDate] = useState(row.start_date || '')
  const [employmentType, setEmploymentType] = useState(row.employment_type === 'unpaid' ? 'unpaid' : 'paid')
  const [endMode, setEndMode] = useState(row.end_mode === 'custom' ? 'custom' : 'auto')
  const [customEnd, setCustomEnd] = useState(row.custom_end_date || '')
  const [alertDays, setAlertDays] = useState(row.custom_alert_days != null ? String(row.custom_alert_days) : '')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})

  useEffect(() => {
    panelRef.current?.focus()
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !saving) onCancel?.()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [saving, onCancel])

  const custom = endMode === 'custom'
  // ตัวอย่างวันสิ้นสุดแบบตามค่าบริษัท (Backend คำนวณค่าจริงตอนบันทึก) · internshipDays มาจากบริษัทของแถว (company_internship_days)
  const autoEnd = !custom && internshipDays ? internshipEndDate(startDate, internshipDays) : ''
  const endDate = custom ? customEnd : autoEnd
  const duration = startDate && endDate ? calculateInternshipDuration(startDate, endDate, lang) : null

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    setFieldErrors({})
    try {
      const response = await updateInternship(row.id, {
        internship_start_date: startDate,
        internship_end_mode: endMode,
        internship_end_date: customEnd,
        internship_alert_days: alertDays,
        employment_type: employmentType,
        reason,
      })
      onSaved?.(response)
    } catch (err) {
      const normalized = normalizeProbationError(err)
      setError(normalized)
      if (normalized.errors && Object.keys(normalized.errors).length > 0) setFieldErrors(normalized.errors)
    } finally {
      setSaving(false)
    }
  }

  const firstError = (key) => (Array.isArray(fieldErrors[key]) ? fieldErrors[key][0] : fieldErrors[key])

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) onCancel?.()
      }}
    >
      <form
        ref={panelRef}
        tabIndex={-1}
        className="dialog-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={handleSubmit}
      >
        <div className="dialog-panel__head">
          <h2 id={titleId} className="dialog-panel__title">
            {t('probation.internships.editTitle')}
          </h2>
          <button
            type="button"
            className="dialog-panel__close"
            onClick={onCancel}
            disabled={saving}
            aria-label={t('common.close')}
          >
            ×
          </button>
        </div>
        <p className="dialog-panel__description">
          <EmployeeAvatar code={row.employee_code} name={row.full_name_th} size="sm" />
          {t('employees.convert.subject', { code: row.employee_code, name: row.full_name_th || '' })}
        </p>

        <FormField
          label={t('employees.convert.startDate')}
          htmlFor={`${baseId}-start`}
          error={firstError('internship_start_date')}
        >
          <DateInput
            id={`${baseId}-start`}
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
            aria-invalid={Boolean(fieldErrors.internship_start_date)}
          />
        </FormField>

        <FormField
          label={t('probation.internships.employmentTypeLabel')}
          htmlFor={`${baseId}-emp-type`}
          error={firstError('employment_type')}
        >
          <SelectDropdown
            id={`${baseId}-emp-type`}
            className="input-control"
            value={employmentType}
            onChange={(event) => setEmploymentType(event.target.value)}
            disabled={saving}
          >
            <option value="paid">{t('probation.internships.employmentTypePaid')}</option>
            <option value="unpaid">{t('probation.internships.employmentTypeUnpaid')}</option>
          </SelectDropdown>
        </FormField>

        <FormField label={t('employees.internshipEnd.mode')} htmlFor={`${baseId}-mode`} error={firstError('internship_end_mode')}>
          <SelectDropdown id={`${baseId}-mode`} className="input-control" value={endMode} onChange={(event) => setEndMode(event.target.value)}>
            <option value="auto">{t('employees.internshipEnd.modeAuto')}</option>
            <option value="custom">{t('employees.internshipEnd.modeCustom')}</option>
          </SelectDropdown>
        </FormField>

        <FormField
          label={t('employees.createForm.internshipEndDate')}
          htmlFor={`${baseId}-end`}
          error={firstError('internship_end_date')}
          helperText={
            custom
              ? `${t('employees.internshipEnd.customHelperDetail')}${duration ? ` · ${duration.label}` : ''}`
              : `${t('employees.internshipEnd.autoHelper')}${duration ? ` · ${duration.label}` : ''}`
          }
        >
          {custom ? (
            <DateInput
              id={`${baseId}-end`}
              value={customEnd}
              min={startDate || undefined}
              onChange={(event) => setCustomEnd(event.target.value)}
              aria-invalid={Boolean(fieldErrors.internship_end_date)}
            />
          ) : (
            <DateInput id={`${baseId}-end`} value={autoEnd} disabled onChange={() => {}} />
          )}
        </FormField>

        <FormField
          label={t('probation.internships.editAlertDays')}
          htmlFor={`${baseId}-alert`}
          error={firstError('internship_alert_days')}
          helperText={t('probation.internships.editAlertHelper', { days: row.company_alert_days ?? '-' })}
        >
          <input
            id={`${baseId}-alert`}
            type="number"
            min={0}
            max={365}
            className="input-control"
            value={alertDays}
            placeholder={row.company_alert_days != null ? String(row.company_alert_days) : ''}
            onChange={(event) => setAlertDays(event.target.value)}
            aria-invalid={Boolean(fieldErrors.internship_alert_days)}
          />
        </FormField>

        <FormField label={t('common.reason')} htmlFor={`${baseId}-reason`} error={firstError('reason')}>
          <textarea
            id={`${baseId}-reason`}
            className="input-control"
            value={reason}
            maxLength={500}
            placeholder={t('probation.internships.editReasonPlaceholder')}
            onChange={(event) => setReason(event.target.value)}
            disabled={saving}
          />
        </FormField>

        {error && <ErrorMessage error={error} showCode />}

        <div className="dialog-panel__actions">
          <button type="submit" className="btn btn-primary" disabled={saving || !startDate}>
            {saving ? t('common.processing') : t('common.save')}
          </button>
        </div>
      </form>
    </div>
  )
}
