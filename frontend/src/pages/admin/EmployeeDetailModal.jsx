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
import { ErrorMessage, FormField, StatusBadge } from '../../components/common/index.js'
import LeaveQuotaTable from '../../components/leave/LeaveQuotaTable.jsx'

const BASE_DETAIL_TABS = [
  { id: 'personal', label: 'ข้อมูลส่วนตัว' },
  { id: 'contact', label: 'การติดต่อและที่อยู่' },
  { id: 'org', label: 'องค์กรและการจ้างงาน' },
]

function buildFormFromDetail(detail) {
  return {
    title_prefix: detail.profile?.title_prefix || 'นาย',
    first_name_th: detail.profile?.first_name_th || '',
    last_name_th: detail.profile?.last_name_th || '',
    first_name_en: detail.profile?.first_name_en || '',
    last_name_en: detail.profile?.last_name_en || '',
    nickname_th: detail.profile?.nickname_th || '',
    nickname_en: detail.profile?.nickname_en || '',
    gender: detail.profile?.gender || 'male',
    birth_date: detail.profile?.birth_date || '',
    license_no: detail.sensitive_fields?.license_no || '',
    personal_phone: detail.contact?.personal_phone || '',
    work_phone: detail.contact?.work_phone || '',
    personal_email: detail.contact?.personal_email || '',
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
    job_level: detail.org?.job_level || '',
    start_date: detail.org?.start_date || '',
    calendar_id: detail.employment?.calendar_id ? String(detail.employment.calendar_id) : '',
    employee_type: detail.employment?.employee_type || 'พนักงานประจำ',
    employment_type: detail.employment?.employment_type || 'รายเดือน',
    work_in_time: detail.employment?.work_in_time || '',
    work_out_time: detail.employment?.work_out_time || '',
  }
}

export default function EmployeeDetailModal({
  employeeId,
  canManage,
  teams = [],
  positions = [],
  onClose,
  onSaved,
}) {
  if (!employeeId) return null
  return (
    <EmployeeDetailModalContent
      key={employeeId}
      employeeId={employeeId}
      canManage={canManage}
      teams={teams}
      positions={positions}
      onClose={onClose}
      onSaved={onSaved}
    />
  )
}

function EmployeeDetailModalContent({
  employeeId,
  canManage,
  teams,
  positions,
  onClose,
  onSaved,
}) {
  // ตัวเลือกจาก Backend (GET /v1/employees/options) ไม่ hard-code ในหน้าจอ
  const { options: empOptions } = useEmployeeOptions()
  const TITLE_PREFIX_OPTIONS = empOptions.title_prefixes.map((o) => o.value)
  const GENDER_OPTIONS = empOptions.genders
  const EMPLOYEE_TYPE_OPTIONS = empOptions.employee_types.map((o) => o.label)
  const EMPLOYMENT_TYPE_OPTIONS = empOptions.employment_types.map((o) => o.label)
  const baseId = useId()
  const titleId = `${baseId}-title`
  const closeBtnRef = useRef(null)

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

  const detailTabs = useMemo(
    () =>
      canManage ? [...BASE_DETAIL_TABS, { id: 'leave-quota', label: 'โควตาวันลา' }] : BASE_DETAIL_TABS,
    [canManage],
  )

  const isBusy = saving || adjustSaving

  useEffect(() => {
    closeBtnRef.current?.focus()
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !isBusy) {
        onClose?.()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isBusy, onClose])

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
          ? 'กรุณาระบุสิทธิ์ต่อปีใหม่เป็นตัวเลข'
          : 'กรุณาระบุจำนวนวันที่ต้องการปรับเป็นตัวเลข'
    } else if (adjustMode === 'set' && parsedNum < 0) {
      errors.value = 'สิทธิ์ต่อปีใหม่ต้องไม่น้อยกว่า 0 วัน'
    } else if (adjustMode === 'delta' && parsedNum === 0) {
      errors.value = 'กรุณาระบุจำนวนวันที่ปรับเพิ่มหรือลด (ต้องไม่เป็น 0)'
    } else if (!Number.isInteger(parsedNum * 2)) {
      // กติกาเดียวกับ Backend: ลาครึ่งวัน = 0.5 จึงรับเฉพาะทวีคูณของ 0.5
      errors.value = 'จำนวนวันต้องเป็นทวีคูณของครึ่งวัน (0.5)'
    }

    if (!adjustReason.trim()) {
      errors.reason = 'กรุณาระบุเหตุผลในการปรับยอดวันลา'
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
      setAdjustSuccess(response?.message || 'ปรับยอดโควตาวันลาเรียบร้อยแล้ว')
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
    setForm((prev) => (prev ? { ...prev, [name]: value } : prev))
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
    setForm((prev) => (prev ? { ...prev, [type]: { ...prev[type], [key]: value } } : prev))
  }

  async function handleSave(event) {
    event.preventDefault()
    if (!canManage || !form || !detail) return

    const errors = {}
    if (!form.first_name_th.trim()) errors.first_name_th = 'กรุณาระบุชื่อ (ภาษาไทย)'
    if (!form.last_name_th.trim()) errors.last_name_th = 'กรุณาระบุนามสกุล (ภาษาไทย)'
    if (
      companySettings?.checkin_open_time &&
      companySettings?.work_start &&
      form.work_in_time &&
      (form.work_in_time < companySettings.checkin_open_time ||
        form.work_in_time > companySettings.work_start)
    ) {
      errors.work_in_time = `เวลาเข้างานต้องอยู่ระหว่าง ${companySettings.checkin_open_time} ถึง ${companySettings.work_start}`
    }
    if (form.work_in_time && form.work_out_time && form.work_out_time <= form.work_in_time) {
      errors.work_out_time = 'เวลาเลิกงานต้องช้ากว่าเวลาเข้างาน'
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      setSaveError({
        code: 'VALIDATION_ERROR',
        message: 'กรุณาตรวจสอบข้อมูลที่กรอกให้ครบถ้วนและถูกต้อง',
      })
      return
    }

    setSaving(true)
    setSaveError(null)
    setFieldErrors({})

    try {
      const payload = {
        profile: {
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
        addresses: {
          registered: { ...form.registered_address },
          current: { ...form.current_address },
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
          job_level: form.job_level.trim(),
          start_date: form.start_date,
        },
        employment: {
          calendar_id: Number(form.calendar_id),
          employee_type: form.employee_type,
          employment_type: form.employment_type,
          ...(revealSensitive ? { license_no: form.license_no.trim() || null } : {}),
          work_in_time: form.work_in_time,
          work_out_time: form.work_out_time,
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

  const isForeign = detail?.profile?.nationality_type === 'foreign'
  const canRevealDoc = Boolean(canManage && detail?.sensitive_fields?.can_reveal)
  const docLabel = isForeign ? 'เลขหนังสือเดินทาง (Passport No.)' : 'เลขประจำตัวประชาชน (13 หลัก)'
  const docDisplayValue = canRevealDoc
    ? revealSensitive
      ? (isForeign ? detail?.sensitive_fields?.passport_no : detail?.sensitive_fields?.national_id) ||
        'ไม่ได้ระบุ'
      : (isForeign
          ? detail?.sensitive_fields?.passport_no_masked
          : detail?.sensitive_fields?.national_id_masked) || 'ไม่ได้ระบุ'
    : null

  const licenseDisplayValue = canRevealDoc
    ? revealSensitive
      ? detail?.sensitive_fields?.license_no || 'ไม่ได้ระบุ'
      : detail?.sensitive_fields?.license_no_masked || 'ไม่ได้ระบุ'
    : null

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isBusy) {
          onClose?.()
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
              <span>{detail?.full_name_th || 'รายละเอียดข้อมูลพนักงาน'}</span>
              {detail?.employee_code && (
                <StatusBadge variant="neutral" label={detail.employee_code} showDot={false} />
              )}
              {detail?.status === 'resigned' && (
                <StatusBadge variant="danger" label="ลาออกแล้ว" />
              )}
            </h2>
            {detail && (
              <p className="emp-modal-sub">
                {detail.full_name_en} · {detail.org?.company_name} · {detail.org?.team_name} ·{' '}
                {detail.org?.position_name}
              </p>
            )}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClose}
            disabled={isBusy}
          >
            ปิด
          </button>
        </div>

        {loading && (
          <div className="data-table__state">กำลังโหลดข้อมูลรายละเอียดพนักงาน...</div>
        )}

        {!loading && loadError && (
          <ErrorMessage
            title="ไม่สามารถโหลดรายละเอียดพนักงานได้"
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
            {/* Tabs (3 แท็บสำหรับ LEAD, 4 แท็บสำหรับ HR / ADMIN / SA) */}
            <div className="tabs-bar" role="tablist" aria-label="หมวดข้อมูลพนักงาน">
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
                  {tab.label}
                </button>
              ))}
            </div>

            {activeTab !== 'leave-quota' ? (
              <form onSubmit={handleSave} className="lq-stack" noValidate>
                {saveError && (
                  <ErrorMessage
                    title="ไม่สามารถบันทึกการแก้ไขได้"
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
                      <div className="kv-k">ข้อมูลเอกสารยืนยันตัวตน (เข้ารหัส)</div>
                      {!canRevealDoc && (
                        <div className="mut">
                          สงวนสิทธิ์การเข้าถึงข้อมูลเอกสารลับ (แสดงเฉพาะฝ่าย HR / Admin / Super admin)
                        </div>
                      )}
                    </div>
                    {canRevealDoc ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setRevealSensitive((prev) => !prev)}
                      >
                        {revealSensitive ? 'ซ่อนเลข' : 'แสดงเลขเต็ม'}
                      </button>
                    ) : (
                      <StatusBadge variant="neutral" label="สงวนสิทธิ์" showDot={false} />
                    )}
                  </div>

                  {canRevealDoc && (
                    <>
                      <div className="sensitive-row">
                        <span className="kv-k">{docLabel}</span>
                        <span className="mono">{docDisplayValue}</span>
                      </div>
                      <div className="sensitive-row">
                        <span className="kv-k">เลขที่ใบขับขี่</span>
                        <span className="mono">{licenseDisplayValue}</span>
                      </div>
                    </>
                  )}
                </div>

                <div className="emp-form-grid">
                  <FormField label="สัญชาติ" htmlFor={`${baseId}-d-nat`}>
                    <input
                      id={`${baseId}-d-nat`}
                      type="text"
                      className="input-control emp-readonly-input"
                      value={isForeign ? 'ต่างชาติ (Passport)' : 'ไทย'}
                      readOnly
                    />
                  </FormField>

                  <FormField label="คำนำหน้า" htmlFor={`${baseId}-d-prefix`}>
                    <select
                      id={`${baseId}-d-prefix`}
                      className="input-control"
                      value={form.title_prefix}
                      disabled={!canManage}
                      onChange={(e) => updateField('title_prefix', e.target.value)}
                    >
                      {TITLE_PREFIX_OPTIONS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </FormField>

                  <FormField
                    label="ชื่อ (ภาษาไทย)"
                    htmlFor={`${baseId}-d-fnth`}
                    required={canManage}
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
                    label="นามสกุล (ภาษาไทย)"
                    htmlFor={`${baseId}-d-lnth`}
                    required={canManage}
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

                  <FormField label="ชื่อ (ภาษาอังกฤษ)" htmlFor={`${baseId}-d-fnen`}>
                    <input
                      id={`${baseId}-d-fnen`}
                      type="text"
                      className="input-control"
                      value={form.first_name_en}
                      disabled={!canManage}
                      onChange={(e) => updateField('first_name_en', e.target.value)}
                    />
                  </FormField>

                  <FormField label="นามสกุล (ภาษาอังกฤษ)" htmlFor={`${baseId}-d-lnen`}>
                    <input
                      id={`${baseId}-d-lnen`}
                      type="text"
                      className="input-control"
                      value={form.last_name_en}
                      disabled={!canManage}
                      onChange={(e) => updateField('last_name_en', e.target.value)}
                    />
                  </FormField>

                  <FormField label="ชื่อเล่น (ไทย)" htmlFor={`${baseId}-d-nnth`}>
                    <input
                      id={`${baseId}-d-nnth`}
                      type="text"
                      className="input-control"
                      value={form.nickname_th}
                      disabled={!canManage}
                      onChange={(e) => updateField('nickname_th', e.target.value)}
                    />
                  </FormField>

                  <FormField label="ชื่อเล่น (อังกฤษ)" htmlFor={`${baseId}-d-nnen`}>
                    <input
                      id={`${baseId}-d-nnen`}
                      type="text"
                      className="input-control"
                      value={form.nickname_en}
                      disabled={!canManage}
                      onChange={(e) => updateField('nickname_en', e.target.value)}
                    />
                  </FormField>

                  <FormField label="เพศ" htmlFor={`${baseId}-d-gender`}>
                    {canManage ? (
                      <select
                        id={`${baseId}-d-gender`}
                        className="input-control"
                        value={form.gender}
                        onChange={(e) => updateField('gender', e.target.value)}
                      >
                        {GENDER_OPTIONS.map((g) => (
                          <option key={g.value} value={g.value}>
                            {g.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id={`${baseId}-d-gender`}
                        type="text"
                        className="input-control emp-readonly-input"
                        value={optionLabel(empOptions.genders, form.gender)}
                        readOnly
                      />
                    )}
                  </FormField>

                  <FormField label="วันเดือนปีเกิด" htmlFor={`${baseId}-d-dob`}>
                    <input
                      id={`${baseId}-d-dob`}
                      type="date"
                      className="input-control"
                      value={form.birth_date}
                      disabled={!canManage}
                      onChange={(e) => updateField('birth_date', e.target.value)}
                    />
                  </FormField>

                  {canManage && revealSensitive && (
                    <FormField label="แก้ไขเลขที่ใบขับขี่" htmlFor={`${baseId}-d-lic`}>
                      <input
                        id={`${baseId}-d-lic`}
                        type="text"
                        className="input-control"
                        value={form.license_no}
                        onChange={(e) => updateField('license_no', e.target.value)}
                        placeholder="เว้นว่างหากไม่มี"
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
                  <FormField label="อีเมลบริษัท (แก้ไขผ่านหน้าบัญชีผู้ใช้)" htmlFor={`${baseId}-c-email`}>
                    <input
                      id={`${baseId}-c-email`}
                      type="email"
                      className="input-control emp-readonly-input"
                      value={detail.account?.email || '-'}
                      readOnly
                    />
                  </FormField>

                  <FormField label="เบอร์โทรศัพท์มือถือ" htmlFor={`${baseId}-c-phone`}>
                    <input
                      id={`${baseId}-c-phone`}
                      type="tel"
                      className="input-control"
                      value={form.personal_phone}
                      disabled={!canManage}
                      onChange={(e) => updateField('personal_phone', e.target.value)}
                    />
                  </FormField>

                  <FormField label="เบอร์โทรศัพท์ที่ทำงาน" htmlFor={`${baseId}-c-wphone`}>
                    <input
                      id={`${baseId}-c-wphone`}
                      type="tel"
                      className="input-control"
                      value={form.work_phone}
                      disabled={!canManage}
                      onChange={(e) => updateField('work_phone', e.target.value)}
                    />
                  </FormField>

                  <FormField label="อีเมลส่วนตัว" htmlFor={`${baseId}-c-pemail`}>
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

                <h4 className="emp-section-title">ที่อยู่ตามทะเบียนบ้าน</h4>
                <div className="emp-address-grid">
                  <div className="emp-form-grid__full">
                    <FormField label="ที่อยู่" htmlFor={`${baseId}-c-regline`}>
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
                  <FormField label="แขวง / ตำบล" htmlFor={`${baseId}-c-regsub`}>
                    <input
                      id={`${baseId}-c-regsub`}
                      type="text"
                      className="input-control"
                      value={form.registered_address.subdistrict}
                      disabled={!canManage}
                      onChange={(e) => updateAddress('registered_address', 'subdistrict', e.target.value)}
                    />
                  </FormField>
                  <FormField label="เขต / อำเภอ" htmlFor={`${baseId}-c-regdist`}>
                    <input
                      id={`${baseId}-c-regdist`}
                      type="text"
                      className="input-control"
                      value={form.registered_address.district}
                      disabled={!canManage}
                      onChange={(e) => updateAddress('registered_address', 'district', e.target.value)}
                    />
                  </FormField>
                  <FormField label="จังหวัด" htmlFor={`${baseId}-c-regprov`}>
                    <input
                      id={`${baseId}-c-regprov`}
                      type="text"
                      className="input-control"
                      value={form.registered_address.province}
                      disabled={!canManage}
                      onChange={(e) => updateAddress('registered_address', 'province', e.target.value)}
                    />
                  </FormField>
                  <FormField label="รหัสไปรษณีย์" htmlFor={`${baseId}-c-regzip`}>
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

                <h4 className="emp-section-title">ที่อยู่ปัจจุบัน</h4>
                <div className="emp-address-grid">
                  <div className="emp-form-grid__full">
                    <FormField label="ที่อยู่" htmlFor={`${baseId}-c-curline`}>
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
                  <FormField label="แขวง / ตำบล" htmlFor={`${baseId}-c-cursub`}>
                    <input
                      id={`${baseId}-c-cursub`}
                      type="text"
                      className="input-control"
                      value={form.current_address.subdistrict}
                      disabled={!canManage}
                      onChange={(e) => updateAddress('current_address', 'subdistrict', e.target.value)}
                    />
                  </FormField>
                  <FormField label="เขต / อำเภอ" htmlFor={`${baseId}-c-curdist`}>
                    <input
                      id={`${baseId}-c-curdist`}
                      type="text"
                      className="input-control"
                      value={form.current_address.district}
                      disabled={!canManage}
                      onChange={(e) => updateAddress('current_address', 'district', e.target.value)}
                    />
                  </FormField>
                  <FormField label="จังหวัด" htmlFor={`${baseId}-c-curprov`}>
                    <input
                      id={`${baseId}-c-curprov`}
                      type="text"
                      className="input-control"
                      value={form.current_address.province}
                      disabled={!canManage}
                      onChange={(e) => updateAddress('current_address', 'province', e.target.value)}
                    />
                  </FormField>
                  <FormField label="รหัสไปรษณีย์" htmlFor={`${baseId}-c-curzip`}>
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

                <h4 className="emp-section-title">ผู้ติดต่อกรณีฉุกเฉิน</h4>
                <div className="emp-form-grid">
                  <FormField label="ชื่อ" htmlFor={`${baseId}-c-emfn`}>
                    <input
                      id={`${baseId}-c-emfn`}
                      type="text"
                      className="input-control"
                      value={form.emergency_first_name}
                      disabled={!canManage}
                      onChange={(e) => updateField('emergency_first_name', e.target.value)}
                    />
                  </FormField>
                  <FormField label="นามสกุล" htmlFor={`${baseId}-c-emln`}>
                    <input
                      id={`${baseId}-c-emln`}
                      type="text"
                      className="input-control"
                      value={form.emergency_last_name}
                      disabled={!canManage}
                      onChange={(e) => updateField('emergency_last_name', e.target.value)}
                    />
                  </FormField>
                  <FormField label="ความสัมพันธ์" htmlFor={`${baseId}-c-emrel`}>
                    <input
                      id={`${baseId}-c-emrel`}
                      type="text"
                      className="input-control"
                      value={form.emergency_relationship}
                      disabled={!canManage}
                      onChange={(e) => updateField('emergency_relationship', e.target.value)}
                    />
                  </FormField>
                  <FormField label="เบอร์ติดต่อฉุกเฉิน" htmlFor={`${baseId}-c-emphone`}>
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
                    <FormField label="บริษัทที่สังกัด (1 คน ต่อ 1 บริษัท)" htmlFor={`${baseId}-o-comp`}>
                      <input
                        id={`${baseId}-o-comp`}
                        type="text"
                        className="input-control emp-readonly-input"
                        value={`${detail.org?.company_name || '-'} — ${detail.org?.branch || ''}`}
                        readOnly
                      />
                    </FormField>
                  </div>

                  <FormField label="ทีม / สังกัด" htmlFor={`${baseId}-o-team`}>
                    <select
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
                    </select>
                  </FormField>

                  <FormField label="ตำแหน่งงาน" htmlFor={`${baseId}-o-pos`}>
                    <select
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
                    </select>
                  </FormField>

                  <FormField
                    label="ประเภทพนักงาน"
                    htmlFor={`${baseId}-o-etype`}
                    error={fieldErrors['employment.employee_type']}
                  >
                    <select
                      id={`${baseId}-o-etype`}
                      className="input-control"
                      value={form.employee_type}
                      disabled={!canManage}
                      onChange={(e) => updateField('employee_type', e.target.value)}
                    >
                      {EMPLOYEE_TYPE_OPTIONS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label="ประเภทการจ้าง" htmlFor={`${baseId}-o-empmode`}>
                    <select
                      id={`${baseId}-o-empmode`}
                      className="input-control"
                      value={form.employment_type}
                      disabled={!canManage}
                      onChange={(e) => updateField('employment_type', e.target.value)}
                    >
                      {EMPLOYMENT_TYPE_OPTIONS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </FormField>

                  <FormField label="วันเริ่มงาน" htmlFor={`${baseId}-o-start`}>
                    <input
                      id={`${baseId}-o-start`}
                      type="date"
                      className="input-control"
                      value={form.start_date}
                      disabled={!canManage}
                      onChange={(e) => updateField('start_date', e.target.value)}
                    />
                  </FormField>

                  <FormField
                    label="สถานที่ทำงาน"
                    htmlFor={`${baseId}-o-loc`}
                    helperText={
                      form.work_place === 'wfh'
                        ? 'Work From Home: check in ได้จากทุกที่ ไม่ตรวจ Wi‑Fi และ GPS แต่ยังคิดสายตามกติกาบริษัท'
                        : 'พนักงาน check in ได้ทุกจุดลงเวลาของบริษัท ซึ่งตั้งไว้ในหน้าองค์กร'
                    }
                  >
                    <select
                      id={`${baseId}-o-loc`}
                      className="input-control"
                      value={form.work_place}
                      disabled={!canManage}
                      onChange={(e) => updateField('work_place', e.target.value)}
                    >
                      {(empOptions.work_places.length ? empOptions.work_places : [{ value: 'office', label: 'บริษัทที่สังกัด' }]).map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.value === 'office'
                            ? [detail?.org?.company_name, detail?.org?.branch].filter(Boolean).join(' — ') || o.label
                            : o.label}
                        </option>
                      ))}
                    </select>
                  </FormField>

                  <FormField
                    label="เวลาเข้างานรายบุคคล"
                    htmlFor={`${baseId}-o-win`}
                    error={fieldErrors.work_in_time}
                    helperText={
                      companySettings
                        ? `ช่วงที่อนุญาต: ${companySettings.checkin_open_time} – ${companySettings.work_start}`
                        : undefined
                    }
                  >
                    <input
                      id={`${baseId}-o-win`}
                      type="time"
                      className="input-control"
                      value={form.work_in_time}
                      disabled={!canManage}
                      onChange={(e) => updateField('work_in_time', e.target.value)}
                    />
                  </FormField>

                  <FormField
                    label="เวลาเลิกงานรายบุคคล"
                    htmlFor={`${baseId}-o-wout`}
                    error={fieldErrors.work_out_time}
                  >
                    <input
                      id={`${baseId}-o-wout`}
                      type="time"
                      className="input-control"
                      value={form.work_out_time}
                      disabled={!canManage}
                      onChange={(e) => updateField('work_out_time', e.target.value)}
                    />
                  </FormField>

                  <div className="emp-form-grid__full">
                    <FormField label="ปฏิทินวันหยุด" htmlFor={`${baseId}-o-cal`}>
                      {canManage && calendars.length > 0 ? (
                        <select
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
                        </select>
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
                  ทรัพย์สินบริษัทที่ถือครองอยู่ ({detail.held_assets?.length || 0} รายการ)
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
                    ไม่มีรายการทรัพย์สินที่ถือครองค้างอยู่
                  </p>
                )}

                {/* ประวัติรอบการจ้างงาน (EMPLOYMENT_PERIOD) */}
                <h4 className="emp-section-title">ประวัติรอบการจ้างงาน (EMPLOYMENT_PERIOD)</h4>
                <div className="emp-periods-scroll">
                  <table className="emp-periods-table">
                    <thead>
                      <tr>
                        <th>รอบที่</th>
                        <th>บริษัท</th>
                        <th>วันที่เริ่มงาน</th>
                        <th>วันที่สิ้นสุด</th>
                        <th>เหตุผล</th>
                        <th>สถานะ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail.employment_periods || []).map((period, idx) => (
                        <tr key={period.period_id || idx}>
                          <td>{idx + 1}</td>
                          <td>{period.company_name}</td>
                          <td>{period.start_date || '-'}</td>
                          <td>{period.end_date || '-'}</td>
                          <td>
                            {period.end_reason
                              ? optionLabel(empOptions.end_reasons, period.end_reason)
                              : '-'}
                          </td>
                          <td>
                            <StatusBadge
                              variant={period.is_current ? 'success' : 'neutral'}
                              label={period.is_current ? 'ปัจจุบัน' : 'สิ้นสุดแล้ว'}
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
                  ? 'ทุกการบันทึกแก้ไขจะถูกบันทึกลงประวัติระบบ (Audit Log) อัตโนมัติ'
                  : 'มุมมองอ่านอย่างเดียวสำหรับหัวหน้าทีม'}
              </div>
              <div className="emp-modal-foot__actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={onClose}
                  disabled={saving}
                >
                  ปิด
                </button>
                {canManage && (
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {saving ? 'กำลังบันทึกข้อมูล...' : 'บันทึกการแก้ไข'}
                  </button>
                )}
              </div>
            </div>
              </form>
            ) : (
              canManage && (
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
                        ปิด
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
                            ปรับยอด / เพิ่มวันลา — {adjustTarget.leave_type_name}
                            {adjustYear ? ` (ปี ${adjustYear})` : ''}
                          </h4>
                          <p className="lq-adjust-box__summary">
                            สิทธิ์รับค่าจ้างปัจจุบัน: {formatDays(adjustTarget.entitled_days)} วัน · ยกมา:{' '}
                            {formatDays(adjustTarget.carried_days)} วัน · ใช้ไป:{' '}
                            {formatDays(adjustTarget.used_days)} วัน · คงเหลือ:{' '}
                            {formatDays(adjustTarget.remaining_days)} วัน
                          </p>
                          {quotaUnpaidSummary(adjustTarget) && (
                            <p className="lq-adjust-box__summary">{quotaUnpaidSummary(adjustTarget)}</p>
                          )}
                        </div>
                      </div>

                      {adjustError && (
                        <ErrorMessage
                          title="ไม่สามารถบันทึกการปรับยอดได้"
                          error={adjustError}
                          onDismiss={() => setAdjustError(null)}
                          showCode
                        />
                      )}

                      <div className="lq-mode-group" role="group" aria-label="รูปแบบการปรับยอดวันลา">
                        <button
                          type="button"
                          className={`lq-mode-btn ${adjustMode === 'delta' ? 'lq-mode-btn--active' : ''}`}
                          onClick={() => {
                            setAdjustMode('delta')
                            setAdjustValue('')
                            setAdjustFieldErrors({})
                          }}
                        >
                          ปรับเพิ่ม / ลดจำนวนวัน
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
                          กำหนดสิทธิ์ต่อปีใหม่
                        </button>
                      </div>

                      <div className="lq-adjust-grid">
                        <FormField
                          label={
                            adjustMode === 'set'
                              ? 'สิทธิ์ต่อปีใหม่ (วัน)'
                              : 'จำนวนวันที่ปรับ (วัน — ใส่เครื่องหมายลบเพื่อลด)'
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
                            placeholder={adjustMode === 'set' ? 'เช่น 8 หรือ 6.5' : 'เช่น 2, -1 หรือ 0.5'}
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
                              สิทธิ์ต่อปีหลังปรับ:{' '}
                              <strong>{formatDays(adjustPreview.entitled)} วัน</strong>
                            </span>
                            <span>
                              คงเหลือคาดการณ์:{' '}
                              <strong>{formatDays(adjustPreview.remaining)} วัน</strong>
                            </span>
                          </div>
                        )}

                        <div className="lq-adjust-grid__full">
                          <FormField
                            label="เหตุผลในการปรับยอด"
                            htmlFor={`${baseId}-lq-reason`}
                            required
                            error={adjustFieldErrors.reason}
                          >
                            <textarea
                              id={`${baseId}-lq-reason`}
                              rows={2}
                              className="input-control"
                              value={adjustReason}
                              placeholder="ระบุเหตุผล เช่น ปรับสิทธิ์ตามอายุงาน หรืออนุมัติวันลาพิเศษ"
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
                        หมายเหตุ: การปรับยอดวันลาทุกครั้งจะถูกบันทึกชื่อผู้ดำเนินการ วันเวลา
                        และเหตุผลลงในประวัติระบบ (Audit Log) โดยอัตโนมัติ
                      </div>

                      <div className="lq-adjust-actions">
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={handleCancelAdjust}
                          disabled={adjustSaving}
                        >
                          ยกเลิก
                        </button>
                        <button
                          type="submit"
                          className="btn btn-primary"
                          disabled={adjustSaving}
                        >
                          {adjustSaving ? 'กำลังบันทึก...' : 'บันทึกการปรับยอด'}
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
                      ทุกการปรับยอดโควตาวันลาจะถูกบันทึกลงประวัติระบบ (Audit Log) อัตโนมัติ
                    </div>
                    <div className="emp-modal-foot__actions">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={onClose}
                        disabled={adjustSaving}
                      >
                        ปิด
                      </button>
                    </div>
                  </div>
                </div>
              )
            )}
          </div>
        )}
      </div>
    </div>
  )
}
