import { useEffect, useId, useMemo, useState } from 'react'
import {
  CREATE_ACCOUNT_ROLE_OPTIONS,
  createEmployee,
  listHolidayCalendars,
  normalizeEmployeeError,
} from '../../api/employees.js'
import { getSystemSettings } from '../../api/settings.js'
import useEmployeeOptions from '../../hooks/useEmployeeOptions.js'
import { DateInput,
  ErrorMessage,
  FormField,
  StatusBadge,
  StepForm, SelectDropdown } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'

const EMPTY_ADDRESS = {
  country: 'Thailand',
  address_line: '',
  subdistrict: '',
  district: '',
  province: '',
  postal_code: '',
}

function createInitialForm(defaultCompanyId) {
  return {
    // Step 1
    nationality_type: 'thai',
    national_id: '',
    passport_no: '',
    title_prefix: 'นาย',
    gender: 'male',
    first_name_th: '',
    last_name_th: '',
    first_name_en: '',
    last_name_en: '',
    nickname_th: '',
    nickname_en: '',
    birth_date: '',
    license_no: '',
    // Step 2
    email: '',
    role_code: 'EMP',
    personal_phone: '',
    personal_email: '',
    line_id: '',
    registered_address: { ...EMPTY_ADDRESS },
    current_address: { ...EMPTY_ADDRESS },
    same_as_registered: true,
    emergency_first_name: '',
    emergency_last_name: '',
    emergency_relationship: '',
    emergency_phone: '',
    // Step 3
    company_id: defaultCompanyId ? String(defaultCompanyId) : '',
    team_id: '',
    position_id: '',
    job_level: 'พนักงาน',
    // สถานที่ทำงานเริ่มต้นที่บริษัทที่สังกัดเสมอ
    work_place: 'office',
    employee_type: 'พนักงานทดลองงาน',
    employment_type: 'รายเดือน',
    manpower_type: 'ใหม่',
    start_date: '',
    contract_end_date: '',
    calendar_id: '',
    work_in_time: '',
    work_out_time: '',
  }
}

export default function EmployeeCreateForm({
  isSuperAdmin,
  userCompanyId,
  companies = [],
  teams = [],
  positions = [],
  onCancel,
  onCreated,
  onDirtyChange,
}) {
  const { t } = useLang()
  const baseId = useId()
  // ตัวเลือกของฟอร์มมาจาก Backend (GET /v1/employees/options) ไม่ hard-code ในหน้าจอ
  const { options: empOptions, error: optionsError, retry: retryOptions } = useEmployeeOptions()
  const NATIONALITY_OPTIONS = empOptions.nationality_types
  const TITLE_PREFIX_OPTIONS = empOptions.title_prefixes.map((o) => o.value)
  const GENDER_OPTIONS = empOptions.genders
  const JOB_LEVEL_OPTIONS = empOptions.job_levels.map((o) => o.label)
  const EMPLOYEE_TYPE_OPTIONS = empOptions.employee_types.map((o) => o.label)
  const EMPLOYMENT_TYPE_OPTIONS = empOptions.employment_types.map((o) => o.label)
  const MANPOWER_TYPE_OPTIONS = empOptions.manpower_types.map((o) => o.label)
  // ค่าในฟอร์มเป็นชื่อไทย (label) ที่แปลงเป็นรหัสตอนส่ง · แสดงผลเป็น text ตามภาษาที่เลือก
  const optionText = (list, label) => empOptions[list].find((o) => o.label === label)?.text || label
  const defaultCompanyId = isSuperAdmin
    ? companies[0]?.id ?? userCompanyId ?? ''
    : userCompanyId ?? companies[0]?.id ?? ''

  const [form, setForm] = useState(() => createInitialForm(defaultCompanyId))
  const [fieldErrors, setFieldErrors] = useState({})
  const [submitError, setSubmitError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const [companySettings, setCompanySettings] = useState(null)
  const [calendars, setCalendars] = useState([])
  const [loadingCompanyConfig, setLoadingCompanyConfig] = useState(() => Boolean(defaultCompanyId))

  const selectedCompany = useMemo(
    () => companies.find((c) => String(c.id) === String(form.company_id)) || null,
    [companies, form.company_id],
  )

  const filteredTeams = useMemo(
    () => teams.filter((t) => !form.company_id || String(t.company_id) === String(form.company_id)),
    [teams, form.company_id],
  )

  const filteredPositions = useMemo(
    () =>
      positions.filter((p) => !form.company_id || String(p.company_id) === String(form.company_id)),
    [positions, form.company_id],
  )

  // โหลด system-settings และปฏิทินวันหยุดของบริษัทที่เลือก (ห้าม hard-code เวลางาน)
  useEffect(() => {
    const companyId = Number(form.company_id)
    if (!companyId) return undefined

    let cancelled = false

    Promise.all([getSystemSettings(companyId), listHolidayCalendars(companyId)])
      .then(([settingsRes, calendarsRes]) => {
        if (cancelled) return
        const settings = settingsRes?.data || null
        const calList = calendarsRes?.data || []
        setCompanySettings(settings)
        setCalendars(calList)

        const defaultCal = calList.find((c) => c.status === 'active') || calList[0]
        setForm((prev) => ({
          ...prev,
          calendar_id: defaultCal ? String(defaultCal.id) : '',
          work_in_time: settings?.work_start || prev.work_in_time,
          work_out_time: settings?.work_end || prev.work_out_time,
        }))
      })
      .catch(() => {
        if (cancelled) return
        setCompanySettings(null)
        setCalendars([])
      })
      .finally(() => {
        if (!cancelled) setLoadingCompanyConfig(false)
      })

    return () => {
      cancelled = true
    }
  }, [form.company_id])

  function markDirty() {
    onDirtyChange?.(true)
  }

  function updateField(name, value) {
    markDirty()
    setForm((prev) => ({ ...prev, [name]: value }))
    if (fieldErrors[name]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[name]
        return next
      })
    }
  }

  function handleCompanyChange(nextCompanyId) {
    markDirty()
    if (nextCompanyId !== form.company_id) {
      setLoadingCompanyConfig(Boolean(Number(nextCompanyId)))
    }
    if (!Number(nextCompanyId)) {
      setCompanySettings(null)
      setCalendars([])
    }
    const validTeam = teams.some(
      (t) => String(t.company_id) === String(nextCompanyId) && String(t.id) === String(form.team_id),
    )
    const validPos = positions.some(
      (p) =>
        String(p.company_id) === String(nextCompanyId) && String(p.id) === String(form.position_id),
    )

    setForm((prev) => ({
      ...prev,
      company_id: nextCompanyId,
      team_id: validTeam ? prev.team_id : '',
      position_id: validPos ? prev.position_id : '',
      calendar_id: '',
    }))

    if (fieldErrors.company_id) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next.company_id
        return next
      })
    }
  }

  function updateAddress(type, key, value) {
    markDirty()
    setForm((prev) => {
      const updatedAddr = { ...prev[type], [key]: value }
      if (type === 'registered_address' && prev.same_as_registered) {
        return {
          ...prev,
          registered_address: updatedAddr,
          current_address: { ...updatedAddr },
        }
      }
      return { ...prev, [type]: updatedAddr }
    })
    const errKey = `${type}.${key}`
    if (fieldErrors[errKey]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[errKey]
        return next
      })
    }
  }

  function handleToggleSameAddress(checked) {
    setForm((prev) => ({
      ...prev,
      same_as_registered: checked,
      current_address: checked ? { ...prev.registered_address } : prev.current_address,
    }))
  }

  function validateStep1() {
    const errors = {}
    const isForeign = form.nationality_type === 'foreign'
    if (!isForeign) {
      const digits = form.national_id.replace(/\D/g, '')
      if (!/^\d{13}$/.test(digits)) {
        errors.national_id = t('employees.createForm.errNationalId')
      }
    } else {
      const passport = form.passport_no.trim()
      if (passport.length < 6 || passport.length > 20) {
        errors.passport_no = t('employees.createForm.errPassportNo')
      }
    }
    if (!form.title_prefix) errors.title_prefix = t('employees.createForm.errTitlePrefix')
    if (!form.gender) errors.gender = t('employees.createForm.errGender')
    if (!form.first_name_th.trim()) errors.first_name_th = t('employees.createForm.errFirstNameTh')
    if (!form.last_name_th.trim()) errors.last_name_th = t('employees.createForm.errLastNameTh')
    if (!form.first_name_en.trim()) errors.first_name_en = t('employees.createForm.errFirstNameEn')
    if (!form.last_name_en.trim()) errors.last_name_en = t('employees.createForm.errLastNameEn')
    if (!form.birth_date) errors.birth_date = t('employees.createForm.errBirthDate')

    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  function validateStep2() {
    const errors = {}
    if (!form.email.trim() || !form.email.includes('@')) {
      errors.email = t('employees.createForm.errEmail')
    }
    if (!['EMP', 'LEAD'].includes(form.role_code)) {
      errors.role_code = t('employees.createForm.errRoleCode')
    }
    if (!form.personal_phone.trim()) {
      errors.personal_phone = t('employees.createForm.errPersonalPhone')
    }
    if (!form.personal_email.trim() || !form.personal_email.includes('@')) {
      errors.personal_email = t('employees.createForm.errPersonalEmail')
    }
    if (!form.registered_address.address_line.trim()) {
      errors['registered_address.address_line'] = t('employees.createForm.errRegAddress')
    }
    if (!form.registered_address.province.trim()) {
      errors['registered_address.province'] = t('employees.createForm.errRegProvince')
    }
    if (!form.same_as_registered) {
      if (!form.current_address.address_line.trim()) {
        errors['current_address.address_line'] = t('employees.createForm.errCurAddress')
      }
      if (!form.current_address.province.trim()) {
        errors['current_address.province'] = t('employees.createForm.errCurProvince')
      }
    }
    if (!form.emergency_first_name.trim()) {
      errors.emergency_first_name = t('employees.createForm.errEmFirstName')
    }
    if (!form.emergency_relationship.trim()) {
      errors.emergency_relationship = t('employees.createForm.errEmRelationship')
    }
    if (!form.emergency_phone.trim()) {
      errors.emergency_phone = t('employees.createForm.errEmPhone')
    }

    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  function validateStep3() {
    const errors = {}
    if (!form.company_id) errors.company_id = t('employees.createForm.errCompany')
    if (!form.team_id) errors.team_id = t('employees.createForm.errTeam')
    if (!form.position_id) errors.position_id = t('employees.createForm.errPosition')
    if (!form.employee_type) errors.employee_type = t('employees.createForm.errEmployeeType')
    if (!form.start_date) errors.start_date = t('employees.createForm.errStartDate')
    if (!form.calendar_id) errors.calendar_id = t('employees.createForm.errCalendar')
    if (!form.work_in_time) {
      errors.work_in_time = t('employees.createForm.errWorkInTime')
    } else if (
      companySettings?.checkin_open_time &&
      companySettings?.work_start &&
      (form.work_in_time < companySettings.checkin_open_time ||
        form.work_in_time > companySettings.work_start)
    ) {
      errors.work_in_time = t('employees.createForm.errWorkInRange', {
        open: companySettings.checkin_open_time,
        start: companySettings.work_start,
      })
    }
    if (!form.work_out_time) {
      errors.work_out_time = t('employees.createForm.errWorkOutTime')
    } else if (form.work_in_time && form.work_out_time <= form.work_in_time) {
      errors.work_out_time = t('employees.createForm.errWorkOutAfterIn')
    }

    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  async function handleSubmit() {
    setSubmitError(null)
    setSubmitting(true)
    try {
      const isForeign = form.nationality_type === 'foreign'
      const currentAddr = form.same_as_registered
        ? { ...form.registered_address }
        : { ...form.current_address }

      const payload = {
        profile: {
          nationality_type: form.nationality_type,
          title_prefix: form.title_prefix,
          first_name_th: form.first_name_th.trim(),
          last_name_th: form.last_name_th.trim(),
          first_name_en: form.first_name_en.trim(),
          last_name_en: form.last_name_en.trim(),
          nickname_th: form.nickname_th.trim(),
          nickname_en: form.nickname_en.trim(),
          birth_date: form.birth_date,
          gender: form.gender,
          national_id: isForeign ? null : form.national_id.replace(/\D/g, ''),
          passport_no: isForeign ? form.passport_no.trim().toUpperCase() : null,
        },
        account: {
          email: form.email.trim(),
          role_code: form.role_code,
        },
        contact: {
          work_phone: selectedCompany?.phone || '',
          personal_email: form.personal_email.trim(),
          personal_phone: form.personal_phone.trim(),
          line_id: form.line_id.trim(),
        },
        addresses: {
          registered: { ...form.registered_address },
          current: currentAddr,
        },
        emergency_contact: {
          first_name: form.emergency_first_name.trim(),
          last_name: form.emergency_last_name.trim(),
          relationship: form.emergency_relationship.trim(),
          phone: form.emergency_phone.trim(),
        },
        org: {
          company_id: Number(form.company_id),
          team_id: Number(form.team_id),
          position_id: Number(form.position_id),
          // ไม่ผูกจุดลงเวลารายคน check in ได้ทุกจุดของบริษัท
          location_id: null,
          work_place: form.work_place,
          job_level: form.job_level.trim(),
          start_date: form.start_date,
        },
        employment: {
          calendar_id: Number(form.calendar_id),
          employee_type: form.employee_type,
          employment_type: form.employment_type,
          manpower_type: form.manpower_type,
          contract_end_date: form.contract_end_date || null,
          license_no: form.license_no.trim() || null,
          work_in_time: form.work_in_time,
          work_out_time: form.work_out_time,
        },
      }

      const response = await createEmployee(payload)
      onCreated?.(response)
    } catch (err) {
      const normalized = normalizeEmployeeError(err)
      setSubmitError(normalized)
      if (normalized.errors && Object.keys(normalized.errors).length > 0) {
        setFieldErrors(normalized.errors)
      }
    } finally {
      setSubmitting(false)
    }
  }

  const isForeign = form.nationality_type === 'foreign'

  const steps = [
    {
      id: 'personal',
      title: t('employees.createForm.step1Title'),
      description: t('employees.createForm.step1Desc'),
      validate: validateStep1,
      content: (
        <div>
          <div className="emp-form-grid">
            <FormField label={t('employees.createForm.nationality')} htmlFor={`${baseId}-nat`} required error={fieldErrors.nationality_type}>
              <SelectDropdown
                id={`${baseId}-nat`}
                className="input-control"
                value={form.nationality_type}
                onChange={(e) => {
                  const nextNat = e.target.value
                  setForm((prev) => ({
                    ...prev,
                    nationality_type: nextNat,
                    national_id: nextNat === 'foreign' ? '' : prev.national_id,
                    passport_no: nextNat === 'thai' ? '' : prev.passport_no,
                  }))
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.national_id
                    delete next.passport_no
                    return next
                  })
                }}
              >
                {NATIONALITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.text}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>

            {!isForeign ? (
              <FormField
                label={t('employees.createForm.nationalId')}
                htmlFor={`${baseId}-nid`}
                required
                helperText={t('employees.createForm.nationalIdHelper')}
                error={fieldErrors.national_id}
              >
                <input
                  id={`${baseId}-nid`}
                  type="text"
                  inputMode="numeric"
                  className="input-control"
                  value={form.national_id}
                  onChange={(e) => updateField('national_id', e.target.value)}
                  placeholder={t('employees.createForm.nationalIdPlaceholder')}
                  maxLength={17}
                  aria-invalid={Boolean(fieldErrors.national_id)}
                />
              </FormField>
            ) : (
              <FormField
                label={t('employees.createForm.passportNo')}
                htmlFor={`${baseId}-passport`}
                required
                helperText={t('employees.createForm.passportNoHelper')}
                error={fieldErrors.passport_no}
              >
                <input
                  id={`${baseId}-passport`}
                  type="text"
                  className="input-control"
                  value={form.passport_no}
                  onChange={(e) => updateField('passport_no', e.target.value)}
                  placeholder={t('employees.createForm.passportNoPlaceholder')}
                  maxLength={20}
                  aria-invalid={Boolean(fieldErrors.passport_no)}
                />
              </FormField>
            )}

            {isForeign && (
              <div className="emp-form-grid__full" style={{ marginBottom: 'var(--space-4)' }}>
                <div className="emp-warn-note">
                  <strong>{t('employees.createForm.foreignModeTitle')}</strong>{' '}
                  {t('employees.createForm.foreignModeDesc')}
                </div>
              </div>
            )}

            <FormField label={t('employees.createForm.titlePrefix')} htmlFor={`${baseId}-prefix`} required error={fieldErrors.title_prefix}>
              <SelectDropdown
                id={`${baseId}-prefix`}
                className="input-control"
                value={form.title_prefix}
                onChange={(e) => updateField('title_prefix', e.target.value)}
              >
                {TITLE_PREFIX_OPTIONS.map((prefix) => (
                  <option key={prefix} value={prefix}>
                    {prefix}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>

            <FormField label={t('employees.createForm.gender')} htmlFor={`${baseId}-gender`} required error={fieldErrors.gender}>
              <SelectDropdown
                id={`${baseId}-gender`}
                className="input-control"
                value={form.gender}
                onChange={(e) => updateField('gender', e.target.value)}
              >
                {GENDER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.text}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>

            <FormField label={t('employees.createForm.firstNameTh')} htmlFor={`${baseId}-fn-th`} required error={fieldErrors.first_name_th}>
              <input
                id={`${baseId}-fn-th`}
                type="text"
                className="input-control"
                value={form.first_name_th}
                onChange={(e) => updateField('first_name_th', e.target.value)}
                aria-invalid={Boolean(fieldErrors.first_name_th)}
              />
            </FormField>

            <FormField label={t('employees.createForm.lastNameTh')} htmlFor={`${baseId}-ln-th`} required error={fieldErrors.last_name_th}>
              <input
                id={`${baseId}-ln-th`}
                type="text"
                className="input-control"
                value={form.last_name_th}
                onChange={(e) => updateField('last_name_th', e.target.value)}
                aria-invalid={Boolean(fieldErrors.last_name_th)}
              />
            </FormField>

            <FormField label={t('employees.createForm.firstNameEn')} htmlFor={`${baseId}-fn-en`} required error={fieldErrors.first_name_en}>
              <input
                id={`${baseId}-fn-en`}
                type="text"
                className="input-control"
                value={form.first_name_en}
                onChange={(e) => updateField('first_name_en', e.target.value)}
                aria-invalid={Boolean(fieldErrors.first_name_en)}
              />
            </FormField>

            <FormField label={t('employees.createForm.lastNameEn')} htmlFor={`${baseId}-ln-en`} required error={fieldErrors.last_name_en}>
              <input
                id={`${baseId}-ln-en`}
                type="text"
                className="input-control"
                value={form.last_name_en}
                onChange={(e) => updateField('last_name_en', e.target.value)}
                aria-invalid={Boolean(fieldErrors.last_name_en)}
              />
            </FormField>

            <FormField label={t('employees.createForm.nicknameTh')} htmlFor={`${baseId}-nn-th`}>
              <input
                id={`${baseId}-nn-th`}
                type="text"
                className="input-control"
                value={form.nickname_th}
                onChange={(e) => updateField('nickname_th', e.target.value)}
              />
            </FormField>

            <FormField label={t('employees.createForm.nicknameEn')} htmlFor={`${baseId}-nn-en`}>
              <input
                id={`${baseId}-nn-en`}
                type="text"
                className="input-control"
                value={form.nickname_en}
                onChange={(e) => updateField('nickname_en', e.target.value)}
              />
            </FormField>

            <FormField label={t('employees.createForm.birthDate')} htmlFor={`${baseId}-dob`} required error={fieldErrors.birth_date}>
              <DateInput
                id={`${baseId}-dob`}
                value={form.birth_date}
                onChange={(e) => updateField('birth_date', e.target.value)}
                aria-invalid={Boolean(fieldErrors.birth_date)}
              />
            </FormField>

            <FormField
              label={t('employees.createForm.licenseNo')}
              htmlFor={`${baseId}-license`}
              helperText={t('employees.createForm.licenseNoHelper')}
            >
              <input
                id={`${baseId}-license`}
                type="text"
                className="input-control"
                value={form.license_no}
                onChange={(e) => updateField('license_no', e.target.value)}
                placeholder={t('employees.createForm.licenseNoPlaceholder')}
              />
            </FormField>
          </div>
        </div>
      ),
    },
    {
      id: 'contact',
      title: t('employees.createForm.step2Title'),
      description: t('employees.createForm.step2Desc'),
      validate: validateStep2,
      content: (
        <div>
          {/* กล่องสร้างบัญชีผู้ใช้พร้อมกัน */}
          <div className="emp-sec-box">
            <div className="emp-sec-box__head">
              <h4 className="emp-sec-box__title">{t('employees.createForm.accountBoxTitle')}</h4>
              <StatusBadge variant="info" label={t('employees.createForm.accountBoxBadge')} showDot={false} />
            </div>

            <div className="emp-form-grid">
              <FormField
                label={t('employees.createForm.workEmail')}
                htmlFor={`${baseId}-email`}
                required
                error={fieldErrors.email}
              >
                <input
                  id={`${baseId}-email`}
                  type="email"
                  className="input-control"
                  value={form.email}
                  onChange={(e) => updateField('email', e.target.value)}
                  placeholder="name@company.com"
                  aria-invalid={Boolean(fieldErrors.email)}
                />
              </FormField>

              <FormField
                label={t('employees.createForm.initialRole')}
                htmlFor={`${baseId}-role`}
                required
                error={fieldErrors.role_code}
              >
                <SelectDropdown
                  id={`${baseId}-role`}
                  className="input-control"
                  value={form.role_code}
                  onChange={(e) => updateField('role_code', e.target.value)}
                  aria-invalid={Boolean(fieldErrors.role_code)}
                >
                  {CREATE_ACCOUNT_ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {t(`roles.${opt.value}`)}
                    </option>
                  ))}
                </SelectDropdown>
              </FormField>
            </div>

            <div className="mut">
              {t('employees.createForm.accountBoxNote')}
            </div>
          </div>

          <h4 className="emp-section-title">{t('employees.createForm.personalContactTitle')}</h4>
          <div className="emp-form-grid">
            <FormField
              label={t('employees.createForm.personalPhone')}
              htmlFor={`${baseId}-phone`}
              required
              error={fieldErrors.personal_phone}
            >
              <input
                id={`${baseId}-phone`}
                type="tel"
                className="input-control"
                value={form.personal_phone}
                onChange={(e) => updateField('personal_phone', e.target.value)}
                placeholder="08x-xxx-xxxx"
                aria-invalid={Boolean(fieldErrors.personal_phone)}
              />
            </FormField>

            <FormField
              label={t('employees.createForm.personalEmail')}
              htmlFor={`${baseId}-pemail`}
              required
              error={fieldErrors.personal_email}
            >
              <input
                id={`${baseId}-pemail`}
                type="email"
                className="input-control"
                value={form.personal_email}
                onChange={(e) => updateField('personal_email', e.target.value)}
                placeholder="personal@example.com"
                aria-invalid={Boolean(fieldErrors.personal_email)}
              />
            </FormField>

            <FormField label="LINE ID" htmlFor={`${baseId}-line`}>
              <input
                id={`${baseId}-line`}
                type="text"
                className="input-control"
                value={form.line_id}
                onChange={(e) => updateField('line_id', e.target.value)}
              />
            </FormField>
          </div>

          <h4 className="emp-section-title">{t('employees.createForm.regAddressTitle')}</h4>
          <div className="emp-address-grid">
            <div className="emp-form-grid__full">
              <FormField
                label={t('employees.createForm.addressLine')}
                htmlFor={`${baseId}-reg-line`}
                required
                error={fieldErrors['registered_address.address_line']}
              >
                <input
                  id={`${baseId}-reg-line`}
                  type="text"
                  className="input-control"
                  value={form.registered_address.address_line}
                  onChange={(e) => updateAddress('registered_address', 'address_line', e.target.value)}
                  aria-invalid={Boolean(fieldErrors['registered_address.address_line'])}
                />
              </FormField>
            </div>
            <FormField label={t('employees.createForm.subdistrict')} htmlFor={`${baseId}-reg-sub`}>
              <input
                id={`${baseId}-reg-sub`}
                type="text"
                className="input-control"
                value={form.registered_address.subdistrict}
                onChange={(e) => updateAddress('registered_address', 'subdistrict', e.target.value)}
              />
            </FormField>
            <FormField label={t('employees.createForm.district')} htmlFor={`${baseId}-reg-dist`}>
              <input
                id={`${baseId}-reg-dist`}
                type="text"
                className="input-control"
                value={form.registered_address.district}
                onChange={(e) => updateAddress('registered_address', 'district', e.target.value)}
              />
            </FormField>
            <FormField
              label={t('employees.createForm.province')}
              htmlFor={`${baseId}-reg-prov`}
              required
              error={fieldErrors['registered_address.province']}
            >
              <input
                id={`${baseId}-reg-prov`}
                type="text"
                className="input-control"
                value={form.registered_address.province}
                onChange={(e) => updateAddress('registered_address', 'province', e.target.value)}
                aria-invalid={Boolean(fieldErrors['registered_address.province'])}
              />
            </FormField>
            <FormField label={t('employees.createForm.postalCode')} htmlFor={`${baseId}-reg-zip`}>
              <input
                id={`${baseId}-reg-zip`}
                type="text"
                inputMode="numeric"
                className="input-control"
                value={form.registered_address.postal_code}
                onChange={(e) => updateAddress('registered_address', 'postal_code', e.target.value)}
              />
            </FormField>
          </div>

          <div className="card-head" style={{ marginTop: 'var(--space-2)' }}>
            <h4 className="emp-section-title" style={{ borderBottom: 'none', marginBottom: 0 }}>
              {t('employees.createForm.curAddressTitle')}
            </h4>
            <label className="emp-chk-inline">
              <input
                type="checkbox"
                checked={form.same_as_registered}
                onChange={(e) => handleToggleSameAddress(e.target.checked)}
              />
              <span>{t('employees.createForm.sameAsRegistered')}</span>
            </label>
          </div>

          {!form.same_as_registered && (
            <div className="emp-address-grid">
              <div className="emp-form-grid__full">
                <FormField
                  label={t('employees.createForm.addressLine')}
                  htmlFor={`${baseId}-cur-line`}
                  required
                  error={fieldErrors['current_address.address_line']}
                >
                  <input
                    id={`${baseId}-cur-line`}
                    type="text"
                    className="input-control"
                    value={form.current_address.address_line}
                    onChange={(e) => updateAddress('current_address', 'address_line', e.target.value)}
                    aria-invalid={Boolean(fieldErrors['current_address.address_line'])}
                  />
                </FormField>
              </div>
              <FormField label={t('employees.createForm.subdistrict')} htmlFor={`${baseId}-cur-sub`}>
                <input
                  id={`${baseId}-cur-sub`}
                  type="text"
                  className="input-control"
                  value={form.current_address.subdistrict}
                  onChange={(e) => updateAddress('current_address', 'subdistrict', e.target.value)}
                />
              </FormField>
              <FormField label={t('employees.createForm.district')} htmlFor={`${baseId}-cur-dist`}>
                <input
                  id={`${baseId}-cur-dist`}
                  type="text"
                  className="input-control"
                  value={form.current_address.district}
                  onChange={(e) => updateAddress('current_address', 'district', e.target.value)}
                />
              </FormField>
              <FormField
                label={t('employees.createForm.province')}
                htmlFor={`${baseId}-cur-prov`}
                required
                error={fieldErrors['current_address.province']}
              >
                <input
                  id={`${baseId}-cur-prov`}
                  type="text"
                  className="input-control"
                  value={form.current_address.province}
                  onChange={(e) => updateAddress('current_address', 'province', e.target.value)}
                  aria-invalid={Boolean(fieldErrors['current_address.province'])}
                />
              </FormField>
              <FormField label={t('employees.createForm.postalCode')} htmlFor={`${baseId}-cur-zip`}>
                <input
                  id={`${baseId}-cur-zip`}
                  type="text"
                  inputMode="numeric"
                  className="input-control"
                  value={form.current_address.postal_code}
                  onChange={(e) => updateAddress('current_address', 'postal_code', e.target.value)}
                />
              </FormField>
            </div>
          )}

          <h4 className="emp-section-title">{t('employees.createForm.emergencyTitle')}</h4>
          <div className="emp-form-grid">
            <FormField
              label={t('employees.createForm.emFirstName')}
              htmlFor={`${baseId}-em-fn`}
              required
              error={fieldErrors.emergency_first_name}
            >
              <input
                id={`${baseId}-em-fn`}
                type="text"
                className="input-control"
                value={form.emergency_first_name}
                onChange={(e) => updateField('emergency_first_name', e.target.value)}
                aria-invalid={Boolean(fieldErrors.emergency_first_name)}
              />
            </FormField>

            <FormField label={t('employees.createForm.emLastName')} htmlFor={`${baseId}-em-ln`}>
              <input
                id={`${baseId}-em-ln`}
                type="text"
                className="input-control"
                value={form.emergency_last_name}
                onChange={(e) => updateField('emergency_last_name', e.target.value)}
              />
            </FormField>

            <FormField
              label={t('employees.createForm.emRelationship')}
              htmlFor={`${baseId}-em-rel`}
              required
              error={fieldErrors.emergency_relationship}
            >
              <input
                id={`${baseId}-em-rel`}
                type="text"
                className="input-control"
                value={form.emergency_relationship}
                onChange={(e) => updateField('emergency_relationship', e.target.value)}
                placeholder={t('employees.createForm.emRelationshipPlaceholder')}
                aria-invalid={Boolean(fieldErrors.emergency_relationship)}
              />
            </FormField>

            <FormField
              label={t('employees.createForm.emPhone')}
              htmlFor={`${baseId}-em-phone`}
              required
              error={fieldErrors.emergency_phone}
            >
              <input
                id={`${baseId}-em-phone`}
                type="tel"
                className="input-control"
                value={form.emergency_phone}
                onChange={(e) => updateField('emergency_phone', e.target.value)}
                placeholder="08x-xxx-xxxx"
                aria-invalid={Boolean(fieldErrors.emergency_phone)}
              />
            </FormField>
          </div>
        </div>
      ),
    },
    {
      id: 'org',
      title: t('employees.createForm.step3Title'),
      description: t('employees.createForm.step3Desc'),
      validate: validateStep3,
      content: (
        <div>
          <div className="emp-form-grid">
            <FormField
              label={t('employees.createForm.company')}
              htmlFor={`${baseId}-company`}
              required
              error={fieldErrors.company_id}
              helperText={!isSuperAdmin ? t('employees.createForm.companyLockedHelper') : undefined}
            >
              <SelectDropdown
                id={`${baseId}-company`}
                className="input-control"
                value={form.company_id}
                disabled={!isSuperAdmin}
                onChange={(e) => handleCompanyChange(e.target.value)}
                aria-invalid={Boolean(fieldErrors.company_id)}
              >
                <option value="">{t('employees.createForm.selectCompany')}</option>
                {companies.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} — {c.branch}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>

            <FormField label={t('employees.createForm.workPhone')} htmlFor={`${baseId}-wphone`}>
              <input
                id={`${baseId}-wphone`}
                type="text"
                className="input-control emp-readonly-input"
                value={selectedCompany?.phone || '-'}
                readOnly
              />
            </FormField>

            <div className="emp-form-grid__full">
              <FormField label={t('employees.createForm.workAddress')} htmlFor={`${baseId}-waddr`}>
                <input
                  id={`${baseId}-waddr`}
                  type="text"
                  className="input-control emp-readonly-input"
                  value={selectedCompany?.address || '-'}
                  readOnly
                />
              </FormField>
            </div>

            <FormField label={t('employees.createForm.team')} htmlFor={`${baseId}-team`} required error={fieldErrors.team_id}>
              <SelectDropdown
                id={`${baseId}-team`}
                className="input-control"
                value={form.team_id}
                onChange={(e) => updateField('team_id', e.target.value)}
                aria-invalid={Boolean(fieldErrors.team_id)}
              >
                <option value="">{t('employees.createForm.selectTeam')}</option>
                {filteredTeams.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    {t.name}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>

            <FormField label={t('employees.createForm.position')} htmlFor={`${baseId}-pos`} required error={fieldErrors.position_id}>
              <SelectDropdown
                id={`${baseId}-pos`}
                className="input-control"
                value={form.position_id}
                onChange={(e) => updateField('position_id', e.target.value)}
                aria-invalid={Boolean(fieldErrors.position_id)}
              >
                <option value="">{t('employees.createForm.selectPosition')}</option>
                {filteredPositions.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>

            <FormField label={t('employees.createForm.employeeType')} htmlFor={`${baseId}-emptype`} required error={fieldErrors.employee_type}>
              <SelectDropdown
                id={`${baseId}-emptype`}
                className="input-control"
                value={form.employee_type}
                onChange={(e) => updateField('employee_type', e.target.value)}
              >
                {EMPLOYEE_TYPE_OPTIONS.map((type) => (
                  <option key={type} value={type}>
                    {optionText('employee_types', type)}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>

            <FormField label={t('employees.createForm.startDate')} htmlFor={`${baseId}-start`} required error={fieldErrors.start_date}>
              <DateInput
                id={`${baseId}-start`}
                value={form.start_date}
                onChange={(e) => updateField('start_date', e.target.value)}
                aria-invalid={Boolean(fieldErrors.start_date)}
              />
            </FormField>

            <FormField label={t('employees.createForm.jobLevel')} htmlFor={`${baseId}-level`}>
              <SelectDropdown
                id={`${baseId}-level`}
                className="input-control"
                value={form.job_level}
                onChange={(e) => updateField('job_level', e.target.value)}
              >
                {JOB_LEVEL_OPTIONS.map((level) => (
                  <option key={level} value={level}>
                    {optionText('job_levels', level)}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>

            <FormField label={t('employees.createForm.employmentAndManpower')} htmlFor={`${baseId}-empmode`}>
              <div className="emp-address-grid">
                <SelectDropdown
                  id={`${baseId}-empmode`}
                  className="input-control"
                  value={form.employment_type}
                  onChange={(e) => updateField('employment_type', e.target.value)}
                  aria-label={t('employees.createForm.employmentTypeAria')}
                >
                  {EMPLOYMENT_TYPE_OPTIONS.map((type) => (
                    <option key={type} value={type}>
                      {optionText('employment_types', type)}
                    </option>
                  ))}
                </SelectDropdown>
                <SelectDropdown
                  className="input-control"
                  value={form.manpower_type}
                  onChange={(e) => updateField('manpower_type', e.target.value)}
                  aria-label={t('employees.createForm.manpowerTypeAria')}
                >
                  {MANPOWER_TYPE_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {optionText('manpower_types', m)}
                    </option>
                  ))}
                </SelectDropdown>
              </div>
            </FormField>

            <FormField
              label={t('employees.createForm.location')}
              htmlFor={`${baseId}-loc`}
              helperText={
                form.work_place === 'wfh'
                  ? t('employees.createForm.wfhHelper')
                  : t('employees.createForm.officeHelper')
              }
            >
              <SelectDropdown
                id={`${baseId}-loc`}
                className="input-control"
                value={form.work_place}
                onChange={(e) => updateField('work_place', e.target.value)}
              >
                {(empOptions.work_places.length ? empOptions.work_places : [{ value: 'office', text: t('employeeOptions.work_places.office') }]).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.value === 'office' && selectedCompany
                      ? [selectedCompany.name, selectedCompany.branch].filter(Boolean).join(' — ')
                      : o.text}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>

            <FormField
              label={t('employees.createForm.calendar')}
              htmlFor={`${baseId}-cal`}
              required
              error={fieldErrors.calendar_id}
              helperText={loadingCompanyConfig ? t('employees.createForm.loadingCalendar') : undefined}
            >
              <SelectDropdown
                id={`${baseId}-cal`}
                className="input-control"
                value={form.calendar_id}
                onChange={(e) => updateField('calendar_id', e.target.value)}
                disabled={loadingCompanyConfig}
                aria-invalid={Boolean(fieldErrors.calendar_id)}
              >
                <option value="">{t('employees.createForm.selectCalendar')}</option>
                {calendars.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>

            <FormField
              label={t('employees.createForm.workInTime')}
              htmlFor={`${baseId}-win`}
              required
              error={fieldErrors.work_in_time}
              helperText={
                companySettings
                  ? t('employees.createForm.workInHelper', {
                      open: companySettings.checkin_open_time,
                      start: companySettings.work_start,
                    })
                  : t('employees.createForm.loadingSettings')
              }
            >
              <input
                id={`${baseId}-win`}
                type="time"
                className="input-control"
                value={form.work_in_time}
                onChange={(e) => updateField('work_in_time', e.target.value)}
                aria-invalid={Boolean(fieldErrors.work_in_time)}
              />
            </FormField>

            <FormField
              label={t('employees.createForm.workOutTime')}
              htmlFor={`${baseId}-wout`}
              required
              error={fieldErrors.work_out_time}
              helperText={
                companySettings
                  ? t('employees.createForm.workOutHelper', { end: companySettings.work_end })
                  : undefined
              }
            >
              <input
                id={`${baseId}-wout`}
                type="time"
                className="input-control"
                value={form.work_out_time}
                onChange={(e) => updateField('work_out_time', e.target.value)}
                aria-invalid={Boolean(fieldErrors.work_out_time)}
              />
            </FormField>

            <FormField label={t('employees.createForm.contractEndDate')} htmlFor={`${baseId}-cend`}>
              <DateInput
                id={`${baseId}-cend`}
                value={form.contract_end_date}
                onChange={(e) => updateField('contract_end_date', e.target.value)}
              />
            </FormField>
          </div>

          {companySettings && (
            <div className="info-note">
              {t('employees.createForm.companyRulesNote', {
                open: companySettings.checkin_open_time,
                start: companySettings.work_start,
                late: companySettings.late_threshold,
                end: companySettings.work_end,
              })}
            </div>
          )}
        </div>
      ),
    },
  ]

  return (
    <section className="card card-stack" aria-label={t('employees.createForm.ariaLabel')}>
      <div className="card-head">
        <div>
          <h2 className="h2">{t('employees.createForm.title')}</h2>
          <div className="mut">
            {t('employees.createForm.subtitle')}
          </div>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel} disabled={submitting}>
          {t('employees.createForm.backBtn')}
        </button>
      </div>

      {submitError && (
        <ErrorMessage
          title={t('employees.createForm.submitError')}
          error={submitError}
          onDismiss={() => setSubmitError(null)}
          showCode
        />
      )}

      {optionsError && (
        <ErrorMessage
          error={{ message: t('employees.optionsLoadError'), code: optionsError.code }}
          onRetry={retryOptions}
          showCode
        />
      )}

      <StepForm
        steps={steps}
        onSubmit={handleSubmit}
        onCancel={onCancel}
        submitLabel={t('employees.createForm.submitLabel')}
        loading={submitting}
      />
    </section>
  )
}
