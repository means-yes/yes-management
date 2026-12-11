import { useEffect, useId, useMemo, useState } from 'react'
import {
  CREATE_ACCOUNT_ROLE_OPTIONS,
  createEmployee,
  listHolidayCalendars,
  normalizeEmployeeError,
} from '../../api/employees.js'
import { getSystemSettings } from '../../api/settings.js'
import useEmployeeOptions from '../../hooks/useEmployeeOptions.js'
import {
  ErrorMessage,
  FormField,
  StatusBadge,
  StepForm,
} from '../../components/common/index.js'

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
}) {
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

  function handleCompanyChange(nextCompanyId) {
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
        errors.national_id = 'กรุณาระบุเลขประจำตัวประชาชน 13 หลักให้ถูกต้อง'
      }
    } else {
      const passport = form.passport_no.trim()
      if (passport.length < 6 || passport.length > 20) {
        errors.passport_no = 'กรุณาระบุเลขหนังสือเดินทาง (ความยาว 6–20 ตัวอักษร)'
      }
    }
    if (!form.title_prefix) errors.title_prefix = 'กรุณาเลือกคำนำหน้า'
    if (!form.gender) errors.gender = 'กรุณาเลือกเพศ'
    if (!form.first_name_th.trim()) errors.first_name_th = 'กรุณาระบุชื่อ (ภาษาไทย)'
    if (!form.last_name_th.trim()) errors.last_name_th = 'กรุณาระบุนามสกุล (ภาษาไทย)'
    if (!form.first_name_en.trim()) errors.first_name_en = 'กรุณาระบุชื่อ (ภาษาอังกฤษ)'
    if (!form.last_name_en.trim()) errors.last_name_en = 'กรุณาระบุนามสกุล (ภาษาอังกฤษ)'
    if (!form.birth_date) errors.birth_date = 'กรุณาระบุวันเดือนปีเกิด'

    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  function validateStep2() {
    const errors = {}
    if (!form.email.trim() || !form.email.includes('@')) {
      errors.email = 'กรุณาระบุอีเมลบริษัทให้ถูกต้อง'
    }
    if (!['EMP', 'LEAD'].includes(form.role_code)) {
      errors.role_code = 'ขั้นตอนเพิ่มพนักงานเลือกบทบาทเริ่มต้นได้เฉพาะ Employee หรือ Lead เท่านั้น'
    }
    if (!form.personal_phone.trim()) {
      errors.personal_phone = 'กรุณาระบุเบอร์โทรศัพท์มือถือ'
    }
    if (!form.personal_email.trim() || !form.personal_email.includes('@')) {
      errors.personal_email = 'กรุณาระบุอีเมลส่วนตัวให้ถูกต้อง'
    }
    if (!form.registered_address.address_line.trim()) {
      errors['registered_address.address_line'] = 'กรุณาระบุที่อยู่ตามทะเบียนบ้าน'
    }
    if (!form.registered_address.province.trim()) {
      errors['registered_address.province'] = 'กรุณาระบุจังหวัดตามทะเบียนบ้าน'
    }
    if (!form.same_as_registered) {
      if (!form.current_address.address_line.trim()) {
        errors['current_address.address_line'] = 'กรุณาระบุที่อยู่ปัจจุบัน'
      }
      if (!form.current_address.province.trim()) {
        errors['current_address.province'] = 'กรุณาระบุจังหวัดที่อยู่ปัจจุบัน'
      }
    }
    if (!form.emergency_first_name.trim()) {
      errors.emergency_first_name = 'กรุณาระบุชื่อผู้ติดต่อกรณีฉุกเฉิน'
    }
    if (!form.emergency_relationship.trim()) {
      errors.emergency_relationship = 'กรุณาระบุความสัมพันธ์'
    }
    if (!form.emergency_phone.trim()) {
      errors.emergency_phone = 'กรุณาระบุเบอร์ติดต่อกรณีฉุกเฉิน'
    }

    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  function validateStep3() {
    const errors = {}
    if (!form.company_id) errors.company_id = 'กรุณาเลือกบริษัทที่สังกัด'
    if (!form.team_id) errors.team_id = 'กรุณาเลือกทีม / สังกัด'
    if (!form.position_id) errors.position_id = 'กรุณาเลือกตำแหน่งงาน'
    if (!form.employee_type) errors.employee_type = 'กรุณาเลือกประเภทพนักงาน'
    if (!form.start_date) errors.start_date = 'กรุณาระบุวันเริ่มงาน'
    if (!form.calendar_id) errors.calendar_id = 'กรุณาเลือกปฏิทินวันหยุด'
    if (!form.work_in_time) {
      errors.work_in_time = 'กรุณาระบุเวลาเข้างานรายบุคคล'
    } else if (
      companySettings?.checkin_open_time &&
      companySettings?.work_start &&
      (form.work_in_time < companySettings.checkin_open_time ||
        form.work_in_time > companySettings.work_start)
    ) {
      errors.work_in_time = `เวลาเข้างานต้องอยู่ระหว่าง ${companySettings.checkin_open_time} ถึง ${companySettings.work_start} ตามที่บริษัทกำหนด`
    }
    if (!form.work_out_time) {
      errors.work_out_time = 'กรุณาระบุเวลาเลิกงานรายบุคคล'
    } else if (form.work_in_time && form.work_out_time <= form.work_in_time) {
      errors.work_out_time = 'เวลาเลิกงานต้องช้ากว่าเวลาเข้างาน'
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
      title: 'ข้อมูลส่วนตัวและเอกสาร',
      description: 'สัญชาติ เลขเอกสาร ชื่อ–นามสกุล',
      validate: validateStep1,
      content: (
        <div>
          <div className="emp-form-grid">
            <FormField label="สัญชาติ" htmlFor={`${baseId}-nat`} required error={fieldErrors.nationality_type}>
              <select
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
                    {opt.label}
                  </option>
                ))}
              </select>
            </FormField>

            {!isForeign ? (
              <FormField
                label="เลขประจำตัวประชาชน (13 หลัก)"
                htmlFor={`${baseId}-nid`}
                required
                helperText="ระบบจะเข้ารหัสและปกปิดเลขประจำตัวประชาชนอัตโนมัติ"
                error={fieldErrors.national_id}
              >
                <input
                  id={`${baseId}-nid`}
                  type="text"
                  inputMode="numeric"
                  className="input-control"
                  value={form.national_id}
                  onChange={(e) => updateField('national_id', e.target.value)}
                  placeholder="กรอกตัวเลข 13 หลัก"
                  maxLength={17}
                  aria-invalid={Boolean(fieldErrors.national_id)}
                />
              </FormField>
            ) : (
              <FormField
                label="เลขหนังสือเดินทาง (Passport No.)"
                htmlFor={`${baseId}-passport`}
                required
                helperText="ระบบจะเข้ารหัสเลขหนังสือเดินทางและติดตามรอบทดลองงานตามนโยบายบริษัท"
                error={fieldErrors.passport_no}
              >
                <input
                  id={`${baseId}-passport`}
                  type="text"
                  className="input-control"
                  value={form.passport_no}
                  onChange={(e) => updateField('passport_no', e.target.value)}
                  placeholder="เช่น AA0000018"
                  maxLength={20}
                  aria-invalid={Boolean(fieldErrors.passport_no)}
                />
              </FormField>
            )}

            {isForeign && (
              <div className="emp-form-grid__full" style={{ marginBottom: 'var(--space-4)' }}>
                <div className="emp-warn-note">
                  <strong>โหมดพนักงานต่างชาติ (Passport):</strong> ระบบจะใช้เลขหนังสือเดินทางแทนเลขประจำตัวประชาชน
                  และกำหนดรอบการประเมินทดลองงานตามกติกาของบริษัทโดยอัตโนมัติ
                </div>
              </div>
            )}

            <FormField label="คำนำหน้า" htmlFor={`${baseId}-prefix`} required error={fieldErrors.title_prefix}>
              <select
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
              </select>
            </FormField>

            <FormField label="เพศ" htmlFor={`${baseId}-gender`} required error={fieldErrors.gender}>
              <select
                id={`${baseId}-gender`}
                className="input-control"
                value={form.gender}
                onChange={(e) => updateField('gender', e.target.value)}
              >
                {GENDER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="ชื่อ (ภาษาไทย)" htmlFor={`${baseId}-fn-th`} required error={fieldErrors.first_name_th}>
              <input
                id={`${baseId}-fn-th`}
                type="text"
                className="input-control"
                value={form.first_name_th}
                onChange={(e) => updateField('first_name_th', e.target.value)}
                aria-invalid={Boolean(fieldErrors.first_name_th)}
              />
            </FormField>

            <FormField label="นามสกุล (ภาษาไทย)" htmlFor={`${baseId}-ln-th`} required error={fieldErrors.last_name_th}>
              <input
                id={`${baseId}-ln-th`}
                type="text"
                className="input-control"
                value={form.last_name_th}
                onChange={(e) => updateField('last_name_th', e.target.value)}
                aria-invalid={Boolean(fieldErrors.last_name_th)}
              />
            </FormField>

            <FormField label="ชื่อ (ภาษาอังกฤษ)" htmlFor={`${baseId}-fn-en`} required error={fieldErrors.first_name_en}>
              <input
                id={`${baseId}-fn-en`}
                type="text"
                className="input-control"
                value={form.first_name_en}
                onChange={(e) => updateField('first_name_en', e.target.value)}
                aria-invalid={Boolean(fieldErrors.first_name_en)}
              />
            </FormField>

            <FormField label="นามสกุล (ภาษาอังกฤษ)" htmlFor={`${baseId}-ln-en`} required error={fieldErrors.last_name_en}>
              <input
                id={`${baseId}-ln-en`}
                type="text"
                className="input-control"
                value={form.last_name_en}
                onChange={(e) => updateField('last_name_en', e.target.value)}
                aria-invalid={Boolean(fieldErrors.last_name_en)}
              />
            </FormField>

            <FormField label="ชื่อเล่น (ภาษาไทย)" htmlFor={`${baseId}-nn-th`}>
              <input
                id={`${baseId}-nn-th`}
                type="text"
                className="input-control"
                value={form.nickname_th}
                onChange={(e) => updateField('nickname_th', e.target.value)}
              />
            </FormField>

            <FormField label="ชื่อเล่น (ภาษาอังกฤษ)" htmlFor={`${baseId}-nn-en`}>
              <input
                id={`${baseId}-nn-en`}
                type="text"
                className="input-control"
                value={form.nickname_en}
                onChange={(e) => updateField('nickname_en', e.target.value)}
              />
            </FormField>

            <FormField label="วันเดือนปีเกิด" htmlFor={`${baseId}-dob`} required error={fieldErrors.birth_date}>
              <input
                id={`${baseId}-dob`}
                type="date"
                className="input-control"
                value={form.birth_date}
                onChange={(e) => updateField('birth_date', e.target.value)}
                aria-invalid={Boolean(fieldErrors.birth_date)}
              />
            </FormField>

            <FormField
              label="เลขที่ใบขับขี่"
              htmlFor={`${baseId}-license`}
              helperText="ไม่บังคับ — ระบบจะจัดเก็บแบบเข้ารหัส"
            >
              <input
                id={`${baseId}-license`}
                type="text"
                className="input-control"
                value={form.license_no}
                onChange={(e) => updateField('license_no', e.target.value)}
                placeholder="ระบุหากมี"
              />
            </FormField>
          </div>
        </div>
      ),
    },
    {
      id: 'contact',
      title: 'การติดต่อ ที่อยู่ และบัญชีผู้ใช้',
      description: 'สร้างบัญชีผู้ใช้ ที่อยู่ และผู้ติดต่อฉุกเฉิน',
      validate: validateStep2,
      content: (
        <div>
          {/* กล่องสร้างบัญชีผู้ใช้พร้อมกัน */}
          <div className="emp-sec-box">
            <div className="emp-sec-box__head">
              <h4 className="emp-sec-box__title">สร้างบัญชีผู้ใช้งานและส่งอีเมลยืนยันอัตโนมัติ</h4>
              <StatusBadge variant="info" label="รวมไว้ในขั้นตอนเพิ่มพนักงาน" showDot={false} />
            </div>

            <div className="emp-form-grid">
              <FormField
                label="อีเมลบริษัท (ใช้เข้าสู่ระบบ)"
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
                label="บทบาทเริ่มต้น (Role)"
                htmlFor={`${baseId}-role`}
                required
                error={fieldErrors.role_code}
              >
                <select
                  id={`${baseId}-role`}
                  className="input-control"
                  value={form.role_code}
                  onChange={(e) => updateField('role_code', e.target.value)}
                  aria-invalid={Boolean(fieldErrors.role_code)}
                >
                  {CREATE_ACCOUNT_ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>

            <div className="mut">
              ระบบจะส่งลิงก์ยืนยันอีเมลเพื่อให้พนักงานตั้งรหัสผ่านด้วยตนเอง (การกำหนดบทบาท HR, Admin หรือ Super
              admin ให้ดำเนินการผ่านหน้าบัญชีผู้ใช้ตามสิทธิ์)
            </div>
          </div>

          <h4 className="emp-section-title">ข้อมูลการติดต่อส่วนตัว</h4>
          <div className="emp-form-grid">
            <FormField
              label="เบอร์โทรศัพท์มือถือ"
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
              label="อีเมลส่วนตัว"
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

          <h4 className="emp-section-title">ที่อยู่ตามทะเบียนบ้าน</h4>
          <div className="emp-address-grid">
            <div className="emp-form-grid__full">
              <FormField
                label="บ้านเลขที่ / อาคาร / ซอย / ถนน"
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
            <FormField label="แขวง / ตำบล" htmlFor={`${baseId}-reg-sub`}>
              <input
                id={`${baseId}-reg-sub`}
                type="text"
                className="input-control"
                value={form.registered_address.subdistrict}
                onChange={(e) => updateAddress('registered_address', 'subdistrict', e.target.value)}
              />
            </FormField>
            <FormField label="เขต / อำเภอ" htmlFor={`${baseId}-reg-dist`}>
              <input
                id={`${baseId}-reg-dist`}
                type="text"
                className="input-control"
                value={form.registered_address.district}
                onChange={(e) => updateAddress('registered_address', 'district', e.target.value)}
              />
            </FormField>
            <FormField
              label="จังหวัด"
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
            <FormField label="รหัสไปรษณีย์" htmlFor={`${baseId}-reg-zip`}>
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
              ที่อยู่ปัจจุบัน
            </h4>
            <label className="emp-chk-inline">
              <input
                type="checkbox"
                checked={form.same_as_registered}
                onChange={(e) => handleToggleSameAddress(e.target.checked)}
              />
              <span>เหมือนที่อยู่ตามทะเบียนบ้าน</span>
            </label>
          </div>

          {!form.same_as_registered && (
            <div className="emp-address-grid">
              <div className="emp-form-grid__full">
                <FormField
                  label="บ้านเลขที่ / อาคาร / ซอย / ถนน"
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
              <FormField label="แขวง / ตำบล" htmlFor={`${baseId}-cur-sub`}>
                <input
                  id={`${baseId}-cur-sub`}
                  type="text"
                  className="input-control"
                  value={form.current_address.subdistrict}
                  onChange={(e) => updateAddress('current_address', 'subdistrict', e.target.value)}
                />
              </FormField>
              <FormField label="เขต / อำเภอ" htmlFor={`${baseId}-cur-dist`}>
                <input
                  id={`${baseId}-cur-dist`}
                  type="text"
                  className="input-control"
                  value={form.current_address.district}
                  onChange={(e) => updateAddress('current_address', 'district', e.target.value)}
                />
              </FormField>
              <FormField
                label="จังหวัด"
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
              <FormField label="รหัสไปรษณีย์" htmlFor={`${baseId}-cur-zip`}>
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

          <h4 className="emp-section-title">ผู้ติดต่อกรณีฉุกเฉิน</h4>
          <div className="emp-form-grid">
            <FormField
              label="ชื่อผู้ติดต่อกรณีฉุกเฉิน"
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

            <FormField label="นามสกุลผู้ติดต่อกรณีฉุกเฉิน" htmlFor={`${baseId}-em-ln`}>
              <input
                id={`${baseId}-em-ln`}
                type="text"
                className="input-control"
                value={form.emergency_last_name}
                onChange={(e) => updateField('emergency_last_name', e.target.value)}
              />
            </FormField>

            <FormField
              label="ความสัมพันธ์"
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
                placeholder="เช่น บิดา มารดา คู่สมรส"
                aria-invalid={Boolean(fieldErrors.emergency_relationship)}
              />
            </FormField>

            <FormField
              label="เบอร์โทรศัพท์ติดต่อฉุกเฉิน"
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
      title: 'องค์กรและการจ้างงาน',
      description: 'สังกัดบริษัท ทีม ตำแหน่ง และเวลาทำงาน',
      validate: validateStep3,
      content: (
        <div>
          <div className="emp-form-grid">
            <FormField
              label="บริษัทที่สังกัด"
              htmlFor={`${baseId}-company`}
              required
              error={fieldErrors.company_id}
              helperText={!isSuperAdmin ? 'ล็อกตามบริษัทที่บัญชีของท่านสังกัด' : undefined}
            >
              <select
                id={`${baseId}-company`}
                className="input-control"
                value={form.company_id}
                disabled={!isSuperAdmin}
                onChange={(e) => handleCompanyChange(e.target.value)}
                aria-invalid={Boolean(fieldErrors.company_id)}
              >
                <option value="">-- เลือกบริษัทและสาขา --</option>
                {companies.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} — {c.branch}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="เบอร์ติดต่อที่ทำงาน (Auto-fill จากบริษัท)" htmlFor={`${baseId}-wphone`}>
              <input
                id={`${baseId}-wphone`}
                type="text"
                className="input-control emp-readonly-input"
                value={selectedCompany?.phone || '-'}
                readOnly
              />
            </FormField>

            <div className="emp-form-grid__full">
              <FormField label="ที่อยู่ที่ทำงาน / สาขา (Auto-fill จากบริษัท)" htmlFor={`${baseId}-waddr`}>
                <input
                  id={`${baseId}-waddr`}
                  type="text"
                  className="input-control emp-readonly-input"
                  value={selectedCompany?.address || '-'}
                  readOnly
                />
              </FormField>
            </div>

            <FormField label="ทีม / สังกัด" htmlFor={`${baseId}-team`} required error={fieldErrors.team_id}>
              <select
                id={`${baseId}-team`}
                className="input-control"
                value={form.team_id}
                onChange={(e) => updateField('team_id', e.target.value)}
                aria-invalid={Boolean(fieldErrors.team_id)}
              >
                <option value="">-- เลือกทีม --</option>
                {filteredTeams.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    {t.name}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="ตำแหน่งงาน" htmlFor={`${baseId}-pos`} required error={fieldErrors.position_id}>
              <select
                id={`${baseId}-pos`}
                className="input-control"
                value={form.position_id}
                onChange={(e) => updateField('position_id', e.target.value)}
                aria-invalid={Boolean(fieldErrors.position_id)}
              >
                <option value="">-- เลือกตำแหน่งงาน --</option>
                {filteredPositions.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="ประเภทพนักงาน" htmlFor={`${baseId}-emptype`} required error={fieldErrors.employee_type}>
              <select
                id={`${baseId}-emptype`}
                className="input-control"
                value={form.employee_type}
                onChange={(e) => updateField('employee_type', e.target.value)}
              >
                {EMPLOYEE_TYPE_OPTIONS.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="วันเริ่มงาน" htmlFor={`${baseId}-start`} required error={fieldErrors.start_date}>
              <input
                id={`${baseId}-start`}
                type="date"
                className="input-control"
                value={form.start_date}
                onChange={(e) => updateField('start_date', e.target.value)}
                aria-invalid={Boolean(fieldErrors.start_date)}
              />
            </FormField>

            <FormField label="ระดับตำแหน่ง (Job Level)" htmlFor={`${baseId}-level`}>
              <select
                id={`${baseId}-level`}
                className="input-control"
                value={form.job_level}
                onChange={(e) => updateField('job_level', e.target.value)}
              >
                {JOB_LEVEL_OPTIONS.map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="ประเภทการจ้างงาน / อัตรากำลัง" htmlFor={`${baseId}-empmode`}>
              <div className="emp-address-grid">
                <select
                  id={`${baseId}-empmode`}
                  className="input-control"
                  value={form.employment_type}
                  onChange={(e) => updateField('employment_type', e.target.value)}
                  aria-label="ประเภทการจ้างงาน"
                >
                  {EMPLOYMENT_TYPE_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <select
                  className="input-control"
                  value={form.manpower_type}
                  onChange={(e) => updateField('manpower_type', e.target.value)}
                  aria-label="ประเภทอัตรากำลัง"
                >
                  {MANPOWER_TYPE_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </FormField>

            <FormField
              label="สถานที่ทำงาน"
              htmlFor={`${baseId}-loc`}
              helperText={
                form.work_place === 'wfh'
                  ? 'Work From Home: check in ได้จากทุกที่ ไม่ตรวจ Wi‑Fi และ GPS แต่ยังคิดสายตามกติกาบริษัท'
                  : 'พนักงาน check in ได้ทุกจุดลงเวลาของบริษัท ซึ่งตั้งไว้ในหน้าองค์กร'
              }
            >
              <select
                id={`${baseId}-loc`}
                className="input-control"
                value={form.work_place}
                onChange={(e) => updateField('work_place', e.target.value)}
              >
                {(empOptions.work_places.length ? empOptions.work_places : [{ value: 'office', label: 'บริษัทที่สังกัด' }]).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.value === 'office' && selectedCompany
                      ? [selectedCompany.name, selectedCompany.branch].filter(Boolean).join(' — ')
                      : o.label}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField
              label="ปฏิทินวันหยุด"
              htmlFor={`${baseId}-cal`}
              required
              error={fieldErrors.calendar_id}
              helperText={loadingCompanyConfig ? 'กำลังโหลดปฏิทินของบริษัท...' : undefined}
            >
              <select
                id={`${baseId}-cal`}
                className="input-control"
                value={form.calendar_id}
                onChange={(e) => updateField('calendar_id', e.target.value)}
                disabled={loadingCompanyConfig}
                aria-invalid={Boolean(fieldErrors.calendar_id)}
              >
                <option value="">-- เลือกปฏิทินวันหยุด --</option>
                {calendars.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField
              label="เวลาเข้างานรายบุคคล (work_in_time)"
              htmlFor={`${baseId}-win`}
              required
              error={fieldErrors.work_in_time}
              helperText={
                companySettings
                  ? `ช่วงเวลาเข้างานที่บริษัทอนุญาต: ${companySettings.checkin_open_time} – ${companySettings.work_start}`
                  : 'กำลังโหลดค่าเริ่มต้นจากกติกาบริษัท...'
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
              label="เวลาเลิกงานรายบุคคล (work_out_time)"
              htmlFor={`${baseId}-wout`}
              required
              error={fieldErrors.work_out_time}
              helperText={
                companySettings
                  ? `เวลาเลิกงานมาตรฐานของบริษัท: ${companySettings.work_end}`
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

            <FormField label="วันสิ้นสุดสัญญาจ้าง (ถ้ามี)" htmlFor={`${baseId}-cend`}>
              <input
                id={`${baseId}-cend`}
                type="date"
                className="input-control"
                value={form.contract_end_date}
                onChange={(e) => updateField('contract_end_date', e.target.value)}
              />
            </FormField>
          </div>

          {companySettings && (
            <div className="info-note">
              กติกาเวลาทำงานของบริษัทที่เลือก: เปิดรับลงเวลา {companySettings.checkin_open_time} ·
              เวลาเข้างานมาตรฐาน {companySettings.work_start} · เกณฑ์สาย {companySettings.late_threshold} ·
              เวลาเลิกงานมาตรฐาน {companySettings.work_end} (อ่านค่าจากตั้งค่าระบบอัตโนมัติ)
            </div>
          )}
        </div>
      ),
    },
  ]

  return (
    <section className="card card-stack" aria-label="ฟอร์มเพิ่มพนักงานใหม่">
      <div className="card-head">
        <div>
          <h2 className="h2">เพิ่มพนักงานใหม่ (3 ขั้นตอน)</h2>
          <div className="mut">
            ระบบจะสร้างรหัสพนักงานรูปแบบ YESxxx อัตโนมัติ เข้ารหัสข้อมูลเอกสารลับ
            และส่งอีเมลยืนยันตัวตนให้พนักงานทันที
          </div>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel} disabled={submitting}>
          ← กลับไปรายชื่อพนักงาน
        </button>
      </div>

      {submitError && (
        <ErrorMessage
          title="ไม่สามารถบันทึกข้อมูลพนักงานได้"
          error={submitError}
          onDismiss={() => setSubmitError(null)}
          showCode
        />
      )}

      {optionsError && (
        <ErrorMessage
          error={{ message: 'โหลดตัวเลือกของฟอร์มพนักงานไม่สำเร็จ กรุณาลองใหม่อีกครั้ง', code: optionsError.code }}
          onRetry={retryOptions}
          showCode
        />
      )}

      <StepForm
        steps={steps}
        onSubmit={handleSubmit}
        onCancel={onCancel}
        submitLabel="บันทึกพนักงานและส่งอีเมลเชิญ"
        loading={submitting}
      />
    </section>
  )
}
