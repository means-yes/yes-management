import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  optionLabel,
  getEmployee,
  listHolidayCalendars,
  normalizeEmployeeError,
  updateEmployee,
} from '../../api/employees.js'
import useEmployeeOptions from '../../hooks/useEmployeeOptions.js'
import {
  adjustEmployeeLeaveQuota,
  formatDays,
  normalizeLeaveQuotaError,
  quotaUnpaidSummary,
  roundHalfDay,
} from '../../api/leaveQuota.js'
import { getSystemSettings } from '../../api/settings.js'
import { ConfirmDialog, DateInput, EmployeeAvatar, ErrorMessage, FormField, StatusBadge, SelectDropdown } from '../../components/common/index.js'
import LeaveQuotaTable from '../../components/leave/LeaveQuotaTable.jsx'
import { ROLES } from '../../config/navigation.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import ConvertEmployeeTypeDialog from './ConvertEmployeeTypeDialog.jsx'
import EmployeeQuickFillDialog from './EmployeeQuickFillDialog.jsx'
import { parseEmployeeText } from './employeeQuickFill.js'
import { formatDate } from '../attendanceFormat.js'
import { applyTitleGenderSync, prefixOptionsForGender } from '../../utils/titleGender.js'
import { formatEmployeeDisplayName } from '../../utils/employeeName.js'
import { durationText } from '../../utils/durationText.js'
import { calculateInternshipDuration, internshipEndDate, roundInternship } from '../../utils/internshipDuration.js'

const BASE_DETAIL_TABS = [
  { id: 'personal', labelKey: 'employees.detailModal.tabPersonal' },
  { id: 'contact', labelKey: 'employees.detailModal.tabContact' },
  { id: 'org', labelKey: 'employees.detailModal.tabOrg' },
]

const ADDRESS_KEYS = ['country', 'address_line', 'subdistrict', 'district', 'province', 'postal_code']

/**
 * ช่วงฝึกงานตามค่าที่กำลังแก้ในฟอร์ม ให้ตัวเลขเปลี่ยนทันทีก่อนกดบันทึก (ผู้ใช้สั่ง 23 ธ.ค. 2569)
 * กติกาเดียวกับ Backend (EmployeeValidator::applyInternFields): วันเริ่มฝึกงานเป็นวันเดียวกับวันเริ่มงานเสมอ
 * รวมคนที่แปลงมา (ผู้ใช้สั่ง 24 ธ.ค. 2569 · IN39) · แบบตามค่าบริษัทคำนวณวันสิ้นสุดใหม่เมื่อวันเริ่มเลื่อนหรือเปลี่ยนวิธีกำหนด
 */
function internshipFromForm(detail, form, companyDays) {
  const stored = detail?.employment || {}
  const storedStart = stored.internship_start_date || ''
  if (!form) return { start: storedStart, end: stored.internship_end_date || '' }
  const moved = Boolean(form.start_date) && form.start_date !== storedStart
  const start = moved ? form.start_date : storedStart
  if (form.internship_end_mode === 'custom') return { start, end: form.internship_end_date || '' }
  const recalculated = moved || stored.internship_end_mode === 'custom'
  return { start, end: recalculated ? internshipEndDate(start, companyDays) : stored.internship_end_date || '' }
}

function buildFormFromDetail(detail) {
  const form = buildFormFields(detail)
  // ติ๊ก "เหมือนที่อยู่ตามทะเบียนบ้าน" ให้เองเมื่อที่อยู่ปัจจุบันตรงกับที่อยู่ตามทะเบียนทุกช่อง (เหมือนฟอร์มเพิ่มพนักงาน)
  form.same_as_registered = ADDRESS_KEYS.every(
    (key) => form.registered_address[key].trim() === form.current_address[key].trim(),
  )
  return form
}

function buildFormFields(detail) {
  return {
    // ช่องที่ยังว่างคงว่างไว้ ไม่เติมค่าเอง (หน้าแก้ไขไม่บังคับกรอก 16 ธ.ค. 2569)
    // สัญชาติไทย / ต่างชาติแก้ได้ พร้อมระบุสัญชาติของคนต่างชาติ (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan E13)
    nationality_type: detail.profile?.nationality_type === 'foreign' ? 'foreign' : 'thai',
    nationality: detail.profile?.nationality || '',
    title_prefix: detail.profile?.title_prefix || '',
    first_name_th: detail.profile?.first_name_th || '',
    last_name_th: detail.profile?.last_name_th || '',
    first_name_en: detail.profile?.first_name_en || '',
    last_name_en: detail.profile?.last_name_en || '',
    nickname_th: detail.profile?.nickname_th || '',
    nickname_en: detail.profile?.nickname_en || '',
    gender: detail.profile?.gender || '',
    birth_date: detail.profile?.birth_date || '',
    license_no: detail.sensitive_fields?.license_no || '',
    personal_phone: detail.contact?.personal_phone || '',
    work_phone: detail.contact?.work_phone || '',
    personal_email: detail.contact?.personal_email || '',
    work_email: detail.account?.email || '',
    line_id: detail.contact?.line_id || '',
    registered_address: {
      country: detail.addresses?.registered?.country || 'Thailand',
      address_line: detail.addresses?.registered?.address_line || '',
      subdistrict: detail.addresses?.registered?.subdistrict || '',
      district: detail.addresses?.registered?.district || '',
      province: detail.addresses?.registered?.province || '',
      postal_code: detail.addresses?.registered?.postal_code || '',
    },
    current_address: {
      country: detail.addresses?.current?.country || 'Thailand',
      address_line: detail.addresses?.current?.address_line || '',
      subdistrict: detail.addresses?.current?.subdistrict || '',
      district: detail.addresses?.current?.district || '',
      province: detail.addresses?.current?.province || '',
      postal_code: detail.addresses?.current?.postal_code || '',
    },
    emergency_first_name: detail.emergency_contact?.first_name || '',
    emergency_last_name: detail.emergency_contact?.last_name || '',
    emergency_relationship: detail.emergency_contact?.relationship || '',
    emergency_phone: detail.emergency_contact?.phone || '',
    team_id: detail.org?.team_id ? String(detail.org.team_id) : '',
    position_id: detail.org?.position_id ? String(detail.org.position_id) : '',
    location_id: detail.org?.location_id ? String(detail.org.location_id) : '',
    work_place: detail.org?.work_place || 'office',
    require_attendance:
      detail.org?.require_attendance !== false &&
      detail.employment?.require_attendance !== false &&
      detail.org?.work_place !== 'wfh',
    job_level: detail.org?.job_level || '',
    start_date: detail.org?.start_date || '',
    calendar_id: detail.employment?.calendar_id ? String(detail.employment.calendar_id) : '',
    employee_type: detail.employment?.employee_type || 'พนักงานประจำ',
    employment_type: detail.employment?.employment_type || 'รายเดือน',
    // วันสิ้นสุดการฝึกงานของ Intern แก้ทีหลังได้ (22 ธ.ค. 2569 · IN30) auto = ตามค่าบริษัท · custom = เลือกเอง ว่าง = ยังไม่ทราบ
    internship_end_mode: detail.employment?.internship_end_mode === 'custom' ? 'custom' : 'auto',
    internship_end_date: detail.employment?.internship_end_date || '',
    work_in_time: detail.employment?.work_in_time || '',
    work_out_time: detail.employment?.work_out_time || '',
  }
}

export default function EmployeeDetailModal({
  employeeId,
  canManage,
  isSuperAdmin = false,
  currentUser = null,
  teams = [],
  positions = [],
  onClose,
  onSaved,
  onRequestTransfer,
  onRequestResign,
  onRequestForceDelete,
}) {
  if (!employeeId) return null
  return (
    <EmployeeDetailModalContent
      key={employeeId}
      employeeId={employeeId}
      canManage={canManage}
      isSuperAdmin={isSuperAdmin}
      currentUser={currentUser}
      teams={teams}
      positions={positions}
      onClose={onClose}
      onSaved={onSaved}
      onRequestTransfer={onRequestTransfer}
      onRequestResign={onRequestResign}
      onRequestForceDelete={onRequestForceDelete}
    />
  )
}

function EmployeeDetailModalContent({
  employeeId,
  canManage,
  isSuperAdmin,
  currentUser,
  teams,
  positions,
  onClose,
  onSaved,
  onRequestTransfer,
  onRequestResign,
  onRequestForceDelete,
}) {
  const { t } = useLang()
  // ตัวเลือกจาก Backend (GET /v1/employees/options) ไม่ hard-code ในหน้าจอ · แสดงผลเป็น text ตามภาษาที่เลือก
  const { options: empOptions } = useEmployeeOptions()
  const TITLE_PREFIX_OPTIONS = empOptions.title_prefixes.map((o) => o.value)
  const GENDER_OPTIONS = empOptions.genders
  const EMPLOYEE_TYPE_OPTIONS = empOptions.employee_types.map((o) => o.label)
  const EMPLOYMENT_TYPE_OPTIONS = empOptions.employment_types.map((o) => o.label)
  const optionText = (list, label) => empOptions[list].find((o) => o.label === label)?.text || label
  const baseId = useId()
  const titleId = `${baseId}-title`
  const closeBtnRef = useRef(null)
  useBodyScrollLock(true)
  // ปิดเมื่อกดและปล่อยเมาส์ที่พื้นหลังเท่านั้น · ลากเลือกข้อความจากในกรอบแล้วปล่อยนอกกรอบต้องไม่ปิด (18 ธ.ค. 2569)
  const pressedOnBackdropRef = useRef(false)

  const [detail, setDetail] = useState(null)
  const [form, setForm] = useState(null)
  const [activeTab, setActiveTab] = useState('personal')
  const [revealSensitive, setRevealSensitive] = useState(false)

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [reloadTick, setReloadTick] = useState(0)

  const [companySettings, setCompanySettings] = useState(null)
  const [calendars, setCalendars] = useState([])

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [showQuickFill, setShowQuickFill] = useState(false)
  const [showConvert, setShowConvert] = useState(false)
  const [fillSummary, setFillSummary] = useState(null)

  // นักศึกษาฝึกงาน (21 ธ.ค. 2569): เลือกจากช่องประเภทพนักงานไม่ได้ ต้องใช้ปุ่มแปลงประเภท (เปลี่ยน role ของบัญชีพร้อมกัน)
  // ช่องของ Intern แสดงประเภทเดิมและแก้ไม่ได้ · ฟังก์ชันที่ประกาศภายหลังใช้ detail จึงอ่านผ่านตัวแปรนี้
  const isIntern = Boolean(detail?.employment?.is_intern)
  const internTypeLabel = empOptions.employee_types.find((o) => o.value === 'intern')?.label
  const regularTypeOptions = EMPLOYEE_TYPE_OPTIONS.filter((label) => label !== internTypeLabel)
  const typeOptions = isIntern ? EMPLOYEE_TYPE_OPTIONS : regularTypeOptions

  // State สำหรับแท็บที่ 4: โควตาวันลา (เฉพาะ canManage === true)
  const [adjustTarget, setAdjustTarget] = useState(null)
  const [adjustYear, setAdjustYear] = useState(null)
  const [adjustMode, setAdjustMode] = useState('delta')
  const [adjustValue, setAdjustValue] = useState('')
  const [adjustReason, setAdjustReason] = useState('')
  const [adjustFieldErrors, setAdjustFieldErrors] = useState({})
  const [adjustSaving, setAdjustSaving] = useState(false)
  const [adjustError, setAdjustError] = useState(null)
  const [adjustSuccess, setAdjustSuccess] = useState('')
  const [quotaRefreshKey, setQuotaRefreshKey] = useState(0)

  const isBusy = saving || adjustSaving

  // เผลอคลิกพื้นหลังหรือกด Esc ขณะมีการแก้ที่ยังไม่บันทึก ให้ถามยืนยันก่อนปิด (ผู้ใช้สั่ง 22 ธ.ค. 2569)
  // เทียบฟอร์มกับค่าที่สร้างจากข้อมูลล่าสุดของ Backend · รวมช่องปรับโควตาวันลาที่กรอกค้างไว้ · ปุ่มยกเลิกยังปิดได้ทันที
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false)
  const initialFormJson = useMemo(() => (detail ? JSON.stringify(buildFormFromDetail(detail)) : null), [detail])
  const isDirty =
    (form !== null && initialFormJson !== null && JSON.stringify(form) !== initialFormJson) ||
    (adjustTarget !== null && (String(adjustValue).trim() !== '' || adjustReason.trim() !== ''))

  // ส่งวิธีกำหนดวันสิ้นสุดการฝึกงานเฉพาะเมื่อแก้จริง (22 ธ.ค. 2569)
  const storedEndMode = detail?.employment?.internship_end_mode === 'custom' ? 'custom' : 'auto'
  const internshipEndChanged =
    form !== null &&
    detail !== null &&
    (form.internship_end_mode !== storedEndMode ||
      (form.internship_end_mode === 'custom' && (form.internship_end_date || '') !== (detail.employment?.internship_end_date || '')))

  const internship = internshipFromForm(detail, form, companySettings?.internship_days)
  const internshipDuration = calculateInternshipDuration(internship.start, internship.end)

  function requestClose() {
    if (isDirty) {
      setShowDiscardConfirm(true)
    } else {
      onClose?.()
    }
  }

  const requestCloseRef = useRef(requestClose)
  useEffect(() => {
    requestCloseRef.current = requestClose
  })

  useEffect(() => {
    closeBtnRef.current?.focus()
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !isBusy && !showQuickFill && !showConvert && !showDiscardConfirm) {
        requestCloseRef.current()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isBusy, showQuickFill, showConvert, showDiscardConfirm])

  useEffect(() => {
    let cancelled = false

    getEmployee(employeeId)
      .then(async (res) => {
        if (cancelled) return
        const data = res?.data || null
        setDetail(data)
        if (data) {
          setForm(buildFormFromDetail(data))
          if (canManage && data.org?.company_id) {
            try {
              const [settingsRes, calRes] = await Promise.all([
                getSystemSettings(data.org.company_id),
                listHolidayCalendars(data.org.company_id),
              ])
              if (!cancelled) {
                setCompanySettings(settingsRes?.data || null)
                setCalendars(calRes?.data || [])
              }
            } catch {
              // ไม่บล็อกการแสดงรายละเอียดหากโหลด settings/calendars ไม่สำเร็จ
            }
          }
        }
      })
      .catch((err) => {
        if (cancelled) return
        setLoadError(normalizeEmployeeError(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [employeeId, canManage, reloadTick])

  const companyId = detail?.org?.company_id

  const companyTeams = useMemo(
    () => teams.filter((t) => !companyId || Number(t.company_id) === Number(companyId)),
    [teams, companyId],
  )
  const companyPositions = useMemo(
    () => positions.filter((p) => !companyId || Number(p.company_id) === Number(companyId)),
    [positions, companyId],
  )

  function handleTabChange(nextTab) {
    setActiveTab(nextTab)
    setRevealSensitive(false)
  }

  /** กระจายข้อความที่วางลงช่องที่ตรงกัน (เหมือนหน้า Add Employee) */
  function handleApplyQuickFill(text) {
    const { values: parsed } = parseEmployeeText(text, {
      teams: companyTeams,
      positions: companyPositions,
    })
    const values = { ...parsed }
    if (values.title_prefix && !TITLE_PREFIX_OPTIONS.includes(values.title_prefix)) delete values.title_prefix
    if (values.gender && GENDER_OPTIONS.length && !GENDER_OPTIONS.some((o) => o.value === values.gender)) {
      delete values.gender
    }
    if (values.email) {
      values.work_email = values.email
      delete values.email
    }

    const allowedKeys = form ? new Set(Object.keys(form)) : new Set()
    const filtered = {}
    for (const [key, value] of Object.entries(values)) {
      if (key === 'registered_address' || key === 'current_address' || allowedKeys.has(key)) {
        filtered[key] = value
      }
    }

    const filledKeys = Object.entries(filtered).flatMap(([key, value]) =>
      key === 'registered_address' || key === 'current_address'
        ? Object.keys(value).map((sub) => `${key}.${sub}`)
        : [key],
    )
    if (filledKeys.length === 0) return 0

    setShowQuickFill(false)
    setFillSummary(filledKeys)
    setForm((prev) => {
      if (!prev) return prev
      const next = { ...prev }
      for (const [key, value] of Object.entries(filtered)) {
        if (key === 'registered_address' || key === 'current_address') continue
        next[key] = value
      }
      if (filtered.registered_address) {
        next.registered_address = { ...prev.registered_address, ...filtered.registered_address }
      }
      if (filtered.current_address) {
        next.current_address = { ...prev.current_address, ...filtered.current_address }
        next.same_as_registered = false
      } else if (next.same_as_registered) {
        next.current_address = { ...next.registered_address }
      }
      return next
    })
    return filledKeys.length
  }

  const isSelf =
    Boolean(detail) &&
    (detail.account?.id === currentUser?.id ||
      detail.user_id === currentUser?.id ||
      detail.employee_code === currentUser?.employee_code)
  const canTransfer =
    canManage &&
    detail?.status === 'active' &&
    !isSelf &&
    typeof onRequestTransfer === 'function'
  // ซ่อนระหว่างมีคำขอลาออกเปิดอยู่
  const canResign =
    canManage &&
    detail?.status === 'active' &&
    !isSelf &&
    !detail?.resignation &&
    typeof onRequestResign === 'function'
  const canForceDelete =
    isSuperAdmin &&
    !isSelf &&
    detail?.account?.role !== ROLES.SA &&
    typeof onRequestForceDelete === 'function'

  // ย้ายบริษัท ลาออก และลบถาวร แยกไว้ในแท็บสุดท้าย กันเผลอกดขณะแก้ข้อมูล (ผู้ใช้สั่ง 25 ธ.ค. 2569)
  const detailTabs = [
    ...BASE_DETAIL_TABS,
    ...(canManage ? [{ id: 'leave-quota', labelKey: 'employees.detailModal.tabLeaveQuota' }] : []),
    ...(canTransfer || canResign || canForceDelete
      ? [{ id: 'status', labelKey: 'employees.detailModal.tabStatus' }]
      : []),
  ]
  const isFormTab = BASE_DETAIL_TABS.some((tab) => tab.id === activeTab)

  function handleTabKeyDown(event, index) {
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      const next = detailTabs[(index + 1) % detailTabs.length]
      handleTabChange(next.id)
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      const prev = detailTabs[(index - 1 + detailTabs.length) % detailTabs.length]
      handleTabChange(prev.id)
    }
  }

  function handleOpenAdjust(quotaRow, year) {
    setAdjustTarget(quotaRow)
    setAdjustYear(year)
    setAdjustMode('delta')
    setAdjustValue('')
    setAdjustReason('')
    setAdjustFieldErrors({})
    setAdjustError(null)
    setAdjustSuccess('')
  }

  function handleCancelAdjust() {
    setAdjustTarget(null)
    setAdjustFieldErrors({})
    setAdjustError(null)
  }

  async function handleAdjustSubmit(event) {
    event.preventDefault()
    if (!canManage || !detail || !adjustTarget) return

    const errors = {}
    const parsedNum = Number(adjustValue)
    if (adjustValue === '' || !Number.isFinite(parsedNum)) {
      errors.value =
        adjustMode === 'set'
          ? t('employees.detailModal.errAdjustSetRequired')
          : t('employees.detailModal.errAdjustDeltaRequired')
    } else if (adjustMode === 'set' && parsedNum < 0) {
      errors.value = t('employees.detailModal.errAdjustSetMin')
    } else if (adjustMode === 'delta' && parsedNum === 0) {
      errors.value = t('employees.detailModal.errAdjustDeltaZero')
    } else if (!Number.isInteger(parsedNum * 2)) {
      // กติกาเดียวกับ Backend: ลาครึ่งวัน = 0.5 จึงรับเฉพาะทวีคูณของ 0.5
      errors.value = t('employees.detailModal.errAdjustHalfDay')
    }

    if (!adjustReason.trim()) {
      errors.reason = t('employees.detailModal.errAdjustReason')
    }

    if (Object.keys(errors).length > 0) {
      setAdjustFieldErrors(errors)
      return
    }

    setAdjustSaving(true)
    setAdjustError(null)
    setAdjustFieldErrors({})

    try {
      const payload =
        adjustMode === 'set'
          ? { mode: 'set', new_entitled_days: parsedNum, reason: adjustReason.trim() }
          : { mode: 'delta', delta_days: parsedNum, reason: adjustReason.trim() }

      const response = await adjustEmployeeLeaveQuota(detail.id, adjustTarget.id, payload)
      setAdjustSuccess(response?.message || t('employees.detailModal.adjustSuccess'))
      setAdjustTarget(null)
      setAdjustValue('')
      setAdjustReason('')
      setQuotaRefreshKey((prev) => prev + 1)
    } catch (err) {
      const normalized = normalizeLeaveQuotaError(err)
      setAdjustError(normalized)
      // แปลงชื่อช่องของ Backend (new_entitled_days / delta_days / reason) ให้ตรงกับช่องในฟอร์มนี้
      const serverErrors = normalized.errors || {}
      const firstOf = (value) => (Array.isArray(value) ? value[0] : value)
      const mapped = {}
      const valueError = firstOf(serverErrors.new_entitled_days ?? serverErrors.delta_days)
      if (valueError) mapped.value = valueError
      if (serverErrors.reason) mapped.reason = firstOf(serverErrors.reason)
      if (Object.keys(mapped).length > 0) setAdjustFieldErrors(mapped)
    } finally {
      setAdjustSaving(false)
    }
  }

  const adjustPreview = useMemo(() => {
    if (!adjustTarget) return null
    const parsed = Number(adjustValue)
    if (adjustValue === '' || !Number.isFinite(parsed)) {
      return {
        entitled: adjustTarget.entitled_days,
        remaining: adjustTarget.remaining_days,
        invalid: false,
      }
    }
    const nextEntitled =
      adjustMode === 'set'
        ? roundHalfDay(parsed)
        : roundHalfDay(adjustTarget.entitled_days + parsed)
    const nextRemaining = roundHalfDay(
      nextEntitled + adjustTarget.carried_days - adjustTarget.used_days,
    )
    return {
      entitled: nextEntitled,
      remaining: nextRemaining,
      invalid: nextEntitled < 0 || nextRemaining < 0,
    }
  }, [adjustTarget, adjustMode, adjustValue])

  function updateField(name, value) {
    // คำนำหน้ากับเพศเลือกให้สอดคล้องกันอัตโนมัติ (utils/titleGender.js) ช่องอื่นเหมือนเดิม
    setForm((prev) => (prev ? applyTitleGenderSync(prev, name, value) : prev))
    // Backend ส่ง error ของหน้า 3 เป็นชื่อเต็ม เช่น employment.employee_type
    if (fieldErrors[name] || fieldErrors[`employment.${name}`]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[name]
        delete next[`employment.${name}`]
        return next
      })
    }
  }

  function updateAddress(type, key, value) {
    setForm((prev) => {
      if (!prev) return prev
      const updatedAddr = { ...prev[type], [key]: value }
      if (type === 'registered_address' && prev.same_as_registered) {
        return { ...prev, registered_address: updatedAddr, current_address: { ...updatedAddr } }
      }
      return { ...prev, [type]: updatedAddr }
    })
  }

  function handleToggleSameAddress(checked) {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            same_as_registered: checked,
            current_address: checked ? { ...prev.registered_address } : prev.current_address,
          }
        : prev,
    )
  }

  async function handleSave(event) {
    event.preventDefault()
    if (!canManage || !form || !detail) return

    // ไม่บังคับกรอกเหมือนฟอร์มเพิ่มพนักงาน (16 ธ.ค. 2569) · เวลาเข้า-ออกงานล็อกตามบริษัทจึงไม่ต้องตรวจ (22 ธ.ค. 2569)
    setSaving(true)
    setSaveError(null)
    setFieldErrors({})

    try {
      const payload = {
        profile: {
          nationality_type: form.nationality_type,
          nationality: formForeign ? (form.nationality.trim() || null) : null,
          title_prefix: form.title_prefix,
          first_name_th: form.first_name_th.trim(),
          last_name_th: form.last_name_th.trim(),
          first_name_en: form.first_name_en.trim(),
          last_name_en: form.last_name_en.trim(),
          nickname_th: form.nickname_th.trim(),
          nickname_en: form.nickname_en.trim(),
          gender: form.gender,
          birth_date: form.birth_date,
        },
        contact: {
          work_phone: form.work_phone.trim(),
          personal_phone: form.personal_phone.trim(),
          personal_email: form.personal_email.trim(),
          line_id: form.line_id.trim(),
        },
        // ส่งอีเมลบริษัทเฉพาะเมื่อแก้ได้ ไม่ส่ง = คงอีเมลเดิม (toBackendPayload)
        ...(canEditWorkEmail ? { account: { email: form.work_email.trim() || null } } : {}),
        addresses: {
          registered: { ...form.registered_address },
          current: form.same_as_registered ? { ...form.registered_address } : { ...form.current_address },
        },
        emergency_contact: {
          first_name: form.emergency_first_name.trim(),
          last_name: form.emergency_last_name.trim(),
          relationship: form.emergency_relationship.trim(),
          phone: form.emergency_phone.trim(),
        },
        org: {
          team_id: Number(form.team_id),
          position_id: Number(form.position_id),
          // ไม่ผูกจุดลงเวลารายคน check in ได้ทุกจุดของบริษัท
          location_id: null,
          work_place: form.work_place,
          require_attendance: form.work_place === 'wfh' ? false : Boolean(form.require_attendance),
          job_level: form.job_level.trim(),
          start_date: form.start_date,
        },
        employment: {
          calendar_id: Number(form.calendar_id),
          employee_type: form.employee_type,
          employment_type: form.employment_type,
          ...(revealSensitive ? { license_no: form.license_no.trim() || null } : {}),
          // ไม่ส่งเวลาเข้า-ออกงาน Backend ล็อกตามเวลาของบริษัทเอง (test-plan E12)
          // Intern: ส่งวิธีกำหนดวันสิ้นสุด เฉพาะเมื่อแก้ช่องนี้ (ไม่ส่ง = Backend คงค่าเดิม เพื่อไม่ให้วันสิ้นสุดของคนที่แปลงมาเลื่อน)
          ...(isIntern && internshipEndChanged
            ? { internship_end_mode: form.internship_end_mode, internship_end_date: form.internship_end_date || null }
            : {}),
        },
      }

      const response = await updateEmployee(detail.id, payload)
      if (response?.data) {
        setDetail(response.data)
        setForm(buildFormFromDetail(response.data))
      }
      setRevealSensitive(false)
      onSaved?.(response)
    } catch (err) {
      const normalized = normalizeEmployeeError(err)
      setSaveError(normalized)
      if (normalized.errors && Object.keys(normalized.errors).length > 0) {
        setFieldErrors(normalized.errors)
      }
    } finally {
      setSaving(false)
    }
  }

  // ป้ายเลขเอกสารอิงสัญชาติที่บันทึกไว้ · ช่องระบุสัญชาติอิงค่าที่เลือกในฟอร์ม
  const isForeign = detail?.profile?.nationality_type === 'foreign'
  const formForeign = form?.nationality_type === 'foreign'
  const nationalityChanged = Boolean(detail && form && form.nationality_type !== (isForeign ? 'foreign' : 'thai'))
  // เวลาเข้า-ออกงานที่จะใช้หลังบันทึก = เวลาของบริษัท (ยังโหลดไม่ได้ให้แสดงค่าที่บันทึกไว้)
  const lockedWorkIn = (companySettings?.work_start || form?.work_in_time || '').slice(0, 5)
  const lockedWorkOut = (companySettings?.work_end || form?.work_out_time || '').slice(0, 5)
  // อีเมลบริษัทแก้ได้เมื่อยังไม่มีบัญชี (กรอกแล้วสร้างบัญชีและส่งลิงก์ตั้งรหัสผ่าน · test-plan E10)
  // หรือบัญชียังไม่ตั้งรหัสผ่าน (ส่งลิงก์ใหม่ไปอีเมลใหม่) · ตั้งรหัสแล้วเปลี่ยนไม่ได้ (Backend ตรวจซ้ำ)
  const canEditWorkEmail = Boolean(canManage && detail && (!detail.account?.id || !detail.account.email_verified))
  const canRevealDoc = Boolean(canManage && detail?.sensitive_fields?.can_reveal)
  const docLabel = isForeign
    ? t('employees.createForm.passportNo')
    : t('employees.createForm.nationalId')
  const notSpecified = t('employees.detailModal.notSpecified')
  const docDisplayValue = canRevealDoc
    ? revealSensitive
      ? (isForeign ? detail?.sensitive_fields?.passport_no : detail?.sensitive_fields?.national_id) ||
        notSpecified
      : (isForeign
          ? detail?.sensitive_fields?.passport_no_masked
          : detail?.sensitive_fields?.national_id_masked) || notSpecified
    : null

  const licenseDisplayValue = canRevealDoc
    ? revealSensitive
      ? detail?.sensitive_fields?.license_no || notSpecified
      : detail?.sensitive_fields?.license_no_masked || notSpecified
    : null

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        pressedOnBackdropRef.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        const pressedOnBackdrop = pressedOnBackdropRef.current
        pressedOnBackdropRef.current = false
        if (pressedOnBackdrop && event.target === event.currentTarget && !isBusy) {
          requestClose()
        }
      }}
    >
      <div
        className="dialog-panel emp-modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="emp-modal-head">
          <div>
            <h2 id={titleId} className="emp-modal-title">
              <span>
                {detail && (
                  <EmployeeAvatar code={detail.employee_code} name={detail.full_name_th || detail.full_name_en || detail.contact?.email} size="sm" />
                )}
                {/* ชื่อพร้อมชื่อเล่นในวงเล็บ ชาวต่างชาติใช้ชื่อเล่นอังกฤษ (test-plan NK1) */}
                {(detail?.full_name_th?.trim() || detail?.full_name_en?.trim())
                  ? formatEmployeeDisplayName({
                      full_name_th: detail.full_name_th,
                      full_name_en: detail.full_name_en,
                      nickname_th: detail.profile?.nickname_th,
                      nickname_en: detail.profile?.nickname_en,
                      nationality_type: detail.profile?.nationality_type,
                    })
                  : t('employees.detailModal.titleFallback')}
              </span>
              {detail?.employee_code && (
                <StatusBadge variant="neutral" label={detail.employee_code} showDot={false} />
              )}
              {detail?.resignation && (
                <StatusBadge
                  variant={detail.resignation.status === 'pending' ? 'warning' : 'info'}
                  label={
                    detail.resignation.status === 'pending'
                      ? t('employees.resignationPending')
                      : t('employees.resignationApproved', { date: detail.resignation.end_date.split('-').reverse().join('/') })
                  }
                  showDot={false}
                />
              )}
              {detail?.status === 'resigned' && (
                <StatusBadge variant="danger" label={t('employees.detailModal.resignedBadge')} />
              )}
            </h2>
            {detail && (
              <p className="emp-modal-sub">
                {[
                  detail.full_name_th?.trim() && detail.full_name_en?.trim() !== detail.full_name_th?.trim()
                    ? detail.full_name_en?.trim()
                    : null,
                  detail.org?.company_name,
                  detail.org?.team_name,
                  detail.org?.position_name,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            {/* อายุงานของพนักงานประจำ เห็นได้ทุกแท็บ (ผู้ใช้สั่ง 23 ธ.ค. 2569) */}
            {detail?.org?.tenure && (
              <div className="emp-tenure">
                <span className="emp-tenure__label">{t('employees.detailModal.tenure')}</span>
                <strong className="emp-tenure__value">{durationText(detail.org.tenure, t)}</strong>
              </div>
            )}
            {/* จำนวนวันที่เหลือของการฝึกงานแสดงที่นี่ ไม่แสดงในรายชื่อ (ผู้ใช้สั่ง 22 ธ.ค. 2569) */}
            {isIntern && (
              <span className="intern-tag">
                {detail?.employment?.internship_end_mode === 'custom' && !detail?.employment?.internship_end_date
                  ? t('employees.internEndNotSet')
                  : detail?.employment?.internship_days_left == null
                    ? t('common.internLabel')
                    : detail.employment.internship_days_left >= 0
                      ? t('employees.internRemaining', { days: detail.employment.internship_days_left })
                      : t('employees.internOverdue', { days: Math.abs(detail.employment.internship_days_left) })}
              </span>
            )}
            {!loading && !loadError && detail && canManage && form && isFormTab && (
              <div className="emp-actions emp-modal-head__actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowQuickFill(true)}
                  aria-haspopup="dialog"
                  disabled={isBusy}
                >
                  {t('employees.createForm.quickFillBtn')}
                </button>
              </div>
            )}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="dialog-panel__close"
            onClick={requestClose}
            disabled={isBusy}
            aria-label={t('common.close')}
          >
            ×
          </button>
        </div>

        {loading && (
          <div className="data-table__state">{t('employees.detailModal.loading')}</div>
        )}

        {!loading && loadError && (
          <ErrorMessage
            title={t('employees.detailModal.loadError')}
            error={loadError}
            onRetry={() => {
              setLoading(true)
              setLoadError(null)
              setRevealSensitive(false)
              setReloadTick((prev) => prev + 1)
            }}
            showCode
          />
        )}

        {!loading && !loadError && detail && form && (
          <div className="emp-modal-body">
            {/* Tabs (3 แท็บสำหรับ LEAD · HR / ADMIN / SA เพิ่มโควตาวันลา และสถานะพนักงานเมื่อมีรายการที่ทำได้) */}
            <div className="tabs-bar" role="tablist" aria-label={t('employees.detailModal.tabsAria')}>
              {detailTabs.map((tab, idx) => (
                <button
                  key={tab.id}
                  id={`${baseId}-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  aria-controls={`${baseId}-panel-${tab.id}`}
                  className={`tab-btn ${activeTab === tab.id ? 'tab-btn--active' : ''}`}
                  onClick={() => handleTabChange(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                >
                  {t(tab.labelKey)}
                </button>
              ))}
            </div>

            {activeTab === 'status' && (
              <div
                id={`${baseId}-panel-status`}
                role="tabpanel"
                aria-labelledby={`${baseId}-tab-status`}
                className="emp-status-actions"
              >
                {canTransfer && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => onRequestTransfer(detail)}
                    disabled={isBusy}
                  >
                    {t('employees.transferBtn')}
                  </button>
                )}
                {canResign && (
                  <button
                    type="button"
                    className="btn btn-danger-outline"
                    onClick={() => onRequestResign(detail)}
                    disabled={isBusy}
                  >
                    {t('employees.resignBtn')}
                  </button>
                )}
                {canForceDelete && (
                  <button
                    type="button"
                    className="btn btn-danger-solid"
                    onClick={() => onRequestForceDelete(detail)}
                    disabled={isBusy}
                  >
                    {t('employees.forceDeleteBtn')}
                  </button>
                )}
              </div>
            )}

            {isFormTab && (
              <form onSubmit={handleSave} className="lq-stack" noValidate>
                {fillSummary && (
                  <div className="lq-banner lq-banner--success" role="status">
                    <span>
                      {t('employees.createForm.fillSummaryTitle', { count: fillSummary.length })}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setFillSummary(null)}
                    >
                      {t('common.close')}
                    </button>
                  </div>
                )}

                {saveError && (
                  <ErrorMessage
                    title={t('employees.detailModal.saveError')}
                    error={saveError}
                    onDismiss={() => setSaveError(null)}
                    showCode
                  />
                )}

            {/* Tab 1: ข้อมูลส่วนตัว */}
            {activeTab === 'personal' && (
              <div
                id={`${baseId}-panel-personal`}
                role="tabpanel"
                aria-labelledby={`${baseId}-tab-personal`}
              >
                {/* กล่องเอกสารลับ */}
                <div className="sensitive-box" style={{ marginBottom: 'var(--space-4)' }}>
                  <div className="sensitive-row">
                    <div>
                      <div className="kv-k">{t('employees.detailModal.sensitiveTitle')}</div>
                      {!canRevealDoc && (
                        <div className="mut">
                          {t('employees.detailModal.sensitiveRestricted')}
                        </div>
                      )}
                    </div>
                    {canRevealDoc ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setRevealSensitive((prev) => !prev)}
                      >
                        {revealSensitive ? t('employees.detailModal.hideDoc') : t('employees.detailModal.revealDoc')}
                      </button>
                    ) : (
                      <StatusBadge variant="neutral" label={t('employees.detailModal.restrictedBadge')} showDot={false} />
                    )}
                  </div>

                  {canRevealDoc && (
                    <>
                      <div className="sensitive-row">
                        <span className="kv-k">{docLabel}</span>
                        <span className="mono">{docDisplayValue}</span>
                      </div>
                      <div className="sensitive-row">
                        <span className="kv-k">{t('employees.createForm.licenseNo')}</span>
                        <span className="mono">{licenseDisplayValue}</span>
                      </div>
                    </>
                  )}
                </div>

                <div className="emp-form-grid">
                  <FormField
                    label={t('employees.createForm.nationality')}
                    htmlFor={`${baseId}-d-nat`}
                    error={fieldErrors.nationality_type}
                    helperText={nationalityChanged ? t('employees.detailModal.natChangeWarning') : undefined}
                  >
                    <SelectDropdown
                      id={`${baseId}-d-nat`}
                      className="input-control"
                      value={form.nationality_type}
                      disabled={!canManage}
                      onChange={(e) => updateField('nationality_type', e.target.value)}
                    >
                      <option value="thai">{t('employees.detailModal.natThai')}</option>
                      <option value="foreign">{t('employees.detailModal.natForeign')}</option>
                    </SelectDropdown>
                  </FormField>

                  {formForeign && (
                    <FormField
                      label={t('employees.createForm.foreignNationality')}
                      htmlFor={`${baseId}-d-nat-custom`}
                      error={fieldErrors.nationality}
                    >
                      <input
                        id={`${baseId}-d-nat-custom`}
                        type="text"
                        className="input-control"
                        value={form.nationality}
                        maxLength={100}
                        disabled={!canManage}
                        onChange={(e) => updateField('nationality', e.target.value)}
                        placeholder={t('employees.createForm.foreignNationalityPlaceholder')}
                      />
                    </FormField>
                  )}

                  <FormField label={t('employees.createForm.titlePrefix')} htmlFor={`${baseId}-d-prefix`}>
                    <SelectDropdown
                      id={`${baseId}-d-prefix`}
                      className="input-control"
                      value={form.title_prefix}
                      disabled={!canManage}
                      onChange={(e) => updateField('title_prefix', e.target.value)}
                    >
                      <option value="">{t('employees.detailModal.notSpecified')}</option>
                      {prefixOptionsForGender(form.gender, TITLE_PREFIX_OPTIONS, form.title_prefix, form.nationality_type).map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </SelectDropdown>
                  </FormField>

                  <FormField
                    label={t('employees.createForm.firstNameTh')}
                    htmlFor={`${baseId}-d-fnth`}
                    error={fieldErrors.first_name_th}
                  >
                    <input
                      id={`${baseId}-d-fnth`}
                      type="text"
                      className="input-control"
                      value={form.first_name_th}
                      disabled={!canManage}
                      onChange={(e) => updateField('first_name_th', e.target.value)}
                    />
                  </FormField>

                  <FormField
                    label={t('employees.createForm.lastNameTh')}
                    htmlFor={`${baseId}-d-lnth`}
                    error={fieldErrors.last_name_th}
                  >
                    <input
                      id={`${baseId}-d-lnth`}
                      type="text"
                      className="input-control"
                      value={form.last_name_th}
                      disabled={!canManage}
                      onChange={(e) => updateField('last_name_th', e.target.value)}
                    />
                  </FormField>

                  <FormField label={t('employees.createForm.firstNameEn')} htmlFor={`${baseId}-d-fnen`}>
                    <input
                      id={`${baseId}-d-fnen`}
                      type="text"
                      className="input-control"
                      value={form.first_name_en}
                      disabled={!canManage}
                      onChange={(e) => updateField('first_name_en', e.target.value)}
                    />
                  </FormField>

                  <FormField label={t('employees.createForm.lastNameEn')} htmlFor={`${baseId}-d-lnen`}>
                    <input
                      id={`${baseId}-d-lnen`}
                      type="text"
                      className="input-control"
                      value={form.last_name_en}
                      disabled={!canManage}
                      onChange={(e) => updateField('last_name_en', e.target.value)}
                    />
                  </FormField>

                  <FormField label={t('employees.detailModal.nicknameTh')} htmlFor={`${baseId}-d-nnth`}>
                    <input
                      id={`${baseId}-d-nnth`}
                      type="text"
                      className="input-control"
                      value={form.nickname_th}
                      disabled={!canManage}
                      onChange={(e) => updateField('nickname_th', e.target.value)}
                    />
                  </FormField>

                  <FormField label={t('employees.detailModal.nicknameEn')} htmlFor={`${baseId}-d-nnen`}>
                    <input
                      id={`${baseId}-d-nnen`}
                      type="text"
                      className="input-control"
                      value={form.nickname_en}
                      disabled={!canManage}
                      onChange={(e) => updateField('nickname_en', e.target.value)}
                    />
                  </FormField>

                  <FormField label={t('employees.createForm.gender')} htmlFor={`${baseId}-d-gender`}>
                    {canManage ? (
                      <SelectDropdown
                        id={`${baseId}-d-gender`}
                        className="input-control"
                        value={form.gender}
                        onChange={(e) => updateField('gender', e.target.value)}
                      >
                        <option value="">{t('employees.detailModal.notSpecified')}</option>
                        {GENDER_OPTIONS.map((g) => (
                          <option key={g.value} value={g.value}>
                            {g.text}
                          </option>
                        ))}
                      </SelectDropdown>
                    ) : (
                      <input
                        id={`${baseId}-d-gender`}
                        type="text"
                        className="input-control emp-readonly-input"
                        value={form.gender ? optionLabel(empOptions.genders, form.gender) : notSpecified}
                        readOnly
                      />
                    )}
                  </FormField>

                  <FormField label={t('employees.createForm.birthDate')} htmlFor={`${baseId}-d-dob`}>
                    <DateInput
                      id={`${baseId}-d-dob`}
                      value={form.birth_date}
                      disabled={!canManage}
                      onChange={(e) => updateField('birth_date', e.target.value)}
                    />
                  </FormField>

                  {canManage && revealSensitive && (
                    <FormField label={t('employees.detailModal.editLicenseNo')} htmlFor={`${baseId}-d-lic`}>
                      <input
                        id={`${baseId}-d-lic`}
                        type="text"
                        className="input-control"
                        value={form.license_no}
                        onChange={(e) => updateField('license_no', e.target.value)}
                        placeholder={t('employees.detailModal.editLicensePlaceholder')}
                      />
                    </FormField>
                  )}
                </div>
              </div>
            )}

            {/* Tab 2: การติดต่อและที่อยู่ */}
            {activeTab === 'contact' && (
              <div
                id={`${baseId}-panel-contact`}
                role="tabpanel"
                aria-labelledby={`${baseId}-tab-contact`}
              >
                <div className="emp-form-grid">
                  {canEditWorkEmail ? (
                    <FormField
                      label={t('employees.detailModal.workEmail')}
                      htmlFor={`${baseId}-c-email`}
                      helperText={t(
                        detail.account?.id
                          ? 'employees.detailModal.workEmailPendingHint'
                          : 'employees.detailModal.workEmailNewHint',
                      )}
                      error={fieldErrors.email}
                    >
                      <input
                        id={`${baseId}-c-email`}
                        type="email"
                        className="input-control"
                        value={form.work_email}
                        placeholder={t('employees.detailModal.workEmailPlaceholder')}
                        onChange={(e) => {
                          updateField('work_email', e.target.value)
                          // Backend ส่ง error ของช่องนี้เป็น contact.email ซึ่งแปลงเป็น email (toUiErrorKey)
                          if (fieldErrors.email) {
                            setFieldErrors((prev) => {
                              const next = { ...prev }
                              delete next.email
                              return next
                            })
                          }
                        }}
                        aria-invalid={Boolean(fieldErrors.email)}
                      />
                    </FormField>
                  ) : (
                    <FormField label={t('employees.detailModal.workEmailReadonly')} htmlFor={`${baseId}-c-email`}>
                      <input
                        id={`${baseId}-c-email`}
                        type="email"
                        className="input-control emp-readonly-input"
                        value={detail.account?.email || '-'}
                        readOnly
                      />
                    </FormField>
                  )}

                  <FormField label={t('employees.createForm.personalPhone')} htmlFor={`${baseId}-c-phone`}>
                    <input
                      id={`${baseId}-c-phone`}
                      type="tel"
                      className="input-control"
                      value={form.personal_phone}
                      disabled={!canManage}
                      onChange={(e) => updateField('personal_phone', e.target.value)}
                    />
                  </FormField>

                  <FormField label={t('employees.detailModal.workPhone')} htmlFor={`${baseId}-c-wphone`}>
                    <input
                      id={`${baseId}-c-wphone`}
                      type="tel"
                      className="input-control"
                      value={form.work_phone}
                      disabled={!canManage}
                      onChange={(e) => updateField('work_phone', e.target.value)}
                    />
                  </FormField>

                  <FormField label={t('employees.createForm.personalEmail')} htmlFor={`${baseId}-c-pemail`}>
                    <input
                      id={`${baseId}-c-pemail`}
                      type="email"
                      className="input-control"
                      value={form.personal_email}
                      disabled={!canManage}
                      onChange={(e) => updateField('personal_email', e.target.value)}
                    />
                  </FormField>

                  <FormField label="LINE ID" htmlFor={`${baseId}-c-line`}>
                    <input
                      id={`${baseId}-c-line`}
                      type="text"
                      className="input-control"
                      value={form.line_id}
                      disabled={!canManage}
                      onChange={(e) => updateField('line_id', e.target.value)}
                    />
                  </FormField>
                </div>

                <h4 className="emp-section-title">{t('employees.createForm.regAddressTitle')}</h4>
                <div className="emp-address-grid">
                  <div className="emp-form-grid__full">
                    <FormField label={t('employees.detailModal.addressShort')} htmlFor={`${baseId}-c-regline`}>
                      <input
                        id={`${baseId}-c-regline`}
                        type="text"
                        className="input-control"
                        value={form.registered_address.address_line}
                        disabled={!canManage}
                        onChange={(e) => updateAddress('registered_address', 'address_line', e.target.value)}
                      />
                    </FormField>
                  </div>
                  <FormField label={t('employees.createForm.subdistrict')} htmlFor={`${baseId}-c-regsub`}>
                    <input
                      id={`${baseId}-c-regsub`}
                      type="text"
                      className="input-control"
                      value={form.registered_address.subdistrict}
                      disabled={!canManage}
                      onChange={(e) => updateAddress('registered_address', 'subdistrict', e.target.value)}
                    />
                  </FormField>
                  <FormField label={t('employees.createForm.district')} htmlFor={`${baseId}-c-regdist`}>
                    <input
                      id={`${baseId}-c-regdist`}
                      type="text"
                      className="input-control"
                      value={form.registered_address.district}
                      disabled={!canManage}
                      onChange={(e) => updateAddress('registered_address', 'district', e.target.value)}
                    />
                  </FormField>
                  <FormField label={t('employees.createForm.province')} htmlFor={`${baseId}-c-regprov`}>
                    <input
                      id={`${baseId}-c-regprov`}
                      type="text"
                      className="input-control"
                      value={form.registered_address.province}
                      disabled={!canManage}
                      onChange={(e) => updateAddress('registered_address', 'province', e.target.value)}
                    />
                  </FormField>
                  <FormField label={t('employees.createForm.postalCode')} htmlFor={`${baseId}-c-regzip`}>
                    <input
                      id={`${baseId}-c-regzip`}
                      type="text"
                      className="input-control"
                      value={form.registered_address.postal_code}
                      disabled={!canManage}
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
                      disabled={!canManage}
                      onChange={(e) => handleToggleSameAddress(e.target.checked)}
                    />
                    <span>{t('employees.createForm.sameAsRegistered')}</span>
                  </label>
                </div>
                {!form.same_as_registered && (
                <div className="emp-address-grid">
                  <div className="emp-form-grid__full">
                    <FormField label={t('employees.detailModal.addressShort')} htmlFor={`${baseId}-c-curline`}>
                      <input
                        id={`${baseId}-c-curline`}
                        type="text"
                        className="input-control"
                        value={form.current_address.address_line}
                        disabled={!canManage}
                        onChange={(e) => updateAddress('current_address', 'address_line', e.target.value)}
                      />
                    </FormField>
                  </div>
                  <FormField label={t('employees.createForm.subdistrict')} htmlFor={`${baseId}-c-cursub`}>
                    <input
                      id={`${baseId}-c-cursub`}
                      type="text"
                      className="input-control"
                      value={form.current_address.subdistrict}
                      disabled={!canManage}
                      onChange={(e) => updateAddress('current_address', 'subdistrict', e.target.value)}
                    />
                  </FormField>
                  <FormField label={t('employees.createForm.district')} htmlFor={`${baseId}-c-curdist`}>
                    <input
                      id={`${baseId}-c-curdist`}
                      type="text"
                      className="input-control"
                      value={form.current_address.district}
                      disabled={!canManage}
                      onChange={(e) => updateAddress('current_address', 'district', e.target.value)}
                    />
                  </FormField>
                  <FormField label={t('employees.createForm.province')} htmlFor={`${baseId}-c-curprov`}>
                    <input
                      id={`${baseId}-c-curprov`}
                      type="text"
                      className="input-control"
                      value={form.current_address.province}
                      disabled={!canManage}
                      onChange={(e) => updateAddress('current_address', 'province', e.target.value)}
                    />
                  </FormField>
                  <FormField label={t('employees.createForm.postalCode')} htmlFor={`${baseId}-c-curzip`}>
                    <input
                      id={`${baseId}-c-curzip`}
                      type="text"
                      className="input-control"
                      value={form.current_address.postal_code}
                      disabled={!canManage}
                      onChange={(e) => updateAddress('current_address', 'postal_code', e.target.value)}
                    />
                  </FormField>
                </div>
                )}

                <h4 className="emp-section-title">{t('employees.createForm.emergencyTitle')}</h4>
                <div className="emp-form-grid">
                  <FormField label={t('employees.detailModal.firstNameShort')} htmlFor={`${baseId}-c-emfn`}>
                    <input
                      id={`${baseId}-c-emfn`}
                      type="text"
                      className="input-control"
                      value={form.emergency_first_name}
                      disabled={!canManage}
                      onChange={(e) => updateField('emergency_first_name', e.target.value)}
                    />
                  </FormField>
                  <FormField label={t('employees.detailModal.lastNameShort')} htmlFor={`${baseId}-c-emln`}>
                    <input
                      id={`${baseId}-c-emln`}
                      type="text"
                      className="input-control"
                      value={form.emergency_last_name}
                      disabled={!canManage}
                      onChange={(e) => updateField('emergency_last_name', e.target.value)}
                    />
                  </FormField>
                  <FormField label={t('employees.createForm.emRelationship')} htmlFor={`${baseId}-c-emrel`}>
                    <input
                      id={`${baseId}-c-emrel`}
                      type="text"
                      className="input-control"
                      value={form.emergency_relationship}
                      disabled={!canManage}
                      onChange={(e) => updateField('emergency_relationship', e.target.value)}
                    />
                  </FormField>
                  <FormField label={t('employees.detailModal.emPhoneShort')} htmlFor={`${baseId}-c-emphone`}>
                    <input
                      id={`${baseId}-c-emphone`}
                      type="tel"
                      className="input-control"
                      value={form.emergency_phone}
                      disabled={!canManage}
                      onChange={(e) => updateField('emergency_phone', e.target.value)}
                    />
                  </FormField>
                </div>
              </div>
            )}

            {/* Tab 3: องค์กรและการจ้างงาน */}
            {activeTab === 'org' && (
              <div
                id={`${baseId}-panel-org`}
                role="tabpanel"
                aria-labelledby={`${baseId}-tab-org`}
              >
                <div className="emp-form-grid">
                  <div className="emp-form-grid__full">
                    <FormField label={t('employees.detailModal.companyReadonly')} htmlFor={`${baseId}-o-comp`}>
                      <input
                        id={`${baseId}-o-comp`}
                        type="text"
                        className="input-control emp-readonly-input"
                        value={`${detail.org?.company_name || '-'} — ${detail.org?.branch || ''}`}
                        readOnly
                      />
                    </FormField>
                  </div>

                  <FormField label={t('employees.createForm.team')} htmlFor={`${baseId}-o-team`}>
                    <SelectDropdown
                      id={`${baseId}-o-team`}
                      className="input-control"
                      value={form.team_id}
                      disabled={!canManage}
                      onChange={(e) => updateField('team_id', e.target.value)}
                    >
                      {companyTeams.map((t) => (
                        <option key={t.id} value={String(t.id)}>
                          {t.name}
                        </option>
                      ))}
                    </SelectDropdown>
                  </FormField>

                  <FormField label={t('employees.createForm.position')} htmlFor={`${baseId}-o-pos`}>
                    <SelectDropdown
                      id={`${baseId}-o-pos`}
                      className="input-control"
                      value={form.position_id}
                      disabled={!canManage}
                      onChange={(e) => updateField('position_id', e.target.value)}
                    >
                      {companyPositions.map((p) => (
                        <option key={p.id} value={String(p.id)}>
                          {p.name}
                        </option>
                      ))}
                    </SelectDropdown>
                  </FormField>

                  <FormField
                    label={t('employees.createForm.employeeType')}
                    htmlFor={`${baseId}-o-etype`}
                    error={fieldErrors['employment.employee_type']}
                  >
                    <SelectDropdown
                      id={`${baseId}-o-etype`}
                      className="input-control"
                      value={form.employee_type}
                      disabled={!canManage || isIntern}
                      onChange={(e) => updateField('employee_type', e.target.value)}
                    >
                      {typeOptions.map((type) => (
                        <option key={type} value={type}>
                          {optionText('employee_types', type)}
                        </option>
                      ))}
                    </SelectDropdown>
                  </FormField>

                  <FormField label={t('employees.detailModal.employmentType')} htmlFor={`${baseId}-o-empmode`}>
                    <SelectDropdown
                      id={`${baseId}-o-empmode`}
                      className="input-control"
                      value={form.employment_type}
                      disabled={!canManage || isIntern}
                      onChange={(e) => updateField('employment_type', e.target.value)}
                    >
                      {/* Intern ใช้ ได้รับ / ไม่ได้รับค่าจ้าง ไม่ใช่รายชั่วโมง / รายวัน / รายเดือน จึงแสดงค่าเดิมอย่างเดียว (กำหนดตอนเพิ่มหรือแปลงประเภท) */}
                      {(isIntern ? [form.employment_type] : EMPLOYMENT_TYPE_OPTIONS).map((type) => (
                        <option key={type} value={type}>
                          {isIntern ? type : optionText('employment_types', type)}
                        </option>
                      ))}
                    </SelectDropdown>
                  </FormField>

                  <FormField label={t('employees.createForm.startDate')} htmlFor={`${baseId}-o-start`}>
                    <DateInput
                      id={`${baseId}-o-start`}
                      value={form.start_date}
                      disabled={!canManage}
                      onChange={(e) => updateField('start_date', e.target.value)}
                    />
                  </FormField>

                  <FormField
                    label={t('employees.createForm.location')}
                    htmlFor={`${baseId}-o-loc`}
                    helperText={
                      form.work_place === 'wfh'
                        ? t('employees.createForm.wfhHelper')
                        : t('employees.createForm.officeHelper')
                    }
                  >
                    <SelectDropdown
                      id={`${baseId}-o-loc`}
                      className="input-control"
                      value={form.work_place}
                      disabled={!canManage}
                      onChange={(e) => {
                        const nextPlace = e.target.value
                        updateField('work_place', nextPlace)
                        if (nextPlace === 'wfh') updateField('require_attendance', false)
                      }}
                    >
                      {(empOptions.work_places.length ? empOptions.work_places : [{ value: 'office', text: t('employeeOptions.work_places.office') }]).map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.value === 'office'
                            ? [detail?.org?.company_name, detail?.org?.branch].filter(Boolean).join(' — ') || o.text
                            : o.text}
                        </option>
                      ))}
                    </SelectDropdown>
                  </FormField>

                  {/* แปลงเป็นนักศึกษาฝึกงาน / แปลงกลับเป็นพนักงานประจำ (ผู้ใช้สั่ง 21 ธ.ค. 2569) · Intern แสดงช่วงฝึกงานและวิธีกำหนดวันสิ้นสุดในกล่องเดียวกัน */}
                  <div className="emp-form-grid__full">
                    <div className="emp-sec-box emp-intern-box">
                      <div className="emp-sec-box__head">
                        <div className="emp-intern-box__info">
                          <h4 className="emp-sec-box__title">
                            {isIntern ? t('employees.detailModal.internshipPeriod') : t('employees.convert.sectionLabel')}
                          </h4>
                          {isIntern && (
                            <p className="emp-detail-text">
                              {internship.start
                                ? `${formatDate(internship.start)} – ${
                                    !internship.end && form.internship_end_mode === 'custom'
                                      ? t('employees.internshipEnd.unknown')
                                      : formatDate(internship.end)
                                  }`
                                : '-'}
                              {internshipDuration ? ` (${durationText(roundInternship(internshipDuration), t)})` : ''}
                            </p>
                          )}
                          <p className="form-field__helper">
                            {isIntern ? t('employees.convert.internHelper') : t('employees.convert.regularHelper')}
                          </p>
                        </div>
                        {canManage && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={isBusy}
                            onClick={() => setShowConvert(true)}
                          >
                            {isIntern ? t('employees.convert.toRegularBtn') : t('employees.convert.toInternBtn')}
                          </button>
                        )}
                      </div>

                      {/* วันสิ้นสุดการฝึกงานแก้ทีหลังได้ (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan IN30): ตามค่าบริษัท หรือกำหนดเอง (ว่าง = ยังไม่ทราบ) บันทึกด้วยปุ่มบันทึกของฟอร์ม */}
                      {isIntern && (
                        <div className="emp-form-grid">
                          <div className={form.internship_end_mode === 'custom' ? undefined : 'emp-form-grid__full'}>
                            <FormField
                              label={t('employees.internshipEnd.mode')}
                              htmlFor={`${baseId}-o-intern-end-mode`}
                              error={fieldErrors['employment.internship_end_mode']}
                              helperText={
                                form.internship_end_mode === 'custom'
                                  ? undefined
                                  : t('employees.internshipEnd.autoHelper')
                              }
                            >
                              <SelectDropdown
                                id={`${baseId}-o-intern-end-mode`}
                                className="input-control"
                                value={form.internship_end_mode}
                                disabled={!canManage}
                                aria-label={t('employees.internshipEnd.mode')}
                                onChange={(e) => updateField('internship_end_mode', e.target.value)}
                              >
                                <option value="auto">{t('employees.internshipEnd.modeAuto')}</option>
                                <option value="custom">{t('employees.internshipEnd.modeCustom')}</option>
                              </SelectDropdown>
                            </FormField>
                          </div>

                          {form.internship_end_mode === 'custom' && (
                            <FormField
                              label={t('employees.createForm.internshipEndDate')}
                              htmlFor={`${baseId}-o-intern-end`}
                              error={fieldErrors['employment.internship_end_date']}
                              helperText={t('employees.internshipEnd.customHelperDetail')}
                            >
                              <DateInput
                                id={`${baseId}-o-intern-end`}
                                value={form.internship_end_date}
                                min={internship.start || undefined}
                                disabled={!canManage}
                                aria-label={t('employees.createForm.internshipEndDate')}
                                onChange={(e) => updateField('internship_end_date', e.target.value)}
                              />
                            </FormField>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="emp-form-grid__full">
                    <FormField
                      label={t('employees.createForm.requireAttendanceLabel')}
                      htmlFor={`${baseId}-o-req-att`}
                      helperText={
                        form.work_place === 'wfh'
                          ? t('employees.createForm.requireAttendanceWfhNote')
                          : t('employees.createForm.requireAttendanceHelper')
                      }
                    >
                      <SelectDropdown
                        id={`${baseId}-o-req-att`}
                        className="input-control"
                        value={form.work_place === 'wfh' ? 'no' : form.require_attendance ? 'yes' : 'no'}
                        disabled={!canManage || form.work_place === 'wfh'}
                        onChange={(e) => updateField('require_attendance', e.target.value === 'yes')}
                      >
                        <option value="yes">{t('employees.createForm.requireAttendanceYes')}</option>
                        <option value="no">{t('employees.createForm.requireAttendanceNo')}</option>
                      </SelectDropdown>
                    </FormField>
                  </div>

                  <FormField
                    label={t('employees.detailModal.workInTime')}
                    htmlFor={`${baseId}-o-win`}
                    error={fieldErrors.work_in_time}
                    helperText={canManage ? t('employees.detailModal.workTimeLocked') : undefined}
                  >
                    {/* ล็อกตามเวลาของบริษัท แก้ไม่ได้ (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan E12) */}
                    <input
                      id={`${baseId}-o-win`}
                      type="time"
                      className="input-control emp-readonly-input"
                      value={lockedWorkIn}
                      readOnly
                    />
                  </FormField>

                  <FormField
                    label={t('employees.detailModal.workOutTime')}
                    htmlFor={`${baseId}-o-wout`}
                    error={fieldErrors.work_out_time}
                  >
                    <input
                      id={`${baseId}-o-wout`}
                      type="time"
                      className="input-control emp-readonly-input"
                      value={lockedWorkOut}
                      readOnly
                    />
                  </FormField>

                  <div className="emp-form-grid__full">
                    <FormField label={t('employees.createForm.calendar')} htmlFor={`${baseId}-o-cal`}>
                      {canManage && calendars.length > 0 ? (
                        <SelectDropdown
                          id={`${baseId}-o-cal`}
                          className="input-control"
                          value={form.calendar_id}
                          onChange={(e) => updateField('calendar_id', e.target.value)}
                        >
                          {calendars.map((c) => (
                            <option key={c.id} value={String(c.id)}>
                              {c.name}
                            </option>
                          ))}
                        </SelectDropdown>
                      ) : (
                        <input
                          id={`${baseId}-o-cal`}
                          type="text"
                          className="input-control emp-readonly-input"
                          value={detail.employment?.calendar_name || '-'}
                          readOnly
                        />
                      )}
                    </FormField>
                  </div>
                </div>

                {/* ทรัพย์สินที่ถือครองอยู่ */}
                <h4 className="emp-section-title">
                  {t('employees.detailModal.heldAssetsTitle', { count: detail.held_assets?.length || 0 })}
                </h4>
                {detail.held_assets && detail.held_assets.length > 0 ? (
                  <div className="emp-assets-list" style={{ marginBottom: 'var(--space-4)' }}>
                    {detail.held_assets.map((asset) => (
                      <div key={asset.id} className="emp-asset-chip">
                        <span>
                          <span className="mono">{asset.asset_code}</span> · {asset.name}
                        </span>
                        <StatusBadge variant="info" label={asset.category} showDot={false} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mut" style={{ marginBottom: 'var(--space-4)' }}>
                    {t('employees.detailModal.noHeldAssets')}
                  </p>
                )}

                {/* ประวัติรอบการจ้างงาน (EMPLOYMENT_PERIOD) */}
                <h4 className="emp-section-title">{t('employees.detailModal.periodsTitle')}</h4>
                <div className="emp-periods-scroll">
                  <table className="emp-periods-table">
                    <thead>
                      <tr>
                        <th>{t('employees.detailModal.periodColRound')}</th>
                        <th>{t('employees.detailModal.periodColCompany')}</th>
                        <th>{t('employees.detailModal.periodColStart')}</th>
                        <th>{t('employees.detailModal.periodColEnd')}</th>
                        <th>{t('employees.detailModal.periodColReason')}</th>
                        <th>{t('employees.detailModal.periodColStatus')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail.employment_periods || []).map((period, idx) => (
                        <tr key={period.period_id || idx}>
                          <td>{idx + 1}</td>
                          <td>{period.company_name}</td>
                          <td>{formatDate(period.start_date)}</td>
                          <td>{formatDate(period.end_date)}</td>
                          <td>
                            {period.end_reason
                              ? optionLabel(empOptions.end_reasons, period.end_reason)
                              : '-'}
                          </td>
                          <td>
                            <StatusBadge
                              variant={period.is_current ? 'success' : 'neutral'}
                              label={period.is_current ? t('employees.detailModal.periodCurrent') : t('employees.detailModal.periodEnded')}
                              showDot={false}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Footer สำหรับแท็บ 1–3 */}
            <div className="emp-modal-foot">
              <div className="mut">
                {canManage
                  ? t('employees.detailModal.auditNote')
                  : t('employees.detailModal.readonlyLeadNote')}
              </div>
              <div className="emp-modal-foot__actions">
                {canManage && (
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {saving ? t('employees.detailModal.saving') : t('employees.detailModal.saveBtn')}
                  </button>
                )}
              </div>
            </div>
              </form>
            )}

            {activeTab === 'leave-quota' && canManage && (
                <div
                  id={`${baseId}-panel-leave-quota`}
                  role="tabpanel"
                  aria-labelledby={`${baseId}-tab-leave-quota`}
                  className="lq-stack"
                >
                  {adjustSuccess && (
                    <div className="lq-banner lq-banner--success" role="status">
                      <span>{adjustSuccess}</span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setAdjustSuccess('')}
                      >
                        {t('common.close')}
                      </button>
                    </div>
                  )}

                  {adjustTarget && (
                    <form
                      onSubmit={handleAdjustSubmit}
                      className="lq-adjust-box"
                      noValidate
                    >
                      <div className="lq-adjust-box__head">
                        <div>
                          <h4 className="lq-adjust-box__title">
                            {t('employees.detailModal.adjustTitle', {
                              name: adjustTarget.leave_type_name,
                              yearSuffix: adjustYear ? t('employees.detailModal.adjustYearSuffix', { year: adjustYear }) : '',
                            })}
                          </h4>
                          <p className="lq-adjust-box__summary">
                            {t('employees.detailModal.adjustSummary', {
                              entitled: formatDays(adjustTarget.entitled_days),
                              carried: formatDays(adjustTarget.carried_days),
                              used: formatDays(adjustTarget.used_days),
                              remaining: formatDays(adjustTarget.remaining_days),
                            })}
                          </p>
                          {quotaUnpaidSummary(adjustTarget, t) && (
                            <p className="lq-adjust-box__summary">{quotaUnpaidSummary(adjustTarget, t)}</p>
                          )}
                        </div>
                      </div>

                      {adjustError && (
                        <ErrorMessage
                          title={t('employees.detailModal.adjustErrorTitle')}
                          error={adjustError}
                          onDismiss={() => setAdjustError(null)}
                          showCode
                        />
                      )}

                      <div className="lq-mode-group" role="group" aria-label={t('employees.detailModal.adjustModeAria')}>
                        <button
                          type="button"
                          className={`lq-mode-btn ${adjustMode === 'delta' ? 'lq-mode-btn--active' : ''}`}
                          onClick={() => {
                            setAdjustMode('delta')
                            setAdjustValue('')
                            setAdjustFieldErrors({})
                          }}
                        >
                          {t('employees.detailModal.adjustModeDelta')}
                        </button>
                        <button
                          type="button"
                          className={`lq-mode-btn ${adjustMode === 'set' ? 'lq-mode-btn--active' : ''}`}
                          onClick={() => {
                            setAdjustMode('set')
                            setAdjustValue(String(adjustTarget.entitled_days))
                            setAdjustFieldErrors({})
                          }}
                        >
                          {t('employees.detailModal.adjustModeSet')}
                        </button>
                      </div>

                      <div className="lq-adjust-grid">
                        <FormField
                          label={
                            adjustMode === 'set'
                              ? t('employees.detailModal.adjustValSetLabel')
                              : t('employees.detailModal.adjustValDeltaLabel')
                          }
                          htmlFor={`${baseId}-lq-val`}
                          required
                          error={adjustFieldErrors.value}
                        >
                          <input
                            id={`${baseId}-lq-val`}
                            type="number"
                            step="0.5"
                            className="input-control"
                            value={adjustValue}
                            placeholder={
                              adjustMode === 'set'
                                ? t('employees.detailModal.adjustValSetPlaceholder')
                                : t('employees.detailModal.adjustValDeltaPlaceholder')
                            }
                            onChange={(e) => {
                              setAdjustValue(e.target.value)
                              if (adjustFieldErrors.value) {
                                setAdjustFieldErrors((prev) => ({ ...prev, value: undefined }))
                              }
                            }}
                          />
                        </FormField>

                        {adjustPreview && (
                          <div
                            className={`lq-preview-box ${
                              adjustPreview.invalid ? 'lq-preview-box--danger' : ''
                            }`}
                          >
                            <span>
                              {t('employees.detailModal.adjustPreviewEntitled')}{' '}
                              <strong>
                                {t('employees.detailModal.daysUnit', {
                                  days: formatDays(adjustPreview.entitled),
                                })}
                              </strong>
                            </span>
                            <span>
                              {t('employees.detailModal.adjustPreviewRemaining')}{' '}
                              <strong>
                                {t('employees.detailModal.daysUnit', {
                                  days: formatDays(adjustPreview.remaining),
                                })}
                              </strong>
                            </span>
                          </div>
                        )}

                        <div className="lq-adjust-grid__full">
                          <FormField
                            label={t('employees.detailModal.adjustReasonLabel')}
                            htmlFor={`${baseId}-lq-reason`}
                            required
                            error={adjustFieldErrors.reason}
                          >
                            <textarea
                              id={`${baseId}-lq-reason`}
                              rows={2}
                              className="input-control"
                              value={adjustReason}
                              placeholder={t('employees.detailModal.adjustReasonPlaceholder')}
                              onChange={(e) => {
                                setAdjustReason(e.target.value)
                                if (adjustFieldErrors.reason) {
                                  setAdjustFieldErrors((prev) => ({ ...prev, reason: undefined }))
                                }
                              }}
                            />
                          </FormField>
                        </div>
                      </div>

                      <div className="lq-banner lq-banner--warning" role="note">
                        {t('employees.detailModal.adjustAuditNote')}
                      </div>

                      <div className="lq-adjust-actions">
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={handleCancelAdjust}
                          disabled={adjustSaving}
                        >
                          {t('common.cancel')}
                        </button>
                        <button
                          type="submit"
                          className="btn btn-primary"
                          disabled={adjustSaving}
                        >
                          {adjustSaving ? t('employees.detailModal.adjustSaving') : t('employees.detailModal.adjustSaveBtn')}
                        </button>
                      </div>
                    </form>
                  )}

                  <LeaveQuotaTable
                    mode="employee"
                    employeeId={detail.id}
                    editable={canManage}
                    refreshKey={quotaRefreshKey}
                    onSelectAdjust={handleOpenAdjust}
                  />

                  <div className="emp-modal-foot">
                    <div className="mut">
                      {t('employees.detailModal.adjustFooterAudit')}
                    </div>
                  </div>
                </div>
            )}
          </div>
        )}
      </div>

      <EmployeeQuickFillDialog
        open={showQuickFill}
        onApply={handleApplyQuickFill}
        onClose={() => setShowQuickFill(false)}
      />

      <ConvertEmployeeTypeDialog
        open={showConvert}
        employee={detail}
        companySettings={companySettings}
        regularTypeOptions={regularTypeOptions}
        optionText={optionText}
        onCancel={() => setShowConvert(false)}
        onConverted={(response) => {
          if (response?.data) {
            setDetail(response.data)
            setForm(buildFormFromDetail(response.data))
          }
          setShowConvert(false)
          onSaved?.(response)
        }}
      />

      {/* ยืนยันปิดเมื่อเผลอคลิกพื้นหลังหรือกด Esc ขณะมีการแก้ที่ยังไม่บันทึก: "แก้ไขต่อ" อยู่ในหน้าต่างเดิม · "ดำเนินการต่อ" ทิ้งการแก้แล้วปิด */}
      <ConfirmDialog
        open={showDiscardConfirm}
        title={t('employees.detailModal.unsavedTitle')}
        description={t('employees.detailModal.unsavedMessage')}
        confirmLabel={t('employees.unsavedConfirm')}
        cancelLabel={t('employees.unsavedCancel')}
        variant="danger"
        onConfirm={() => {
          setShowDiscardConfirm(false)
          onClose?.()
        }}
        onCancel={() => setShowDiscardConfirm(false)}
      />
    </div>
  )
}
