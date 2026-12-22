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

const EMPTY_FORM = {
  work_start: '',
  work_end: '',
  half_day_split: '',
  late_threshold: '',
  late_grace_seconds: '',
  late_count_limit: '',
  reminder_minutes: '',
  approval_deadline_days: '',
  leave_hours_per_day: '',
  pre_probation_days: '',
  pre_probation_alert_days: '',
  probation_days: '',
  probation_alert_days: '',
  internship_days: '',
  internship_alert_days: '',
  upcoming_alert_days: '',
  carry_over_until: '',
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

  const carryOver = values.carry_over_until.trim()
  if (carryOver && !CARRY_OVER_PATTERN.test(carryOver)) {
    errors.carry_over_until = t('settings.rulesErrCarryOver')
  }

  return errors
}

function formatCompanyOption(company) {
  if (!company) return ''
  return company.branch ? `${company.name} — ${company.branch}` : company.name
}

export default function CompanyRulesTab({ onSuccess }) {
  const { t } = useLang()
  const [companies, setCompanies] = useState([])
  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [form, setForm] = useState(EMPTY_FORM)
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
        const data = response?.data || {}
        setForm({
          work_start: data.work_start ?? '',
          work_end: data.work_end ?? '',
          half_day_split: data.half_day_split ?? '',
          late_threshold: data.late_threshold ?? '',
          late_grace_seconds: data.late_grace_seconds != null ? String(data.late_grace_seconds) : '',
          late_count_limit: data.late_count_limit != null ? String(data.late_count_limit) : '',
          reminder_minutes: data.reminder_minutes != null ? String(data.reminder_minutes) : '',
          approval_deadline_days:
            data.approval_deadline_days != null ? String(data.approval_deadline_days) : '',
          leave_hours_per_day: data.leave_hours_per_day != null ? String(data.leave_hours_per_day) : '',
          pre_probation_days: data.pre_probation_days != null ? String(data.pre_probation_days) : '',
          pre_probation_alert_days: data.pre_probation_alert_days != null ? String(data.pre_probation_alert_days) : '',
          probation_days: data.probation_days != null ? String(data.probation_days) : '',
          probation_alert_days: data.probation_alert_days != null ? String(data.probation_alert_days) : '',
          internship_days: data.internship_days != null ? String(data.internship_days) : '',
          internship_alert_days: data.internship_alert_days != null ? String(data.internship_alert_days) : '',
          upcoming_alert_days: data.upcoming_alert_days != null ? String(data.upcoming_alert_days) : '',
          carry_over_until: data.carry_over_until ?? '',
        })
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
        approval_deadline_days: Number(form.approval_deadline_days),
        leave_hours_per_day: Number(form.leave_hours_per_day),
        pre_probation_days: Number(form.pre_probation_days),
        pre_probation_alert_days: Number(form.pre_probation_alert_days),
        probation_days: Number(form.probation_days),
        probation_alert_days: Number(form.probation_alert_days),
        internship_days: Number(form.internship_days),
        internship_alert_days: Number(form.internship_alert_days),
        upcoming_alert_days: Number(form.upcoming_alert_days),
        carry_over_until: form.carry_over_until.trim() || null,
      })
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

            <div className="settings-form-grid settings-form-grid--aligned">
              <FormField
                label={t('settings.rulesWorkStart')}
                htmlFor={`${idPrefix}-work-start`}
                required
                error={fieldErrors.work_start}
              >
                <input
                  id={`${idPrefix}-work-start`}
                  type="time"
                  className="input-control"
                  value={form.work_start}
                  onChange={(event) => handleFieldChange('work_start', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.work_start)}
                />
              </FormField>

              <FormField
                label={t('settings.rulesWorkEnd')}
                htmlFor={`${idPrefix}-work-end`}
                required
                error={fieldErrors.work_end}
              >
                <input
                  id={`${idPrefix}-work-end`}
                  type="time"
                  className="input-control"
                  value={form.work_end}
                  onChange={(event) => handleFieldChange('work_end', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.work_end)}
                />
              </FormField>

              <FormField
                label={t('settings.rulesHalfDaySplit')}
                htmlFor={`${idPrefix}-half-day`}
                required
                error={fieldErrors.half_day_split}
              >
                <input
                  id={`${idPrefix}-half-day`}
                  type="time"
                  className="input-control"
                  value={form.half_day_split}
                  onChange={(event) => handleFieldChange('half_day_split', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.half_day_split)}
                />
              </FormField>

              <FormField
                label={t('settings.rulesLateThreshold')}
                htmlFor={`${idPrefix}-late-threshold`}
                required
                error={fieldErrors.late_threshold}
              >
                <input
                  id={`${idPrefix}-late-threshold`}
                  type="time"
                  className="input-control"
                  value={form.late_threshold}
                  onChange={(event) => handleFieldChange('late_threshold', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.late_threshold)}
                />
              </FormField>

              {/* ช่วงผ่อนผันก่อนนับสาย (ผู้ใช้กำหนด 22 ธ.ค. 2569) ใช้กับทั้งเวลาเข้างานและเกณฑ์ขาดครึ่งเช้า */}
              <FormField
                label={t('settings.rulesLateGrace')}
                htmlFor={`${idPrefix}-late-grace`}
                error={fieldErrors.late_grace_seconds}
                helperText={t('settings.rulesLateGraceHelp', {
                  onTime: graceExample(form.work_start, form.late_grace_seconds, 0),
                  half: graceExample(form.late_threshold, form.late_grace_seconds, 1),
                })}
              >
                <input
                  id={`${idPrefix}-late-grace`}
                  type="number"
                  min="0"
                  max="600"
                  step="1"
                  className="input-control"
                  value={form.late_grace_seconds}
                  onChange={(event) => handleFieldChange('late_grace_seconds', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.late_grace_seconds)}
                />
              </FormField>

              <FormField
                label={t('settings.rulesLateCountLimit')}
                htmlFor={`${idPrefix}-late-limit`}
                required
                error={fieldErrors.late_count_limit}
              >
                <input
                  id={`${idPrefix}-late-limit`}
                  type="number"
                  min="1"
                  step="1"
                  className="input-control"
                  value={form.late_count_limit}
                  onChange={(event) => handleFieldChange('late_count_limit', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.late_count_limit)}
                />
              </FormField>
            </div>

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

            <div className="settings-form-grid settings-form-grid--aligned">
              <FormField
                label={t('settings.rulesReminderMinutes')}
                htmlFor={`${idPrefix}-reminder`}
                required
                error={fieldErrors.reminder_minutes}
              >
                <input
                  id={`${idPrefix}-reminder`}
                  type="number"
                  min="0"
                  step="1"
                  className="input-control"
                  value={form.reminder_minutes}
                  onChange={(event) => handleFieldChange('reminder_minutes', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.reminder_minutes)}
                />
              </FormField>

              <FormField
                label={t('settings.rulesApprovalDeadline')}
                htmlFor={`${idPrefix}-deadline`}
                required
                error={fieldErrors.approval_deadline_days}
              >
                <input
                  id={`${idPrefix}-deadline`}
                  type="number"
                  min="1"
                  step="1"
                  className="input-control"
                  value={form.approval_deadline_days}
                  onChange={(event) =>
                    handleFieldChange('approval_deadline_days', event.target.value)
                  }
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.approval_deadline_days)}
                />
              </FormField>

              {/* Feature 5 · ลารายชั่วโมงหักโควตา = ชั่วโมงที่ลา ÷ ค่านี้ */}
              <FormField
                label={t('settings.leaveHoursLabel')}
                htmlFor={`${idPrefix}-leave-hours`}
                required
                helperText={t('settings.leaveHoursHelper')}
                error={fieldErrors.leave_hours_per_day}
              >
                <input
                  id={`${idPrefix}-leave-hours`}
                  type="number"
                  min="1"
                  max="24"
                  step="0.5"
                  className="input-control"
                  value={form.leave_hours_per_day}
                  onChange={(event) => handleFieldChange('leave_hours_per_day', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.leave_hours_per_day)}
                />
              </FormField>

              {/* Feature 8 · ทดลองงาน: นับทุกวันรวมวันหยุด ค่าใหม่มีผลกับรอบทดลองงานที่เริ่มหลังบันทึก */}
              <FormField
                label={t('settings.rulesPreProbationDays')}
                htmlFor={`${idPrefix}-pre-probation-days`}
                required
                error={fieldErrors.pre_probation_days}
              >
                <input
                  id={`${idPrefix}-pre-probation-days`}
                  type="number"
                  min="1"
                  step="1"
                  className="input-control"
                  value={form.pre_probation_days}
                  onChange={(event) => handleFieldChange('pre_probation_days', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.pre_probation_days)}
                />
              </FormField>

              <FormField
                label={t('settings.rulesPreProbationAlert')}
                htmlFor={`${idPrefix}-pre-probation-alert-days`}
                required
                error={fieldErrors.pre_probation_alert_days}
              >
                <input
                  id={`${idPrefix}-pre-probation-alert-days`}
                  type="number"
                  min="0"
                  step="1"
                  className="input-control"
                  value={form.pre_probation_alert_days}
                  onChange={(event) => handleFieldChange('pre_probation_alert_days', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.pre_probation_alert_days)}
                />
              </FormField>

              <FormField
                label={t('settings.rulesProbationDays')}
                htmlFor={`${idPrefix}-probation-days`}
                required
                error={fieldErrors.probation_days}
              >
                <input
                  id={`${idPrefix}-probation-days`}
                  type="number"
                  min="1"
                  step="1"
                  className="input-control"
                  value={form.probation_days}
                  onChange={(event) => handleFieldChange('probation_days', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.probation_days)}
                />
              </FormField>

              <FormField
                label={t('settings.rulesProbationAlert')}
                htmlFor={`${idPrefix}-probation-alert-days`}
                required
                error={fieldErrors.probation_alert_days}
              >
                <input
                  id={`${idPrefix}-probation-alert-days`}
                  type="number"
                  min="0"
                  step="1"
                  className="input-control"
                  value={form.probation_alert_days}
                  onChange={(event) => handleFieldChange('probation_alert_days', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.probation_alert_days)}
                />
              </FormField>

              <FormField
                label={t('settings.rulesInternshipDays')}
                htmlFor={`${idPrefix}-internship-days`}
                helperText={t('settings.rulesInternshipDaysHelper')}
                required
                error={fieldErrors.internship_days}
              >
                <input
                  id={`${idPrefix}-internship-days`}
                  type="number"
                  min="1"
                  step="1"
                  className="input-control"
                  value={form.internship_days}
                  onChange={(event) => handleFieldChange('internship_days', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.internship_days)}
                />
              </FormField>

              <FormField
                label={t('settings.rulesInternshipAlert')}
                htmlFor={`${idPrefix}-internship-alert-days`}
                required
                error={fieldErrors.internship_alert_days}
              >
                <input
                  id={`${idPrefix}-internship-alert-days`}
                  type="number"
                  min="0"
                  step="1"
                  className="input-control"
                  value={form.internship_alert_days}
                  onChange={(event) => handleFieldChange('internship_alert_days', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.internship_alert_days)}
                />
              </FormField>

              {/* พักไว้ก่อนจนกว่าจะทำระบบ notification (UPCOMING_ALERTS_ENABLED) · ค่าเดิมยังส่งกลับไปตอนบันทึก */}
              {UPCOMING_ALERTS_ENABLED && (
              <FormField
                label={t('settings.rulesUpcomingAlertDays')}
                htmlFor={`${idPrefix}-upcoming-alert-days`}
                helperText={t('settings.rulesUpcomingAlertDaysHelper')}
                required
                error={fieldErrors.upcoming_alert_days}
              >
                <input
                  id={`${idPrefix}-upcoming-alert-days`}
                  type="number"
                  min="0"
                  max="60"
                  step="1"
                  className="input-control"
                  value={form.upcoming_alert_days}
                  onChange={(event) => handleFieldChange('upcoming_alert_days', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.upcoming_alert_days)}
                />
              </FormField>
              )}

              <div className="settings-field-full">
                <FormField
                  label={t('settings.rulesCarryOverUntil')}
                  htmlFor={`${idPrefix}-carry-over`}
                  helperText={t('settings.rulesCarryOverHelper')}
                  error={fieldErrors.carry_over_until}
                >
                  <input
                    id={`${idPrefix}-carry-over`}
                    type="text"
                    className="input-control"
                    placeholder={t('settings.rulesCarryOverPlaceholder')}
                    value={form.carry_over_until}
                    onChange={(event) => handleFieldChange('carry_over_until', event.target.value)}
                    disabled={saving}
                    aria-invalid={Boolean(fieldErrors.carry_over_until)}
                  />
                </FormField>
              </div>
            </div>

            <div className="settings-info-note">
              {t('settings.rulesAuditNote')}
            </div>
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
