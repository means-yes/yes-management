import { useId, useMemo, useState } from 'react'
import { formatDays } from '../../api/leaveQuota.js'
import {
  createLeaveRequest,
  expandDateRange,
  getWeekdayOfDate,
  mapLeaveError,
  parseIsoDate,
} from '../../api/leaves.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { ErrorMessage, StatusBadge } from '../common/index.js'
import './leave-quota.css'

export default function LeaveRequestForm({
  leaveTypes = [],
  quotas = [],
  holidays = [],
  teamLeaves = [],
  isProbation = false,
  initialValues = null,
  onSubmitted = null,
  quotaYear = null,
}) {
  const { t } = useLang()
  const replacesLeaveId = initialValues?.replaces_leave_id ?? null
  const replaceCredit = Number(initialValues?.replace_credit || 0)
  const changeReasonId = useId()
  const [periodChangeReason, setPeriodChangeReason] = useState('')
  const typeId = useId()
  const periodId = useId()
  const startId = useId()
  const endId = useId()
  const reasonId = useId()
  const fileId = useId()

  const defaultTypeId =
    initialValues?.leave_type_id ?? (leaveTypes.length > 0 ? leaveTypes[0].id : '')

  const [leaveTypeId, setLeaveTypeId] = useState(String(defaultTypeId || ''))
  const [period, setPeriod] = useState(initialValues?.period || 'full')
  const [startDate, setStartDate] = useState(initialValues?.start_date || '')
  const [endDate, setEndDate] = useState(initialValues?.end_date || initialValues?.start_date || '')
  const [reason, setReason] = useState(initialValues?.reason || '')
  const [medicalFile, setMedicalFile] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const [successMsg, setSuccessMsg] = useState('')

  const activeLeaveTypeId = leaveTypeId || (leaveTypes.length > 0 ? String(leaveTypes[0].id) : '')

  const selectedType = useMemo(
    () => leaveTypes.find((lt) => String(lt.id) === String(activeLeaveTypeId)) || null,
    [leaveTypes, activeLeaveTypeId],
  )

  const selectedQuota = useMemo(
    () => quotas.find((q) => String(q.leave_type_id) === String(activeLeaveTypeId)) || null,
    [quotas, activeLeaveTypeId],
  )

  const holidaySet = useMemo(() => new Set(holidays.map((h) => h.date)), [holidays])

  const teamLeaveDates = useMemo(() => {
    const map = new Map()
    for (const item of teamLeaves) {
      if (item.status === 'rejected' || item.status === 'cancelled') continue
      const dates = expandDateRange(item.start_date, item.end_date)
      for (const d of dates) {
        const list = map.get(d) || []
        list.push(item.employee_label || 'Teammate')
        map.set(d, list)
      }
    }
    return map
  }, [teamLeaves])

  const effectiveEndDate = period === 'full' ? endDate || startDate : startDate

  const validation = useMemo(() => {
    if (!selectedType || !startDate) {
      return {
        ready: false,
        netDays: 0,
        excludedHolidays: 0,
        quotaOk: true,
        overlapOk: true,
        overlapDates: [],
        certRequired: false,
        certOk: true,
        probationBlocked: Boolean(isProbation && selectedType && !selectedType.allow_during_probation),
        dateValid: true,
      }
    }

    if (effectiveEndDate < startDate) {
      return {
        ready: false,
        netDays: 0,
        excludedHolidays: 0,
        quotaOk: true,
        overlapOk: true,
        overlapDates: [],
        certRequired: false,
        certOk: true,
        probationBlocked: Boolean(isProbation && !selectedType.allow_during_probation),
        dateValid: false,
      }
    }

    const rawDates = expandDateRange(startDate, effectiveEndDate)
    const workingDates = []
    let excludedHolidays = 0

    for (const iso of rawDates) {
      const parsed = parseIsoDate(iso)
      if (!parsed) continue
      const dow = getWeekdayOfDate(parsed.year, parsed.month, parsed.day)
      const isWeekend = dow === 0 || dow === 6
      const isCompanyHoliday = holidaySet.has(iso)

      if (selectedType.count_holidays) {
        workingDates.push(iso)
      } else if (isWeekend || isCompanyHoliday) {
        excludedHolidays += 1
      } else {
        workingDates.push(iso)
      }
    }

    const netDays = period === 'full' ? workingDates.length : workingDates.length > 0 ? 0.5 : 0
    const remaining = (selectedQuota ? Number(selectedQuota.remaining_days || 0) : 0) + replaceCredit
    const otherYear = Boolean(quotaYear) && Number(startDate.slice(0, 4)) !== Number(quotaYear)
    const quotaOk = netDays > 0 && (otherYear || remaining >= netDays)

    const overlapDates = []
    if (!selectedType.allow_team_overlap) {
      for (const iso of workingDates) {
        if (teamLeaveDates.has(iso)) {
          overlapDates.push(iso)
        }
      }
    }
    const overlapOk = overlapDates.length === 0

    const certThreshold = Number(selectedType.require_medical_cert_days || 0)
    const certRequired = certThreshold > 0 && netDays >= certThreshold
    const certOk = !certRequired || Boolean(medicalFile)
    const probationBlocked = Boolean(isProbation && !selectedType.allow_during_probation)

    return {
      ready: true,
      netDays,
      excludedHolidays,
      quotaOk,
      overlapOk,
      overlapDates,
      certRequired,
      certOk,
      probationBlocked,
      dateValid: true,
      otherYear,
    }
  }, [
    replaceCredit,
    quotaYear,
    selectedType,
    selectedQuota,
    startDate,
    effectiveEndDate,
    period,
    holidaySet,
    teamLeaveDates,
    medicalFile,
    isProbation,
  ])

  const canSubmit =
    !submitting &&
    validation.ready &&
    validation.dateValid &&
    validation.netDays > 0 &&
    validation.quotaOk &&
    validation.overlapOk &&
    validation.certOk &&
    !validation.probationBlocked &&
    reason.trim().length > 0 &&
    (!replacesLeaveId || periodChangeReason.trim().length > 0)

  function handlePeriodChange(nextPeriod) {
    setPeriod(nextPeriod)
    if (nextPeriod !== 'full' && startDate) {
      setEndDate(startDate)
    }
  }

  function handleStartDateChange(value) {
    setStartDate(value)
    if (period !== 'full' || !endDate || endDate < value) {
      setEndDate(value)
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!canSubmit || !selectedType) return

    setSubmitting(true)
    setError(null)
    setSuccessMsg('')

    try {
      let payload
      if (medicalFile) {
        const fd = new FormData()
        fd.append('leave_type_id', String(selectedType.id))
        fd.append('leave_type_name', selectedType.name)
        fd.append('period', period)
        fd.append('start_date', startDate)
        fd.append('end_date', effectiveEndDate)
        fd.append('total_days', String(validation.netDays))
        fd.append('reason', reason.trim())
        fd.append('medical_cert', medicalFile)
        if (replacesLeaveId) {
          fd.append('replaces_leave_id', String(replacesLeaveId))
          fd.append('period_change_reason', periodChangeReason.trim())
        }
        payload = fd
      } else {
        payload = {
          leave_type_id: selectedType.id,
          leave_type_name: selectedType.name,
          period,
          start_date: startDate,
          end_date: effectiveEndDate,
          total_days: validation.netDays,
          reason: reason.trim(),
          ...(replacesLeaveId
            ? { replaces_leave_id: replacesLeaveId, period_change_reason: periodChangeReason.trim() }
            : {}),
        }
      }

      const res = await createLeaveRequest(payload)
      setSuccessMsg(res?.message || t('leave.form.submitSuccessFallback'))
      setReason('')
      setPeriodChangeReason('')
      setMedicalFile(null)
      if (typeof onSubmitted === 'function') {
        onSubmitted(res?.data || null)
      }
    } catch (err) {
      setError(mapLeaveError(err))
    } finally {
      setSubmitting(false)
    }
  }

  const periodOptions = [
    { value: 'full', label: t('leave.period.fullOpt') },
    { value: 'am', label: t('leave.period.amOpt') },
    { value: 'pm', label: t('leave.period.pmOpt') },
  ]

  return (
    <section className="card card-stack" aria-label={t('leave.form.ariaLabel')}>
      <div className="lq-section-head">
        <div>
          <h3 className="lq-toolbar__title">{t('leave.form.title')}</h3>
          <p className="lq-page-head__sub">{t('leave.form.sub')}</p>
        </div>
      </div>

      {successMsg && (
        <div className="lq-banner lq-banner--success" role="status">
          <span>{successMsg}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setSuccessMsg('')}
          >
            {t('common.close')}
          </button>
        </div>
      )}

      {error && (
        <ErrorMessage
          title={t('leave.form.errorTitle')}
          error={error}
          showCode
          onDismiss={() => setError(null)}
        />
      )}

      {replacesLeaveId && (
        <div className="lq-banner lq-banner--warning" role="note">
          {t('leave.form.replaceNotice', {
            period: t(`leave.period.${initialValues?.original_period === 'am' ? 'am' : 'pm'}`),
            credit:
              replaceCredit > 0
                ? t('leave.form.replaceCreditPart', { days: formatDays(replaceCredit) })
                : '',
          })}
        </div>
      )}

      <form className="lq-form" onSubmit={handleSubmit} noValidate>
        <div className="lq-form-grid">
          <div className="lq-field">
            <label htmlFor={typeId} className="lq-field__label">
              {t('leave.form.leaveType')} <span className="lq-req">*</span>
            </label>
            <select
              id={typeId}
              className="input-control lq-touch-input"
              value={activeLeaveTypeId}
              onChange={(e) => setLeaveTypeId(e.target.value)}
              disabled={submitting || leaveTypes.length === 0}
            >
              {leaveTypes.map((lt) => (
                <option key={lt.id} value={String(lt.id)}>
                  {lt.name}
                </option>
              ))}
            </select>
          </div>

          <div className="lq-field">
            <label htmlFor={periodId} className="lq-field__label">
              {t('leave.form.periodLabel')} <span className="lq-req">*</span>
            </label>
            <select
              id={periodId}
              className="input-control lq-touch-input"
              value={period}
              onChange={(e) => handlePeriodChange(e.target.value)}
              disabled={submitting || Boolean(replacesLeaveId)}
            >
              {periodOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="lq-field">
            <label htmlFor={startId} className="lq-field__label">
              {t('leave.form.startDate')} <span className="lq-req">*</span>
            </label>
            <input
              id={startId}
              type="date"
              className="input-control lq-touch-input"
              value={startDate}
              onChange={(e) => handleStartDateChange(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div className="lq-field">
            <label htmlFor={endId} className="lq-field__label">
              {t('leave.form.endDate')} <span className="lq-req">*</span>
            </label>
            <input
              id={endId}
              type="date"
              className="input-control lq-touch-input"
              value={effectiveEndDate}
              min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)}
              disabled={submitting || period !== 'full'}
              required
            />
          </div>

          <div className="lq-field lq-field--full">
            <label htmlFor={reasonId} className="lq-field__label">
              {t('leave.form.reasonLabel')} <span className="lq-req">*</span>
            </label>
            <textarea
              id={reasonId}
              className="input-control lq-textarea"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('leave.form.reasonPlaceholder')}
              disabled={submitting}
              required
            />
          </div>

          {replacesLeaveId && (
            <div className="lq-field lq-field--full">
              <label htmlFor={changeReasonId} className="lq-field__label">
                {t('leave.form.changeReasonLabel')} <span className="lq-req">*</span>
              </label>
              <textarea
                id={changeReasonId}
                className="input-control lq-textarea"
                rows={2}
                value={periodChangeReason}
                onChange={(e) => setPeriodChangeReason(e.target.value)}
                placeholder={t('leave.form.changeReasonPlaceholder')}
                disabled={submitting}
                required
              />
            </div>
          )}

          <div className="lq-field lq-field--full">
            <label htmlFor={fileId} className="lq-field__label">
              {t('leave.form.medCertLabel')}{' '}
              {validation.certRequired && (
                <span className="lq-req">{t('leave.form.medCertRequiredTag')}</span>
              )}
            </label>
            <input
              id={fileId}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              className="input-control lq-file-input"
              onChange={(e) => setMedicalFile(e.target.files?.[0] || null)}
              disabled={submitting}
            />
            {selectedType && selectedType.require_medical_cert_days > 0 && (
              <span className="lq-field__hint">
                {t('leave.form.medCertHint', {
                  type: selectedType.name,
                  days: selectedType.require_medical_cert_days,
                })}
              </span>
            )}
          </div>
        </div>

        <div className="lq-val-box" aria-live="polite">
          <div className="lq-val-row">
            <span>{t('leave.form.netDaysLabel')}</span>
            <strong>
              {validation.ready
                ? t('leave.page.daysUnit', { days: formatDays(validation.netDays) })
                : t('leave.form.selectDatePrompt')}
              {validation.excludedHolidays > 0 &&
                t('leave.form.excludedHolidays', { count: validation.excludedHolidays })}
            </strong>
          </div>

          {!validation.dateValid && (
            <div className="lq-val-row">
              <span>{t('leave.form.dateValidityLabel')}</span>
              <StatusBadge variant="danger" label={t('leave.form.dateInvalidBadge')} />
            </div>
          )}

          {validation.probationBlocked && (
            <div className="lq-val-row">
              <span>{t('leave.form.probationLabel')}</span>
              <StatusBadge variant="danger" label={t('leave.form.probationBlockedBadge')} />
            </div>
          )}

          {validation.ready && validation.dateValid && (
            <>
              <div className="lq-val-row">
                <span>
                  {validation.otherYear
                    ? t('leave.form.quotaOtherYear', {
                        year: startDate.slice(0, 4),
                        type: selectedType?.name || '-',
                      })
                    : t('leave.form.quotaRemaining', {
                        type: selectedType?.name || '-',
                        days: selectedQuota
                          ? formatDays(Number(selectedQuota.remaining_days || 0) + replaceCredit)
                          : '0',
                      })}
                </span>
                <StatusBadge
                  variant={validation.quotaOk ? 'success' : 'danger'}
                  label={
                    validation.quotaOk ? t('leave.form.quotaOk') : t('leave.form.quotaInsufficient')
                  }
                />
              </div>

              <div className="lq-val-row">
                <span>{t('leave.form.overlapLabel')}</span>
                <StatusBadge
                  variant={validation.overlapOk ? 'success' : 'danger'}
                  label={
                    validation.overlapOk
                      ? t('leave.form.overlapOk')
                      : t('leave.form.overlapConflict', { count: validation.overlapDates.length })
                  }
                />
              </div>

              {validation.certRequired && (
                <div className="lq-val-row">
                  <span>{t('leave.form.medCertStatusLabel')}</span>
                  <StatusBadge
                    variant={validation.certOk ? 'success' : 'warning'}
                    label={
                      validation.certOk
                        ? t('leave.form.medCertAttached')
                        : t('leave.form.medCertMissing')
                    }
                  />
                </div>
              )}
            </>
          )}
        </div>

        <div className="lq-form-actions">
          <button type="submit" className="btn btn-primary lq-touch-btn" disabled={!canSubmit}>
            {submitting ? t('leave.form.submittingBtn') : t('leave.form.submitBtn')}
          </button>
        </div>
      </form>
    </section>
  )
}
