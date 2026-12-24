import { useEffect, useId, useRef, useState } from 'react'
import { convertEmployeeType, normalizeEmployeeError } from '../../api/employees.js'
import { DateInput, EmployeeAvatar, ErrorMessage, FormField, SelectDropdown } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { calculateInternshipDuration, internshipEndDate } from '../../utils/internshipDuration.js'
import { formatDate } from '../attendanceFormat.js'

const todayInBangkok = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })

/**
 * แปลงพนักงานเดิมเป็นนักศึกษาฝึกงาน หรือแปลงกลับเป็นพนักงานประจำ (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN11–IN14)
 * แปลงเป็นนักศึกษาฝึกงาน: วันเริ่มฝึกงานตั้งต้นเป็นวันเริ่มงานเดิม แก้แล้ววันเริ่มงานเปลี่ยนตาม วันสิ้นสุดคำนวณอัตโนมัติจากจำนวนวันฝึกงานของบริษัท
 * หรือเลือกกำหนดเอง (22 ธ.ค. 2569 · IN28) เลือกวันเอง หรือเว้นว่างไว้ถ้ายังไม่ทราบ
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
  useBodyScrollLock(true)

  // พนักงานทดลองงาน: เริ่มฝึกงานจากวันเริ่มรอบทดลองงาน เพื่อนับเวลาที่ทดลองงานไปแล้วต่อ (ผู้ใช้สั่ง 22 ธ.ค. 2569 · IN31) แก้ได้
  const probationStart = employee.employment?.probation_start_date || ''
  // คนอื่นใช้วันเริ่มงานเดิม · Backend ตั้งวันเริ่มงานให้ตรงกับวันที่เลือกเสมอ (ผู้ใช้สั่ง 24 ธ.ค. 2569 · IN39)
  const [startDate, setStartDate] = useState(() => probationStart || employee.org?.start_date || todayInBangkok())
  const [employmentType, setEmploymentType] = useState('unpaid')
  // วันสิ้นสุดการฝึกงาน (22 ธ.ค. 2569): auto = ตามจำนวนวันของบริษัท · custom = เลือกเอง ว่างได้ (ยังไม่ทราบ แก้ทีหลังที่หน้ารายละเอียด)
  const [endMode, setEndMode] = useState('auto')
  const [customEnd, setCustomEnd] = useState('')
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
  const custom = endMode === 'custom'
  const endDate = toIntern ? (custom ? customEnd : internshipEndDate(startDate, days)) : ''
  const duration = endDate ? calculateInternshipDuration(startDate, endDate, lang) : null
  // บริษัทยังไม่ตั้งจำนวนวันฝึกงาน: แบบตามค่าบริษัทแปลงไม่ได้ แต่แบบกำหนดเองแปลงได้
  const missingDays = toIntern && !custom && companySettings && days == null

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    setFieldErrors({})
    try {
      const response = await convertEmployeeType(
        employee.id,
        toIntern
          ? {
              to: 'intern',
              internship_start_date: startDate,
              internship_end_mode: endMode,
              internship_end_date: custom ? customEnd : null,
              employment_type: employmentType,
              reason,
            }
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
        <div className="dialog-panel__head">
          <h2 id={titleId} className="dialog-panel__title">
            {toIntern ? t('employees.convert.titleToIntern') : t('employees.convert.titleToRegular')}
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
          <EmployeeAvatar code={employee.employee_code} name={employee.full_name_th} size="sm" />
          {t('employees.convert.subject', { code: employee.employee_code, name: employee.full_name_th })}
        </p>

        {toIntern ? (
          <>
            <FormField
              label={t('employees.convert.startDate')}
              htmlFor={`${baseId}-start`}
              helperText={
                probationStart
                  ? t('employees.convert.startDateProbationHelper', { date: formatDate(probationStart) })
                  : t('employees.convert.startDateHelper')
              }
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

            <FormField label={t('employees.internshipEnd.mode')} htmlFor={`${baseId}-end-mode`}>
              <SelectDropdown
                id={`${baseId}-end-mode`}
                className="input-control"
                value={endMode}
                onChange={(event) => setEndMode(event.target.value)}
              >
                <option value="auto">{t('employees.internshipEnd.modeAuto')}</option>
                <option value="custom">{t('employees.internshipEnd.modeCustom')}</option>
              </SelectDropdown>
            </FormField>

            <FormField
              label={t('employees.createForm.internshipEndDate')}
              htmlFor={`${baseId}-end`}
              error={fieldErrors.internship_end_date}
              helperText={
                custom
                  ? `${t('employees.internshipEnd.customHelper')}${duration ? ` · ${duration.label}` : ''}`
                  : missingDays
                    ? t('employees.createForm.internshipDaysMissing')
                    : endDate
                      ? `${t('employees.createForm.internshipEndAutoHelper', { days })}${duration ? ` · ${duration.label}` : ''}`
                      : undefined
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
                <DateInput id={`${baseId}-end`} value={endDate} disabled onChange={() => {}} />
              )}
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
          <button type="submit" className="btn btn-primary" disabled={saving || missingDays}>
            {saving ? t('common.processing') : t('employees.convert.confirm')}
          </button>
        </div>
      </form>
    </div>
  )
}
