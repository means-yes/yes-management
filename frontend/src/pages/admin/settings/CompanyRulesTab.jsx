import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../../../contexts/languageContextValue.js'
import { listCompanies } from '../../../api/organization.js'
import {
  getSystemSettings,
  normalizeSettingsError,
  updateSystemSettings,
} from '../../../api/settings.js'
import { UPCOMING_ALERTS_ENABLED } from '../../../components/calendar/useCalendarEvents.js'
import { ConfirmDialog, ErrorMessage, FormField, SelectDropdown } from '../../../components/common/index.js'
import StepperInput from './StepperInput.jsx'

const EMPTY_FORM = {
  work_start: '',
  work_end: '',
  half_day_split: '',
  late_threshold: '',
  late_grace_seconds: '',
  late_count_limit: '',
  reminder_minutes: '',
  wifi_alert_from: '',
  approval_deadline_days: '',
  leave_hours_per_day: '',
  pre_probation_days: '',
  pre_probation_alert_days: '',
  probation_days: '',
  probation_alert_days: '',
  internship_days: '',
  internship_alert_days: '',
  upcoming_alert_days: '',
  performance_weight_on_time: '',
  performance_weight_presence: '',
  performance_weight_punch: '',
  performance_level_excellent: '',
  performance_level_good: '',
  carry_over_until: '',
}

/** ค่าของบริษัทมาก่อนเสมอ ช่องที่ยังไม่ตั้งเติมจาก template กติกาเริ่มต้น (24 ธ.ค. 2569) มีผลเมื่อกดบันทึกเท่านั้น */
function toForm(data, template) {
  return Object.fromEntries(
    Object.keys(EMPTY_FORM).map((field) => [field, String(data?.[field] ?? template?.[field] ?? '')]),
  )
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

/** เวลา HH:mm + ช่วงผ่อนผัน + extra วินาที เป็น HH:mm:ss สำหรับตัวอย่างใต้ช่อง (เช่น 09:30 + 59 = 09:30:59) */
function graceExample(time, grace, extra) {
  if (!TIME_PATTERN.test(time || '')) return '-'
  const g = Number(grace)
  const total = Number(time.slice(0, 2)) * 3600 + Number(time.slice(3, 5)) * 60 + (Number.isInteger(g) && g >= 0 ? g : 0) + extra
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(Math.floor(total / 3600) % 24)}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`
}
const CARRY_OVER_PATTERN = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

const PERFORMANCE_WEIGHTS = ['performance_weight_on_time', 'performance_weight_presence', 'performance_weight_punch']

function validateForm(values, t) {
  const errors = {}

  if (!TIME_PATTERN.test(values.work_start)) {
    errors.work_start = t('settings.rulesErrWorkStart')
  }
  if (!TIME_PATTERN.test(values.late_threshold)) {
    errors.late_threshold = t('settings.rulesErrLateThreshold')
  }
  if (!TIME_PATTERN.test(values.half_day_split)) {
    errors.half_day_split = t('settings.rulesErrHalfDaySplit')
  }
  if (!TIME_PATTERN.test(values.work_end)) {
    errors.work_end = t('settings.rulesErrWorkEnd')
  }

  if (Object.keys(errors).length === 0) {
    if (values.late_threshold < values.work_start) {
      errors.late_threshold = t('settings.rulesErrLateBeforeStart')
    }
    if (values.late_threshold >= values.half_day_split) {
      errors.half_day_split = t('settings.rulesErrHalfDayBeforeLate')
    }
    if (values.half_day_split >= values.work_end) {
      errors.work_end = t('settings.rulesErrWorkEndBeforeHalfDay')
    }
  }

  // ช่วงผ่อนผันก่อนนับสาย (22 ธ.ค. 2569) ตรงกับ SystemSettingRequest: 0–600 วินาที และเข้างาน + ผ่อนผัน ต้องก่อนเวลานับขาดครึ่งเช้า
  if (values.late_grace_seconds !== '') {
    const grace = Number(values.late_grace_seconds)
    const toSeconds = (time) => Number(time.slice(0, 2)) * 3600 + Number(time.slice(3, 5)) * 60
    if (!Number.isInteger(grace) || grace < 0 || grace > 600) {
      errors.late_grace_seconds = t('settings.rulesErrLateGrace')
    } else if (!errors.work_start && !errors.late_threshold && toSeconds(values.work_start) + grace >= toSeconds(values.late_threshold)) {
      errors.late_grace_seconds = t('settings.rulesErrLateGraceWindow')
    }
  }

  const lateLimit = Number(values.late_count_limit)
  if (!values.late_count_limit || !Number.isInteger(lateLimit) || lateLimit < 1) {
    errors.late_count_limit = t('settings.rulesErrLateCountLimit')
  }

  const reminder = Number(values.reminder_minutes)
  if (values.reminder_minutes === '' || !Number.isInteger(reminder) || reminder < 0) {
    errors.reminder_minutes = t('settings.rulesErrReminderMinutes')
  }

  // ช่วงแจ้งเตือน Wi-Fi สิ้นสุดที่เวลาเข้างาน จึงต้องเริ่มก่อน (ตรงกับ SystemSettingRequest)
  if (!TIME_PATTERN.test(values.wifi_alert_from) || (!errors.work_start && values.wifi_alert_from >= values.work_start)) {
    errors.wifi_alert_from = t('settings.rulesErrWifiAlertFrom')
  }

  const deadline = Number(values.approval_deadline_days)
  if (!values.approval_deadline_days || !Number.isInteger(deadline) || deadline < 1) {
    errors.approval_deadline_days = t('settings.rulesErrApprovalDeadline')
  }
  const hoursPerDay = Number(values.leave_hours_per_day)
  if (!values.leave_hours_per_day || !(hoursPerDay >= 1 && hoursPerDay <= 24) || (hoursPerDay * 2) % 1 !== 0) {
    errors.leave_hours_per_day = t('settings.leaveHoursErr')
  }

  // Feature 9 · ตรงกับ SystemSettingRequest (0–60 วัน)
  const upcomingDays = Number(values.upcoming_alert_days)
  // ช่องนี้ซ่อนอยู่ (UPCOMING_ALERTS_ENABLED) จึงไม่ตรวจ เพื่อไม่ให้ error ที่ผู้ใช้มองไม่เห็นขวางการบันทึก
  if (UPCOMING_ALERTS_ENABLED && (values.upcoming_alert_days === '' || !Number.isInteger(upcomingDays) || upcomingDays < 0 || upcomingDays > 60)) {
    errors.upcoming_alert_days = t('settings.rulesErrUpcomingAlertDays')
  }

  // Feature 8 · ทดลองงาน: วันแจ้งเตือนต้องน้อยกว่าจำนวนวันทดลองงาน (ตรงกับ SystemSettingRequest)
  for (const [daysField, alertField, labelKey] of [
    ['pre_probation_days', 'pre_probation_alert_days', 'settings.rulesLabelPreProbation'],
    ['probation_days', 'probation_alert_days', 'settings.rulesLabelProbation'],
    // นักศึกษาฝึกงานนับเป็นจำนวนวันแบบเดียวกับทดลองงาน (21 ธ.ค. 2569)
    ['internship_days', 'internship_alert_days', 'settings.rulesLabelInternship'],
  ]) {
    const label = t(labelKey)
    const days = Number(values[daysField])
    const alert = Number(values[alertField])
    if (!values[daysField] || !Number.isInteger(days) || days < 1 || days > 365) {
      errors[daysField] = t('settings.rulesErrProbationDays', { label })
    }
    if (values[alertField] === '' || !Number.isInteger(alert) || alert < 0 || alert >= days) {
      errors[alertField] = t('settings.rulesErrProbationAlert', { label })
    }
  }

  // Feature 13 · คะแนน Performance: คะแนนเต็ม 3 ด้านรวมกันได้ 100 และระดับดีต่ำกว่าดีเยี่ยม (ตรงกับ SystemSettingRequest)
  const badWeights = PERFORMANCE_WEIGHTS.filter(
    (field) => values[field] === '' || !Number.isInteger(Number(values[field])) || Number(values[field]) < 0 || Number(values[field]) > 100,
  )
  for (const field of badWeights) errors[field] = t('settings.rulesErrPerformanceWeight')
  if (badWeights.length === 0 && PERFORMANCE_WEIGHTS.reduce((total, field) => total + Number(values[field]), 0) !== 100) {
    errors.performance_weight_on_time = t('settings.rulesErrPerformanceSum')
  }
  const badLevels = ['performance_level_excellent', 'performance_level_good'].filter(
    (field) => !/^\d+(\.\d)?$/.test(values[field]) || Number(values[field]) > 100,
  )
  for (const field of badLevels) errors[field] = t('settings.rulesErrPerformanceLevel')
  if (badLevels.length === 0 && Number(values.performance_level_good) >= Number(values.performance_level_excellent)) {
    errors.performance_level_good = t('settings.rulesErrPerformanceLevelOrder')
  }

  const carryOver = values.carry_over_until.trim()
  if (carryOver && !CARRY_OVER_PATTERN.test(carryOver)) {
    errors.carry_over_until = t('settings.rulesErrCarryOver')
  }

  return errors
}

/** ช่องในแต่ละการ์ด ปรับด้วยปุ่ม − / + (24 ธ.ค. 2569) · min / max ตรงกับ SystemSettingRequest · step ของเวลาเป็นนาที */
const WORK_FIELDS = [
  { name: 'work_start', labelKey: 'settings.rulesWorkStart', type: 'time', step: 5 },
  { name: 'work_end', labelKey: 'settings.rulesWorkEnd', type: 'time', step: 5 },
  { name: 'half_day_split', labelKey: 'settings.rulesHalfDaySplit', type: 'time', step: 5 },
  { name: 'late_threshold', labelKey: 'settings.rulesLateThreshold', type: 'time', step: 5 },
  // ช่วงผ่อนผันก่อนนับสาย (ผู้ใช้กำหนด 22 ธ.ค. 2569) ใช้กับทั้งเวลาเข้างานและเกณฑ์ขาดครึ่งเช้า
  {
    name: 'late_grace_seconds',
    labelKey: 'settings.rulesLateGrace',
    optional: true,
    max: 600,
    helper: (t, form) =>
      t('settings.rulesLateGraceHelp', {
        onTime: graceExample(form.work_start, form.late_grace_seconds, 0),
        half: graceExample(form.late_threshold, form.late_grace_seconds, 1),
      }),
  },
  { name: 'late_count_limit', labelKey: 'settings.rulesLateCountLimit', min: 1, max: 31 },
  { name: 'reminder_minutes', labelKey: 'settings.rulesReminderMinutes', step: 5, max: 120 },
  // หน้าลงเวลาแจ้งเตือน Wi-Fi ตั้งแต่เวลานี้ถึงเวลาเข้างาน (ผู้ใช้สั่ง 24 ธ.ค. 2569)
  { name: 'wifi_alert_from', labelKey: 'settings.rulesWifiAlertFrom', type: 'time', step: 5 },
  // Feature 5 · ลารายชั่วโมงหักโควตา = ชั่วโมงที่ลา ÷ ค่านี้
  { name: 'leave_hours_per_day', labelKey: 'settings.leaveHoursLabel', step: 0.5, min: 1, max: 24, helper: (t) => t('settings.leaveHoursHelper') },
]

const POLICY_FIELDS = [
  { name: 'approval_deadline_days', labelKey: 'settings.rulesApprovalDeadline', min: 1, max: 28 },
  // Feature 8 · ทดลองงาน: นับทุกวันรวมวันหยุด ค่าใหม่มีผลกับรอบทดลองงานที่เริ่มหลังบันทึก
  { name: 'pre_probation_days', labelKey: 'settings.rulesPreProbationDays', min: 1, max: 365 },
  { name: 'pre_probation_alert_days', labelKey: 'settings.rulesPreProbationAlert', max: 364 },
  { name: 'probation_days', labelKey: 'settings.rulesProbationDays', min: 1, max: 365 },
  { name: 'probation_alert_days', labelKey: 'settings.rulesProbationAlert', max: 364 },
  { name: 'internship_days', labelKey: 'settings.rulesInternshipDays', min: 1, max: 365, helper: (t) => t('settings.rulesInternshipDaysHelper') },
  { name: 'internship_alert_days', labelKey: 'settings.rulesInternshipAlert', max: 364 },
  // พักไว้ก่อนจนกว่าจะทำระบบ notification (UPCOMING_ALERTS_ENABLED) · ค่าเดิมยังส่งกลับไปตอนบันทึก
  ...(UPCOMING_ALERTS_ENABLED
    ? [{ name: 'upcoming_alert_days', labelKey: 'settings.rulesUpcomingAlertDays', max: 60, helper: (t) => t('settings.rulesUpcomingAlertDaysHelper') }]
    : []),
]

/** Feature 13 · คะแนน Performance ในรายงานรายเดือน (28 ธ.ค. 2569) */
const PERFORMANCE_FIELDS = [
  { name: 'performance_weight_on_time', labelKey: 'settings.rulesPerformanceOnTime', step: 5, max: 100 },
  { name: 'performance_weight_presence', labelKey: 'settings.rulesPerformancePresence', step: 5, max: 100 },
  { name: 'performance_weight_punch', labelKey: 'settings.rulesPerformancePunch', step: 5, max: 100 },
  { name: 'performance_level_excellent', labelKey: 'settings.rulesPerformanceExcellent', step: 0.5, max: 100 },
  { name: 'performance_level_good', labelKey: 'settings.rulesPerformanceGood', step: 0.5, max: 100 },
]

/** ตัวเลือกวันสิ้นสุดการยกยอด = วันสิ้นเดือน (MM-DD) */
const MONTH_ENDS = ['01-31', '02-28', '03-31', '04-30', '05-31', '06-30', '07-31', '08-31', '09-30', '10-31', '11-30', '12-31']

function formatMonthDay(value, lang) {
  const [month, day] = value.split('-').map(Number)
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'th-TH', { day: 'numeric', month: 'long' }).format(new Date(2024, month - 1, day))
}

const sameForm = (a, b) => Object.keys(EMPTY_FORM).every((field) => a[field] === b[field])

function formatCompanyOption(company) {
  if (!company) return ''
  return company.branch ? `${company.name} — ${company.branch}` : company.name
}

export default function CompanyRulesTab({ onSuccess }) {
  const { t, lang } = useLang()
  const [companies, setCompanies] = useState([])
  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [form, setForm] = useState(EMPTY_FORM)
  // ค่าที่โหลดหรือบันทึกล่าสุดของบริษัทที่เลือก ใช้กับปุ่มคืนค่าเดิม
  const [savedForm, setSavedForm] = useState(EMPTY_FORM)
  const [fieldErrors, setFieldErrors] = useState({})
  const [loadingCompanies, setLoadingCompanies] = useState(true)
  const [loadingSettings, setLoadingSettings] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [companiesReloadKey, setCompaniesReloadKey] = useState(0)
  const [settingsReloadKey, setSettingsReloadKey] = useState(0)
  const selectedCompanyIdRef = useRef('')

  const idPrefix = useId()

  useEffect(() => {
    let cancelled = false

    async function run() {
      try {
        const response = await listCompanies()
        if (cancelled) return
        const items = response?.data ?? []
        setCompanies(items)
        setError(null)
        if (items.length > 0 && !selectedCompanyIdRef.current) {
          const firstId = String(items[0].id)
          selectedCompanyIdRef.current = firstId
          setSelectedCompanyId(firstId)
          setLoadingSettings(true)
        }
      } catch (err) {
        if (!cancelled) {
          setError(normalizeSettingsError(err))
        }
      } finally {
        if (!cancelled) {
          setLoadingCompanies(false)
        }
      }
    }

    run()
    return () => {
      cancelled = true
    }
  }, [companiesReloadKey])

  useEffect(() => {
    if (!selectedCompanyId) return undefined
    let cancelled = false

    async function run() {
      try {
        const response = await getSystemSettings(selectedCompanyId)
        if (cancelled) return
        const loaded = toForm(response?.data, response?.template)
        setForm(loaded)
        setSavedForm(loaded)
        setFieldErrors({})
        setError(null)
      } catch (err) {
        if (!cancelled) {
          setError(normalizeSettingsError(err))
        }
      } finally {
        if (!cancelled) {
          setLoadingSettings(false)
        }
      }
    }

    run()
    return () => {
      cancelled = true
    }
  }, [selectedCompanyId, settingsReloadKey])

  const handleSelectCompany = useCallback((nextId) => {
    if (nextId === selectedCompanyIdRef.current) return
    selectedCompanyIdRef.current = nextId
    setSelectedCompanyId(nextId)
    // ล้างค่าของบริษัทเดิม ถ้าโหลดบริษัทใหม่ไม่สำเร็จจะได้ไม่บันทึกค่าผิดบริษัท
    setForm(EMPTY_FORM)
    setSavedForm(EMPTY_FORM)
    setLoadingSettings(true)
    setFieldErrors({})
    setError(null)
  }, [])

  const handleRetryLoad = useCallback(() => {
    setError(null)
    if (companies.length === 0) {
      setLoadingCompanies(true)
      setCompaniesReloadKey((prev) => prev + 1)
    } else if (selectedCompanyId) {
      setLoadingSettings(true)
      setSettingsReloadKey((prev) => prev + 1)
    }
  }, [companies.length, selectedCompanyId])

  function handleFieldChange(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }))
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[field]
        return next
      })
    }
  }

  function handleRequestSave(event) {
    event.preventDefault()
    setError(null)
    const validation = validateForm(form, t)
    if (Object.keys(validation).length > 0) {
      setFieldErrors(validation)
      setError({
        code: 'VALIDATION_ERROR',
        message: t('settings.rulesValidationSummary'),
      })
      return
    }
    setFieldErrors({})
    setConfirmOpen(true)
  }

  async function handleConfirmSave() {
    setSaving(true)
    setError(null)
    try {
      await updateSystemSettings({
        company_id: Number(selectedCompanyId),
        work_start: form.work_start,
        work_end: form.work_end,
        half_day_split: form.half_day_split,
        late_threshold: form.late_threshold,
        late_grace_seconds: form.late_grace_seconds,
        late_count_limit: Number(form.late_count_limit),
        reminder_minutes: Number(form.reminder_minutes),
        wifi_alert_from: form.wifi_alert_from,
        approval_deadline_days: Number(form.approval_deadline_days),
        leave_hours_per_day: Number(form.leave_hours_per_day),
        pre_probation_days: Number(form.pre_probation_days),
        pre_probation_alert_days: Number(form.pre_probation_alert_days),
        probation_days: Number(form.probation_days),
        probation_alert_days: Number(form.probation_alert_days),
        internship_days: Number(form.internship_days),
        internship_alert_days: Number(form.internship_alert_days),
        upcoming_alert_days: Number(form.upcoming_alert_days),
        ...Object.fromEntries(PERFORMANCE_FIELDS.map(({ name }) => [name, Number(form[name])])),
        carry_over_until: form.carry_over_until.trim() || null,
      })
      setSavedForm(form)
      setConfirmOpen(false)
      onSuccess?.(t('settings.rulesSaveSuccess'))
    } catch (err) {
      const normalized = normalizeSettingsError(err)
      setError(normalized)
      if (normalized.errors && Object.keys(normalized.errors).length > 0) {
        setFieldErrors(normalized.errors)
      }
      setConfirmOpen(false)
    } finally {
      setSaving(false)
    }
  }

  const selectedCompany = companies.find((c) => String(c.id) === String(selectedCompanyId))
  const selectedCompanyLabel = selectedCompany ? formatCompanyOption(selectedCompany) : t('settings.rulesSelectedCompanyFallback')
  const isBusy = loadingCompanies || loadingSettings || saving
  const carryOverOptions =
    form.carry_over_until && !MONTH_ENDS.includes(form.carry_over_until) ? [form.carry_over_until, ...MONTH_ENDS] : MONTH_ENDS

  /** คืนค่าบนหน้าจอเป็นค่าที่โหลดหรือบันทึกล่าสุดของบริษัทนี้ */
  function handleRestore() {
    setForm(savedForm)
    setFieldErrors({})
    setError(null)
  }

  function renderField({ name, labelKey, optional, helper, ...stepper }) {
    const id = `${idPrefix}-${name}`
    const label = t(labelKey)
    return (
      <FormField key={name} label={label} htmlFor={id} required={!optional} helperText={helper?.(t, form)} error={fieldErrors[name]}>
        <StepperInput
          {...stepper}
          id={id}
          label={label}
          value={form[name]}
          onChange={(value) => handleFieldChange(name, value)}
          disabled={saving}
          invalid={Boolean(fieldErrors[name])}
        />
      </FormField>
    )
  }

  return (
    <form className="settings-card-stack" onSubmit={handleRequestSave} noValidate>
      <div className="settings-section-head">
        <div>
          <h2 className="settings-section-title">{t('settings.rulesTitle')}</h2>
          <p className="settings-section-sub">
            {t('settings.rulesSubtitle')}
          </p>
        </div>

        <div className="settings-section-actions">
          <label className="settings-company-picker" htmlFor={`${idPrefix}-company`}>
            <span>{t('settings.rulesCompanyPickerLabel')}</span>
            <SelectDropdown
              id={`${idPrefix}-company`}
              className="input-control"
              value={selectedCompanyId}
              onChange={(event) => handleSelectCompany(event.target.value)}
              disabled={loadingCompanies || saving || companies.length === 0}
            >
              {companies.length === 0 ? (
                <option value="">{t('settings.rulesLoadingCompanies')}</option>
              ) : (
                companies.map((company) => (
                  <option key={company.id} value={String(company.id)}>
                    {formatCompanyOption(company)}
                  </option>
                ))
              )}
            </SelectDropdown>
          </label>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleRestore}
            disabled={isBusy || sameForm(form, savedForm)}
          >
            {t('settings.rulesRestore')}
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={isBusy || !selectedCompanyId}
          >
            {saving ? t('settings.rulesSaving') : t('settings.rulesSaveBtn')}
          </button>
        </div>
      </div>

      {error && (
        <ErrorMessage
          error={error}
          title={t('settings.rulesErrorTitle')}
          onRetry={loadingCompanies || !form.work_start ? handleRetryLoad : undefined}
          onDismiss={() => setError(null)}
          showCode
        />
      )}

      {loadingCompanies || loadingSettings ? (
        <div className="settings-loading-box" role="status" aria-live="polite">
          {t('settings.rulesLoadingSettings')}
        </div>
      ) : (
        <div className="settings-grid-2">
          <section className="settings-sub-card" aria-labelledby={`${idPrefix}-work-heading`}>
            <h3 id={`${idPrefix}-work-heading`} className="settings-sub-title">
              {t('settings.rulesWorkHeading')}
            </h3>

            <div className="settings-rule-list">{WORK_FIELDS.map(renderField)}</div>

            {form.work_start && form.work_end && (
              <div className="settings-info-note">
                <strong>{t('settings.rulesSummaryPrefix', { company: selectedCompanyLabel })}</strong>{' '}
                {t('settings.rulesSummaryBody', {
                  workStart: form.work_start,
                  workEnd: form.work_end,
                  lateThreshold: form.late_threshold || '-',
                  halfDaySplit: form.half_day_split || '-',
                  lateCountLimit: form.late_count_limit || '-',
                })}
              </div>
            )}
          </section>

          <section className="settings-sub-card" aria-labelledby={`${idPrefix}-policy-heading`}>
            <h3 id={`${idPrefix}-policy-heading`} className="settings-sub-title">
              {t('settings.rulesPolicyHeading')}
            </h3>

            <div className="settings-rule-list">
              {POLICY_FIELDS.map(renderField)}

              <FormField
                label={t('settings.rulesCarryOverUntil')}
                htmlFor={`${idPrefix}-carry_over_until`}
                error={fieldErrors.carry_over_until}
              >
                <SelectDropdown
                  id={`${idPrefix}-carry_over_until`}
                  className="input-control"
                  value={form.carry_over_until}
                  onChange={(event) => handleFieldChange('carry_over_until', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.carry_over_until)}
                >
                  <option value="">{t('settings.rulesCarryOverNone')}</option>
                  {carryOverOptions.map((value) => (
                    <option key={value} value={value}>
                      {formatMonthDay(value, lang)}
                    </option>
                  ))}
                </SelectDropdown>
              </FormField>
            </div>

            <div className="settings-info-note">
              {t('settings.rulesAuditNote')}
            </div>
          </section>

          <section className="settings-sub-card" style={{ gridColumn: '1 / -1' }} aria-labelledby={`${idPrefix}-performance-heading`}>
            <h3 id={`${idPrefix}-performance-heading`} className="settings-sub-title">
              {t('settings.rulesPerformanceHeading')}
            </h3>

            <div className="settings-rule-list">{PERFORMANCE_FIELDS.map(renderField)}</div>
          </section>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={t('settings.rulesConfirmTitle')}
        description={t('settings.rulesConfirmDesc', { company: selectedCompanyLabel })}
        variant="primary"
        confirmLabel={t('settings.rulesConfirmBtn')}
        cancelLabel={t('settings.rulesCancelBtn')}
        loading={saving}
        onConfirm={handleConfirmSave}
        onCancel={() => setConfirmOpen(false)}
      />
    </form>
  )
}
