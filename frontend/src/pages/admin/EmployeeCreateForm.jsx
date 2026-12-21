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
  ConfirmDialog,
  DateInput,
  ErrorMessage,
  FormField,
  SelectDropdown,
  StatusBadge,
  StepForm,
} from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { calculateInternshipDuration } from '../../utils/internshipDuration.js'
import EmployeeQuickFillDialog from './EmployeeQuickFillDialog.jsx'
import { digitsOnly, parseEmployeeText } from './employeeQuickFill.js'

// จำกัดความยาวตัวเลขตอนพิมพ์ (16 ธ.ค. 2569): เลขบัตรประชาชน 13 หลัก เบอร์โทร 10 หลัก
const NATIONAL_ID_DIGITS = 13
const PHONE_DIGITS = 10

// ช่องของแต่ละขั้นตอน ใช้พาไปขั้นที่มี error ตอนกดบันทึก (ทั้งจากการตรวจหน้าจอและจาก Backend)
const STEP1_FIELDS = new Set([
  'nationality_type', 'national_id', 'passport_no', 'title_prefix', 'gender', 'first_name_th', 'last_name_th',
  'first_name_en', 'last_name_en', 'nickname_th', 'nickname_en', 'birth_date', 'license_no',
])
const STEP3_FIELDS = new Set([
  'company_id', 'team_id', 'position_id', 'location_id', 'work_place', 'job_level', 'employee_type',
  'employment_type', 'manpower_type', 'start_date', 'contract_end_date', 'calendar_id', 'work_in_time',
  'work_out_time', 'supervisor_id',
])

function stepOfField(key) {
  if (STEP1_FIELDS.has(key)) return 0
  if (STEP3_FIELDS.has(key)) return 2
  return 1
}

// ชื่อช่อง (key ของ i18n ใน employees.createForm) สำหรับรายการแจ้งผลการกรอกอัตโนมัติ
// เรียงตามลำดับช่องในฟอร์ม เพื่อให้รายการที่แจ้งอ่านตามหน้าจอได้ (null = ชื่อช่องกำหนดพิเศษ)
const FILL_LABEL_KEYS = {
  national_id: 'nationalId', passport_no: 'passportNo', title_prefix: 'titlePrefix', gender: 'gender',
  first_name_th: 'firstNameTh', last_name_th: 'lastNameTh', first_name_en: 'firstNameEn', last_name_en: 'lastNameEn',
  nickname_th: 'nicknameTh', nickname_en: 'nicknameEn', birth_date: 'birthDate', license_no: 'licenseNo',
  email: 'workEmail', personal_phone: 'personalPhone', personal_email: 'personalEmail', line_id: null,
  registered_address: 'regAddressTitle', current_address: 'curAddressTitle',
  emergency_first_name: 'emFirstName', emergency_last_name: 'emLastName',
  emergency_relationship: 'emRelationship', emergency_phone: 'emPhone',
  team_id: 'team', position_id: 'position', start_date: 'startDate', contract_end_date: 'contractEndDate',
}
const FILL_ORDER = Object.keys(FILL_LABEL_KEYS)
const ADDRESS_LABEL_KEYS = {
  address_line: 'addressLine', subdistrict: 'subdistrict', district: 'district', province: 'province', postal_code: 'postalCode',
}
const ADDRESS_ORDER = Object.keys(ADDRESS_LABEL_KEYS)

/** ลำดับของ key ในฟอร์ม · ช่องย่อยของที่อยู่ (registered_address.province) เรียงตามลำดับช่องที่อยู่ */
function fillOrderOf(key) {
  const [base, sub] = key.split('.')
  const index = FILL_ORDER.indexOf(base)
  return (index === -1 ? FILL_ORDER.length : index) + (sub ? (ADDRESS_ORDER.indexOf(sub) + 1) / 10 : 0)
}

/** key ที่อยู่จาก Backend (current_address_line) → key ในฟอร์ม (current_address.address_line) */
function toFormErrorKey(key) {
  const m = key.match(/^(current|registered)_(address_line|subdistrict|district|province|postal_code|country)$/)
  return m ? `${m[1]}_address.${m[2]}` : key
}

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
    nationality: '',
    university_name: '',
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
    require_attendance: true,
    employee_type: 'พนักงานทดลองงาน',
    employment_type: 'รายเดือน',
    manpower_type: 'ใหม่',
    start_date: '',
    internship_end_date: '',
    contract_end_date: '',
    calendar_id: '',
    work_in_time: '',
    work_out_time: '',
  }
}

export default function EmployeeCreateForm({
  mode = 'permanent',
  isSuperAdmin,
  userCompanyId,
  companies = [],
  teams = [],
  positions = [],
  onCancel,
  onCreated,
  onDirtyChange,
}) {
  const { t, lang } = useLang()
  const isInternMode = mode === 'intern'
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
  const [stepIndex, setStepIndex] = useState(0)

  // กรอบวางข้อมูลรวม: วางข้อความทั้งหมดแล้วระบบกระจายลงช่องที่ตรงกันให้อัตโนมัติ
  const [showQuickFill, setShowQuickFill] = useState(false)
  // รายชื่อช่องที่กรอกอัตโนมัติล่าสุด แสดงใต้แถบขั้นตอน (null = ไม่แสดง)
  const [fillSummary, setFillSummary] = useState(null)
  // ยืนยันก่อนบันทึกและส่งอีเมลเชิญ
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false)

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
    markDirty()
    setForm((prev) => ({
      ...prev,
      same_as_registered: checked,
      current_address: checked ? { ...prev.registered_address } : prev.current_address,
    }))
  }

  /**
   * กระจายข้อความที่วางลงช่องที่ตรงกัน · เติมเฉพาะช่องที่พบข้อมูล ช่องอื่นคงค่าเดิม (ว่างไว้)
   * คืนจำนวนช่องที่กรอก (0 = ไม่พบ pop up จะแสดงคำแนะนำและยังไม่ปิด)
   */
  function handleApplyQuickFill(text) {
    const { values: parsed } = parseEmployeeText(text, {
      teams: filteredTeams,
      positions: filteredPositions,
    })
    // ตัดค่าที่ไม่ตรงกับตัวเลือกของฟอร์มออกก่อน เพื่อให้รายการที่แจ้งตรงกับที่ลงฟอร์มจริง
    const values = { ...parsed }
    if (values.title_prefix && !TITLE_PREFIX_OPTIONS.includes(values.title_prefix)) delete values.title_prefix
    if (values.gender && GENDER_OPTIONS.length && !GENDER_OPTIONS.some((o) => o.value === values.gender)) delete values.gender

    const filledKeys = Object.entries(values).flatMap(([key, value]) =>
      key === 'registered_address' || key === 'current_address'
        ? Object.keys(value).map((sub) => `${key}.${sub}`)
        : [key],
    )
    if (filledKeys.length === 0) return 0

    markDirty()
    setShowQuickFill(false)
    setFillSummary(filledKeys)

    setForm((prev) => {
      const next = { ...prev }
      for (const [key, value] of Object.entries(values)) {
        if (key === 'registered_address' || key === 'current_address') continue
        next[key] = value
      }
      // เลขบัตรประชาชน = คนไทย · พบเฉพาะ Passport = ชาวต่างชาติ (ตรงกับช่องที่ฟอร์มแสดง)
      if (values.national_id) {
        next.nationality_type = 'thai'
        next.passport_no = ''
      } else if (values.passport_no) {
        next.nationality_type = 'foreign'
        next.national_id = ''
      }
      if (values.registered_address) {
        next.registered_address = { ...prev.registered_address, ...values.registered_address }
      }
      if (values.current_address) {
        next.current_address = { ...prev.current_address, ...values.current_address }
        next.same_as_registered = false
      } else if (next.same_as_registered) {
        next.current_address = { ...next.registered_address }
      }
      return next
    })

    // ล้าง error ของช่องที่เพิ่งได้ค่า
    setFieldErrors((prev) => {
      const next = { ...prev }
      for (const [key, value] of Object.entries(values)) {
        if (key === 'registered_address' || key === 'current_address') {
          for (const sub of Object.keys(value)) delete next[`${key}.${sub}`]
        } else {
          delete next[key]
        }
      }
      return next
    })
    return filledKeys.length
  }

  /**
   * ชื่อช่องที่แสดงในรายการแจ้งผล ตามภาษาที่เลือกและลำดับในฟอร์ม
   * ช่องย่อยของที่อยู่รวมเป็นรายการเดียว เช่น "ที่อยู่ตามทะเบียนบ้าน (จังหวัด, รหัสไปรษณีย์)"
   */
  function fillSummaryLabels(keys) {
    const items = []
    const addressGroups = {}
    for (const key of [...keys].sort((a, b) => fillOrderOf(a) - fillOrderOf(b))) {
      const [base, sub] = key.split('.')
      if (sub) {
        if (!addressGroups[base]) {
          addressGroups[base] = []
          items.push({ address: base })
        }
        addressGroups[base].push(t(`employees.createForm.${ADDRESS_LABEL_KEYS[sub]}`))
      } else if (key === 'line_id') {
        items.push('LINE ID')
      } else {
        items.push(FILL_LABEL_KEYS[key] ? t(`employees.createForm.${FILL_LABEL_KEYS[key]}`) : key)
      }
    }
    return items.map((item) =>
      typeof item === 'string'
        ? item
        : `${t(`employees.createForm.${FILL_LABEL_KEYS[item.address]}`)} (${addressGroups[item.address].join(', ')})`,
    )
  }

  // ไม่บังคับกรอกทุกช่อง เว้นว่างแล้วบันทึกได้ (16 ธ.ค. 2569) · ตรวจเฉพาะรูปแบบของช่องที่กรอกแล้ว
  // ช่องว่างที่ระบบต้องใช้ Backend เติมค่าตั้งต้นให้ (EmployeeValidator::applyCreateDefaults)
  function collectStep1Errors() {
    const errors = {}
    const isForeign = form.nationality_type === 'foreign'
    if (!isForeign) {
      const digits = form.national_id.replace(/\D/g, '')
      if (digits && !/^\d{13}$/.test(digits)) {
        errors.national_id = t('employees.createForm.errNationalId')
      }
    } else {
      const passport = form.passport_no.trim()
      if (passport && (passport.length < 6 || passport.length > 20)) {
        errors.passport_no = t('employees.createForm.errPassportNo')
      }
    }

    return errors
  }

  function collectStep2Errors() {
    const errors = {}
    if (form.email.trim() && !form.email.includes('@')) {
      errors.email = t('employees.createForm.errEmail')
    }
    if (form.personal_email.trim() && !form.personal_email.includes('@')) {
      errors.personal_email = t('employees.createForm.errPersonalEmail')
    }

    return errors
  }

  function collectStep3Errors() {
    const errors = {}
    if (isInternMode && form.start_date && form.internship_end_date && form.internship_end_date < form.start_date) {
      errors.internship_end_date = t('employees.createForm.errInternshipEndBeforeStart')
    }
    if (form.work_in_time && form.work_out_time && form.work_out_time <= form.work_in_time) {
      errors.work_out_time = t('employees.createForm.errWorkOutAfterIn')
    }

    return errors
  }

  async function handleSubmit() {
    setSubmitError(null)
    const stepErrors = [collectStep1Errors(), collectStep2Errors(), collectStep3Errors()]
    const firstInvalidStep = stepErrors.findIndex((errors) => Object.keys(errors).length > 0)
    if (firstInvalidStep !== -1) {
      setFieldErrors(Object.assign({}, ...stepErrors))
      setStepIndex(firstInvalidStep)
      setSubmitError({ message: t('employees.createForm.errIncomplete') })
      return
    }
    setFieldErrors({})
    // ถามยืนยันก่อน เพราะบันทึกแล้วระบบส่งอีเมลเชิญทันทีและยกเลิกไม่ได้ (ไม่มีอีเมลบริษัท = บันทึกโดยยังไม่สร้างบัญชี)
    setShowSubmitConfirm(true)
  }

  async function submitEmployee() {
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
          nationality: isForeign ? (form.nationality.trim() || null) : null,
          university_name: isInternMode ? (form.university_name.trim() || null) : null,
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
          // ช่องที่ไม่ได้เลือกส่งเป็น null เพื่อให้ Backend เติมค่าตั้งต้นหรือเว้นว่างไว้
          company_id: form.company_id ? Number(form.company_id) : null,
          team_id: form.team_id ? Number(form.team_id) : null,
          position_id: form.position_id ? Number(form.position_id) : null,
          // ไม่ผูกจุดลงเวลารายคน check in ได้ทุกจุดของบริษัท
          location_id: null,
          work_place: form.work_place,
          require_attendance: form.work_place === 'wfh' ? false : Boolean(form.require_attendance),
          job_level: isInternMode ? null : form.job_level.trim(),
          start_date: form.start_date,
        },
        employment: {
          calendar_id: form.calendar_id ? Number(form.calendar_id) : null,
          role: isInternMode ? 'INTERN' : undefined,
          employee_type: isInternMode ? 'intern' : form.employee_type,
          employment_type: isInternMode ? (form.employment_type === 'unpaid' ? 'unpaid' : 'paid') : form.employment_type,
          manpower_type: isInternMode ? null : form.manpower_type,
          contract_end_date: isInternMode ? null : (form.contract_end_date || null),
          internship_end_date: isInternMode ? (form.internship_end_date || null) : null,
          license_no: form.license_no.trim() || null,
          work_in_time: form.work_in_time,
          work_out_time: form.work_out_time,
        },
      }

      const response = await createEmployee(payload)
      onCreated?.(response)
    } catch (err) {
      // ปิด pop up ยืนยันเพื่อให้เห็นข้อความ error ในฟอร์ม (สำเร็จแล้วฟอร์มทั้งหมดถูกปิดโดยหน้าแม่)
      setShowSubmitConfirm(false)
      const normalized = normalizeEmployeeError(err)
      setSubmitError(normalized)
      if (normalized.errors && Object.keys(normalized.errors).length > 0) {
        const mapped = {}
        for (const [key, messages] of Object.entries(normalized.errors)) {
          mapped[toFormErrorKey(key)] = messages
        }
        setFieldErrors(mapped)
        setStepIndex(Math.min(...Object.keys(mapped).map(stepOfField)))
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
      content: (
        <div>
          <div className="emp-form-grid">
            <FormField label={t('employees.createForm.nationality')} htmlFor={`${baseId}-nat`} error={fieldErrors.nationality_type}>
              <SelectDropdown
                id={`${baseId}-nat`}
                className="input-control"
                value={form.nationality_type}
                onChange={(e) => {
                  const nextNat = e.target.value
                  markDirty()
                  setForm((prev) => ({
                    ...prev,
                    nationality_type: nextNat,
                    nationality: nextNat === 'thai' ? '' : prev.nationality,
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

            {isForeign && (
              <FormField
                label={t('employees.createForm.foreignNationality')}
                htmlFor={`${baseId}-nat-custom`}
                error={fieldErrors.nationality}
              >
                <input
                  id={`${baseId}-nat-custom`}
                  type="text"
                  className="input-control"
                  value={form.nationality}
                  onChange={(e) => updateField('nationality', e.target.value)}
                  placeholder={t('employees.createForm.foreignNationalityPlaceholder')}
                />
              </FormField>
            )}

            {!isForeign ? (
              <FormField
                label={t('employees.createForm.nationalId')}
                htmlFor={`${baseId}-nid`}
                helperText={t('employees.createForm.nationalIdHelper')}
                error={fieldErrors.national_id}
              >
                <input
                  id={`${baseId}-nid`}
                  type="text"
                  inputMode="numeric"
                  className="input-control"
                  value={form.national_id}
                  onChange={(e) => updateField('national_id', digitsOnly(e.target.value, NATIONAL_ID_DIGITS))}
                  placeholder={t('employees.createForm.nationalIdPlaceholder')}
                  aria-invalid={Boolean(fieldErrors.national_id)}
                />
              </FormField>
            ) : (
              <FormField
                label={t('employees.createForm.passportNo')}
                htmlFor={`${baseId}-passport`}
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

            <FormField label={t('employees.createForm.titlePrefix')} htmlFor={`${baseId}-prefix`} error={fieldErrors.title_prefix}>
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

            <FormField label={t('employees.createForm.gender')} htmlFor={`${baseId}-gender`} error={fieldErrors.gender}>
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

            <FormField label={t('employees.createForm.firstNameTh')} htmlFor={`${baseId}-fn-th`} error={fieldErrors.first_name_th}>
              <input
                id={`${baseId}-fn-th`}
                type="text"
                className="input-control"
                value={form.first_name_th}
                onChange={(e) => updateField('first_name_th', e.target.value)}
                aria-invalid={Boolean(fieldErrors.first_name_th)}
              />
            </FormField>

            <FormField label={t('employees.createForm.lastNameTh')} htmlFor={`${baseId}-ln-th`} error={fieldErrors.last_name_th}>
              <input
                id={`${baseId}-ln-th`}
                type="text"
                className="input-control"
                value={form.last_name_th}
                onChange={(e) => updateField('last_name_th', e.target.value)}
                aria-invalid={Boolean(fieldErrors.last_name_th)}
              />
            </FormField>

            <FormField label={t('employees.createForm.firstNameEn')} htmlFor={`${baseId}-fn-en`} error={fieldErrors.first_name_en}>
              <input
                id={`${baseId}-fn-en`}
                type="text"
                className="input-control"
                value={form.first_name_en}
                onChange={(e) => updateField('first_name_en', e.target.value)}
                aria-invalid={Boolean(fieldErrors.first_name_en)}
              />
            </FormField>

            <FormField label={t('employees.createForm.lastNameEn')} htmlFor={`${baseId}-ln-en`} error={fieldErrors.last_name_en}>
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

            <FormField label={t('employees.createForm.birthDate')} htmlFor={`${baseId}-dob`} error={fieldErrors.birth_date}>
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

            {isInternMode && (
              <FormField
                label={t('employees.createForm.universityName')}
                htmlFor={`${baseId}-univ`}
                error={fieldErrors.university_name}
              >
                <input
                  id={`${baseId}-univ`}
                  type="text"
                  className="input-control"
                  value={form.university_name}
                  onChange={(e) => updateField('university_name', e.target.value)}
                  placeholder={t('employees.createForm.universityNamePlaceholder')}
                />
              </FormField>
            )}
          </div>
        </div>
      ),
    },
    {
      id: 'contact',
      title: t('employees.createForm.step2Title'),
      description: t('employees.createForm.step2Desc'),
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
              error={fieldErrors.personal_phone}
            >
              <input
                id={`${baseId}-phone`}
                type="tel"
                inputMode="numeric"
                className="input-control"
                value={form.personal_phone}
                onChange={(e) => updateField('personal_phone', digitsOnly(e.target.value, PHONE_DIGITS))}
                placeholder="08xxxxxxxx"
                aria-invalid={Boolean(fieldErrors.personal_phone)}
              />
            </FormField>

            <FormField
              label={t('employees.createForm.personalEmail')}
              htmlFor={`${baseId}-pemail`}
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
              error={fieldErrors.emergency_phone}
            >
              <input
                id={`${baseId}-em-phone`}
                type="tel"
                inputMode="numeric"
                className="input-control"
                value={form.emergency_phone}
                onChange={(e) => updateField('emergency_phone', digitsOnly(e.target.value, PHONE_DIGITS))}
                placeholder="08xxxxxxxx"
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
      content: (
        <div>
          <div className="emp-form-grid">
            <FormField
              label={t('employees.createForm.company')}
              htmlFor={`${baseId}-company`}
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

            <FormField label={t('employees.createForm.team')} htmlFor={`${baseId}-team`} error={fieldErrors.team_id}>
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

            <FormField label={t('employees.createForm.position')} htmlFor={`${baseId}-pos`} error={fieldErrors.position_id}>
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

            {!isInternMode && (
              <FormField label={t('employees.createForm.employeeType')} htmlFor={`${baseId}-emptype`} error={fieldErrors.employee_type}>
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
            )}

            <FormField label={t('employees.createForm.startDate')} htmlFor={`${baseId}-start`} error={fieldErrors.start_date}>
              <DateInput
                id={`${baseId}-start`}
                value={form.start_date}
                onChange={(e) => updateField('start_date', e.target.value)}
                aria-invalid={Boolean(fieldErrors.start_date)}
              />
            </FormField>

            {isInternMode && (
              <FormField
                label={t('employees.createForm.internshipEndDate')}
                htmlFor={`${baseId}-intern-end`}
                error={fieldErrors.internship_end_date}
                helperText={
                  calculateInternshipDuration(form.start_date, form.internship_end_date, lang)?.label
                    ? `${t('employees.createForm.internshipDurationPreview')}: ${calculateInternshipDuration(form.start_date, form.internship_end_date, lang).label}`
                    : undefined
                }
              >
                <DateInput
                  id={`${baseId}-intern-end`}
                  className="input-control"
                  value={form.internship_end_date}
                  onChange={(e) => updateField('internship_end_date', e.target.value)}
                  aria-invalid={Boolean(fieldErrors.internship_end_date)}
                />
              </FormField>
            )}

            {!isInternMode && (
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
            )}

            {isInternMode ? (
              <FormField label={t('employees.createForm.employmentTypeAria')} htmlFor={`${baseId}-empmode`}>
                <SelectDropdown
                  id={`${baseId}-empmode`}
                  className="input-control"
                  value={form.employment_type === 'unpaid' ? 'unpaid' : 'paid'}
                  onChange={(e) => updateField('employment_type', e.target.value)}
                  aria-label={t('employees.createForm.employmentTypeAria')}
                >
                  <option value="paid">{t('employees.createForm.internPaid')}</option>
                  <option value="unpaid">{t('employees.createForm.internUnpaid')}</option>
                </SelectDropdown>
              </FormField>
            ) : (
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
            )}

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
                onChange={(e) => {
                  const nextPlace = e.target.value
                  updateField('work_place', nextPlace)
                  if (nextPlace === 'wfh') updateField('require_attendance', false)
                }}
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
              label={t('employees.createForm.requireAttendanceLabel')}
              htmlFor={`${baseId}-req-att`}
              helperText={
                form.work_place === 'wfh'
                  ? t('employees.createForm.requireAttendanceWfhNote')
                  : t('employees.createForm.requireAttendanceHelper')
              }
            >
              <SelectDropdown
                id={`${baseId}-req-att`}
                className="input-control"
                value={form.work_place === 'wfh' ? 'no' : form.require_attendance ? 'yes' : 'no'}
                disabled={form.work_place === 'wfh'}
                onChange={(e) => updateField('require_attendance', e.target.value === 'yes')}
              >
                <option value="yes">{t('employees.createForm.requireAttendanceYes')}</option>
                <option value="no">{t('employees.createForm.requireAttendanceNo')}</option>
              </SelectDropdown>
            </FormField>

            <FormField
              label={t('employees.createForm.calendar')}
              htmlFor={`${baseId}-cal`}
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

            {!isInternMode && (
              <FormField label={t('employees.createForm.contractEndDate')} htmlFor={`${baseId}-cend`}>
                <DateInput
                  id={`${baseId}-cend`}
                  value={form.contract_end_date}
                  onChange={(e) => updateField('contract_end_date', e.target.value)}
                />
              </FormField>
            )}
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
        <div className="emp-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowQuickFill(true)}
            aria-haspopup="dialog"
            disabled={submitting}
          >
            {t('employees.createForm.quickFillBtn')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel} disabled={submitting}>
            {t('employees.createForm.backBtn')}
          </button>
        </div>
      </div>

      <EmployeeQuickFillDialog
        open={showQuickFill}
        onApply={handleApplyQuickFill}
        onClose={() => setShowQuickFill(false)}
      />

      <ConfirmDialog
        open={showSubmitConfirm}
        title={t(form.email.trim() ? 'employees.createForm.submitConfirmTitle' : 'employees.createForm.submitConfirmTitleNoEmail')}
        description={
          form.email.trim()
            ? t('employees.createForm.submitConfirmDesc', { email: form.email.trim() })
            : t('employees.createForm.submitConfirmDescNoEmail')
        }
        confirmLabel={t(form.email.trim() ? 'employees.createForm.submitConfirmBtn' : 'employees.createForm.submitConfirmBtnNoEmail')}
        cancelLabel={t('employees.unsavedCancel')}
        loading={submitting}
        onConfirm={submitEmployee}
        onCancel={() => setShowSubmitConfirm(false)}
      />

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
        currentIndex={stepIndex}
        onStepChange={setStepIndex}
        notice={
          fillSummary && (
            <div className="info-note emp-fill-summary" role="status">
              <div>
                <strong>{t('employees.createForm.fillSummaryTitle', { count: fillSummary.length })}</strong>
                <ul className="emp-fill-summary__list">
                  {steps.map((step, index) => {
                    const keys = fillSummary.filter((key) => stepOfField(key.split('.')[0]) === index)
                    if (keys.length === 0) return null
                    return (
                      <li key={step.id}>
                        {t('employees.createForm.fillSummaryStep', { n: index + 1, title: step.title })}{' '}
                        {fillSummaryLabels(keys).join(', ')}
                      </li>
                    )
                  })}
                </ul>
                <div>{t('employees.createForm.fillSummaryNote')}</div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setFillSummary(null)}
                aria-label={t('employees.createForm.fillSummaryCloseAria')}
              >
                {t('common.close')}
              </button>
            </div>
          )
        }
      />
    </section>
  )
}
