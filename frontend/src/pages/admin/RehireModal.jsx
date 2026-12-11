import { useEffect, useId, useRef, useState } from 'react'
import {
  CREATE_ACCOUNT_ROLE_OPTIONS,
  getEmployee,
  listHolidayCalendars,
  normalizeEmployeeError,
  rehireEmployee,
} from '../../api/employees.js'
import { getSystemSettings } from '../../api/settings.js'
import { ErrorMessage, FormField, StatusBadge } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useEmployeeOptions from '../../hooks/useEmployeeOptions.js'

/**
 * รับพนักงานที่ลาออกกลับเข้าทำงาน (Feature 3 · POST /v1/employees/{id}/rehire)
 * ใช้รหัสพนักงานเดิม และเปิดรอบการจ้างใหม่ ทดลองงานและอายุงานนับใหม่ไม่รวมกับรอบก่อน (CLAUDE.md)
 * เติมข้อมูลการจ้างของรอบล่าสุดให้ล่วงหน้า ยกเว้นวันเริ่มงานที่ต้องกรอกใหม่
 */
export default function RehireModal({ employee, isSuperAdmin, companies = [], teams = [], positions = [], onClose, onRehired }) {
  if (!employee) return null
  return (
    <RehireModalContent
      key={employee.id}
      employee={employee}
      isSuperAdmin={isSuperAdmin}
      companies={companies}
      teams={teams}
      positions={positions}
      onClose={onClose}
      onRehired={onRehired}
    />
  )
}

const firstError = (value) => (Array.isArray(value) ? value[0] : value)

function RehireModalContent({ employee, isSuperAdmin, companies, teams, positions, onClose, onRehired }) {
  const baseId = useId()
  const titleId = `${baseId}-title`
  const cancelBtnRef = useRef(null)
  const { t } = useLang()
  const { options, error: optionsError, retry: retryOptions } = useEmployeeOptions()

  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [calendars, setCalendars] = useState([])
  const [settings, setSettings] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [submitError, setSubmitError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    cancelBtnRef.current?.focus()
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !submitting) onClose?.()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [submitting, onClose])

  // เติมข้อมูลการจ้างของรอบล่าสุด · ประเภทพนักงานเริ่มที่ทดลองงาน เพราะรอบใหม่ต้องเริ่มทดลองงานใหม่
  useEffect(() => {
    let cancelled = false
    getEmployee(employee.id)
      .then((res) => {
        if (cancelled) return
        const d = res?.data || {}
        setForm({
          company_id: String(d.org?.company_id || employee.company?.id || ''),
          position_id: String(d.org?.position_id || ''),
          team_id: String(d.org?.team_id || ''),
          // รอบใหม่เริ่มที่บริษัทที่สังกัดเสมอ เลือก Work From Home ได้
          work_place: 'office',
          calendar_id: String(d.employment?.calendar_id || ''),
          job_level: d.org?.job_level || 'พนักงาน',
          employee_type: 'พนักงานทดลองงาน',
          employment_type: d.employment?.employment_type || 'รายเดือน',
          manpower_type: d.employment?.manpower_type || 'ใหม่',
          start_date: '',
          contract_end_date: '',
          work_in_time: d.employment?.work_in_time || '',
          work_out_time: d.employment?.work_out_time || '',
          role_code: ['EMP', 'LEAD'].includes(d.account?.role) ? d.account.role : 'EMP',
        })
      })
      .catch((err) => {
        if (!cancelled) setLoadError(normalizeEmployeeError(err))
      })
    return () => {
      cancelled = true
    }
  }, [employee.id, employee.company?.id])

  // ปฏิทินวันหยุดและกติกาเวลางานของบริษัทที่เลือก (อ่านจากฐานข้อมูล ไม่ hard-code เวลางาน)
  const companyId = Number(form?.company_id || 0)
  useEffect(() => {
    if (!companyId) return undefined
    let cancelled = false
    Promise.all([
      listHolidayCalendars(companyId).catch(() => ({ data: [] })),
      getSystemSettings(companyId).catch(() => ({ data: null })),
    ]).then(([calRes, settingsRes]) => {
      if (cancelled) return
      setCalendars(calRes?.data || [])
      setSettings(settingsRes?.data || null)
    })
    return () => {
      cancelled = true
    }
  }, [companyId])

  const byCompany = (list) => list.filter((item) => !companyId || Number(item.company_id) === companyId)

  function updateField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }))
    if (fieldErrors[name]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[name]
        return next
      })
    }
  }

  function handleCompanyChange(value) {
    // เปลี่ยนบริษัทแล้วล้างตัวเลือกที่ผูกกับบริษัทเดิม
    setForm((prev) => ({ ...prev, company_id: value, position_id: '', team_id: '', calendar_id: '' }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const errors = {}
    if (!form.start_date) errors.start_date = t('employees.rehire.errStartDate')
    if (!form.position_id) errors.position_id = t('employees.rehire.errPosition')
    if (!form.work_in_time) errors.work_in_time = t('employees.rehire.errWorkIn')
    if (!form.work_out_time) errors.work_out_time = t('employees.rehire.errWorkOut')
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      return
    }

    setFieldErrors({})
    setSubmitError(null)
    setSubmitting(true)
    try {
      onRehired?.(await rehireEmployee(employee.id, form))
    } catch (err) {
      const normalized = normalizeEmployeeError(err)
      setSubmitError(normalized)
      if (normalized.errors && Object.keys(normalized.errors).length > 0) setFieldErrors(normalized.errors)
    } finally {
      setSubmitting(false)
    }
  }

  const selectField = (name, label, items, { required = false, valueKey = 'id', labelKey = 'name', placeholder, onChange } = {}) => (
    <FormField label={label} htmlFor={`${baseId}-${name}`} required={required} error={firstError(fieldErrors[name])}>
      <select
        id={`${baseId}-${name}`}
        className="input-control"
        value={form[name]}
        onChange={(e) => (onChange ? onChange(e.target.value) : updateField(name, e.target.value))}
        disabled={submitting}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {items.map((item) => {
          const value = typeof item === 'string' ? item : String(item[valueKey])
          const text = typeof item === 'string' ? item : item[labelKey]
          return (
            <option key={value} value={value}>
              {text}
            </option>
          )
        })}
      </select>
    </FormField>
  )

  // ค่าเป็นชื่อไทย (label) ที่แปลงเป็นรหัสตอนส่ง · แสดงผลเป็น text ตามภาษาที่เลือก
  const labels = (list) => list.map((o) => ({ label: o.label, text: o.text }))
  const labelOpts = { valueKey: 'label', labelKey: 'text' }

  return (
    <div className="dialog-backdrop" role="presentation" onClick={(e) => e.target === e.currentTarget && !submitting && onClose?.()}>
      <div className="dialog-panel emp-modal-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="emp-modal-head">
          <div>
            <h2 id={titleId} className="emp-modal-title">
              <span>{t('employees.rehire.title')}</span>
              <StatusBadge variant="neutral" label={employee.employee_code} showDot={false} />
            </h2>
            <p className="emp-modal-sub">
              {t('employees.rehire.sub', { name: employee.full_name_th })}
            </p>
          </div>
          <button ref={cancelBtnRef} type="button" className="btn btn-secondary btn-sm" onClick={onClose} disabled={submitting}>
            {t('employees.rehire.close')}
          </button>
        </div>

        {loadError && <ErrorMessage error={loadError} showCode />}
        {optionsError && (
          <ErrorMessage
            error={{ message: t('employees.optionsLoadError'), code: optionsError.code }}
            onRetry={retryOptions}
            showCode
          />
        )}
        {submitError && <ErrorMessage error={submitError} showCode />}

        {!form && !loadError && <div className="info-note">{t('employees.rehire.loading')}</div>}

        {form && (
          <form onSubmit={handleSubmit} className="emp-modal-body" noValidate>
            {isSuperAdmin &&
              selectField('company_id', t('employees.rehire.company'), companies, { required: true, labelKey: 'name', onChange: handleCompanyChange })}

            <FormField label={t('employees.rehire.startDate')} htmlFor={`${baseId}-start`} required error={firstError(fieldErrors.start_date)}>
              <input
                id={`${baseId}-start`}
                type="date"
                className="input-control"
                value={form.start_date}
                onChange={(e) => updateField('start_date', e.target.value)}
                disabled={submitting}
              />
            </FormField>

            {selectField('position_id', t('employees.rehire.position'), byCompany(positions), { required: true, placeholder: t('employees.rehire.selectPosition') })}
            {selectField('team_id', t('employees.rehire.team'), byCompany(teams), { placeholder: t('employees.rehire.noTeam') })}
            {selectField('calendar_id', t('employees.rehire.calendar'), calendars, { placeholder: t('employees.rehire.notSpecified') })}
            {selectField(
              'work_place',
              t('employees.createForm.location'),
              (options.work_places.length ? options.work_places : [{ value: 'office', text: t('employeeOptions.work_places.office') }]).map((o) => ({
                value: o.value,
                label:
                  o.value === 'office'
                    ? companies.find((c) => Number(c.id) === companyId)?.name || employee.company?.name || o.text
                    : o.text,
              })),
              { valueKey: 'value', labelKey: 'label' },
            )}
            {selectField('job_level', t('employees.rehire.jobLevel'), labels(options.job_levels), labelOpts)}
            {selectField('employee_type', t('employees.rehire.employeeType'), labels(options.employee_types), { required: true, ...labelOpts })}
            {selectField('employment_type', t('employees.rehire.employmentType'), labels(options.employment_types), { required: true, ...labelOpts })}
            {selectField('manpower_type', t('employees.rehire.manpowerType'), labels(options.manpower_types), { required: true, ...labelOpts })}
            {selectField('role_code', t('employees.rehire.role'), CREATE_ACCOUNT_ROLE_OPTIONS.map((o) => ({ value: o.value, label: t(`roles.${o.value}`) })), { required: true, valueKey: 'value', labelKey: 'label' })}

            <FormField label={t('employees.rehire.contractEnd')} htmlFor={`${baseId}-contract`} error={firstError(fieldErrors.contract_end_date)}>
              <input
                id={`${baseId}-contract`}
                type="date"
                className="input-control"
                value={form.contract_end_date}
                onChange={(e) => updateField('contract_end_date', e.target.value)}
                disabled={submitting}
              />
            </FormField>

            <FormField
              label={t('employees.rehire.workIn')}
              htmlFor={`${baseId}-in`}
              required
              error={firstError(fieldErrors.work_in_time)}
              helperText={settings?.checkin_open_time && settings?.work_start ? t('employees.rehire.workInHelper', { open: settings.checkin_open_time, start: settings.work_start }) : undefined}
            >
              <input
                id={`${baseId}-in`}
                type="time"
                className="input-control"
                value={form.work_in_time}
                onChange={(e) => updateField('work_in_time', e.target.value)}
                disabled={submitting}
              />
            </FormField>
            <FormField label={t('employees.rehire.workOut')} htmlFor={`${baseId}-out`} required error={firstError(fieldErrors.work_out_time)}>
              <input
                id={`${baseId}-out`}
                type="time"
                className="input-control"
                value={form.work_out_time}
                onChange={(e) => updateField('work_out_time', e.target.value)}
                disabled={submitting}
              />
            </FormField>

            <div className="info-note">
              {t('employees.rehire.note')}
            </div>

            <div className="emp-modal-foot">
              <span className="mut">{t('employees.rehire.historyNote')}</span>
              <div className="emp-modal-foot__actions">
                <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
                  {t('employees.rehire.cancel')}
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? t('employees.rehire.saving') : t('employees.rehire.confirm')}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
