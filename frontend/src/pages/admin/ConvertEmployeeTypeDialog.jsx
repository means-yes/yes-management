import { useEffect, useId, useRef, useState } from 'react'
import { convertEmployeeType, normalizeEmployeeError } from '../../api/employees.js'
import { DateInput, ErrorMessage, FormField, SelectDropdown } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { calculateInternshipDuration, internshipEndDate } from '../../utils/internshipDuration.js'

const todayInBangkok = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })

/**
 * แปลงพนักงานเดิมเป็นนักศึกษาฝึกงาน หรือแปลงกลับเป็นพนักงานประจำ (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN11–IN14)
 * แปลงเป็นนักศึกษาฝึกงาน: วันเริ่มฝึกงานนับจากวันที่แปลง (ค่าเริ่มต้นวันนี้) วันสิ้นสุดคำนวณอัตโนมัติจากจำนวนวันฝึกงานของบริษัท
 * Backend เปลี่ยน role ของบัญชี (Employee ↔ Intern) พร้อมกัน และตรวจเงื่อนไข (role อื่น หัวหน้าทีม ใบลาค้าง) แล้วส่งข้อความกลับมา
 */
export default function ConvertEmployeeTypeDialog({
  open,
  employee,
  companySettings,
  regularTypeOptions,
  optionText,
  onCancel,
  onConverted,
}) {
  if (!open || !employee) return null
  return (
    <ConvertEmployeeTypeDialogContent
      employee={employee}
      companySettings={companySettings}
      regularTypeOptions={regularTypeOptions}
      optionText={optionText}
      onCancel={onCancel}
      onConverted={onConverted}
    />
  )
}

function ConvertEmployeeTypeDialogContent({ employee, companySettings, regularTypeOptions, optionText, onCancel, onConverted }) {
  const { t, lang } = useLang()
  const baseId = useId()
  const titleId = `${baseId}-title`
  const panelRef = useRef(null)
  const toIntern = !employee.employment?.is_intern

  const [startDate, setStartDate] = useState(todayInBangkok)
  const [employmentType, setEmploymentType] = useState('unpaid')
  const [employeeType, setEmployeeType] = useState(regularTypeOptions[0] || '')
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

  const days = companySettings?.internship_days
  const endDate = toIntern ? internshipEndDate(startDate, days) : ''
  const duration = endDate ? calculateInternshipDuration(startDate, endDate, lang) : null
  const missingDays = toIntern && companySettings && days == null

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    setFieldErrors({})
    try {
      const response = await convertEmployeeType(
        employee.id,
        toIntern
          ? { to: 'intern', internship_start_date: startDate, employment_type: employmentType, reason }
          : { to: 'regular', employee_type: employeeType, reason },
      )
      onConverted?.(response)
    } catch (err) {
      const normalized = normalizeEmployeeError(err)
      setError(normalized)
      if (normalized.errors && Object.keys(normalized.errors).length > 0) setFieldErrors(normalized.errors)
    } finally {
      setSaving(false)
    }
  }

  const warnings = toIntern
    ? ['convertWarnRole', 'convertWarnProbation', 'convertWarnLeave']
    : ['convertWarnRoleBack', 'convertWarnLeave']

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
        <h2 id={titleId} className="dialog-panel__title">
          {toIntern ? t('employees.convert.titleToIntern') : t('employees.convert.titleToRegular')}
        </h2>
        <p className="dialog-panel__description">
          {t('employees.convert.subject', { code: employee.employee_code, name: employee.full_name_th })}
        </p>

        {toIntern ? (
          <>
            <FormField
              label={t('employees.convert.startDate')}
              htmlFor={`${baseId}-start`}
              helperText={t('employees.convert.startDateHelper')}
              error={fieldErrors.internship_start_date}
            >
              <DateInput
                id={`${baseId}-start`}
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
                aria-invalid={Boolean(fieldErrors.internship_start_date)}
              />
            </FormField>

            <FormField label={t('employees.createForm.employmentTypeAria')} htmlFor={`${baseId}-etype`} error={fieldErrors.employment_type}>
              <SelectDropdown
                id={`${baseId}-etype`}
                className="input-control"
                value={employmentType}
                onChange={(event) => setEmploymentType(event.target.value)}
              >
                <option value="unpaid">{t('employees.createForm.internUnpaid')}</option>
                <option value="paid">{t('employees.createForm.internPaid')}</option>
              </SelectDropdown>
            </FormField>

            <FormField
              label={t('employees.createForm.internshipEndDate')}
              htmlFor={`${baseId}-end`}
              helperText={
                missingDays
                  ? t('employees.createForm.internshipDaysMissing')
                  : endDate
                    ? `${t('employees.createForm.internshipEndAutoHelper', { days })}${duration ? ` · ${duration.label}` : ''}`
                    : undefined
              }
            >
              <DateInput id={`${baseId}-end`} value={endDate} disabled onChange={() => {}} />
            </FormField>
          </>
        ) : (
          <FormField label={t('employees.createForm.employeeType')} htmlFor={`${baseId}-rtype`} error={fieldErrors.employee_type}>
            <SelectDropdown
              id={`${baseId}-rtype`}
              className="input-control"
              value={employeeType}
              onChange={(event) => setEmployeeType(event.target.value)}
            >
              {regularTypeOptions.map((type) => (
                <option key={type} value={type}>
                  {optionText('employee_types', type)}
                </option>
              ))}
            </SelectDropdown>
          </FormField>
        )}

        <FormField label={t('common.reason')} htmlFor={`${baseId}-reason`} error={fieldErrors.reason}>
          <textarea
            id={`${baseId}-reason`}
            className="input-control"
            value={reason}
            maxLength={500}
            placeholder={t('employees.convert.reasonPlaceholder')}
            onChange={(event) => setReason(event.target.value)}
            disabled={saving}
          />
        </FormField>

        <ul className="info-note" style={{ margin: '0 0 var(--space-3)', paddingLeft: '1.2em' }}>
          {warnings.map((key) => (
            <li key={key}>{t(`employees.convert.${key}`)}</li>
          ))}
        </ul>

        {error && <ErrorMessage error={error} showCode />}

        <div className="dialog-panel__actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={saving}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving || missingDays}>
            {saving ? t('common.processing') : t('employees.convert.confirm')}
          </button>
        </div>
      </form>
    </div>
  )
}
