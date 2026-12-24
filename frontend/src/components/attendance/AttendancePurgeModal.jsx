import { useEffect, useId, useRef, useState } from 'react'
import { purgeAttendance, toMappedError } from '../../api/attendance.js'
import { listEmployees } from '../../api/employees.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { formatEmployeeDisplayName } from '../../utils/employeeName.js'
import { DateInput, EmployeeAvatar, ErrorMessage, FormField, InternTag, SelectDropdown } from '../common/index.js'

// ขาดงาน = ช่วงนี้ไม่นับขาดงาน · ลา = ลบใบลา (เพิ่ม 22 ธ.ค. 2569 · test-plan AP11)
const STATUS_OPTIONS = ['on_time', 'late', 'absent_half_morning', 'absent', 'leave']
const TYPE_OPTIONS = ['attendances', 'time_corrections', 'early_leave_requests', 'leave_requests']

/**
 * ล้างข้อมูลการลงเวลา (Feature 4 · Super admin เท่านั้น · 17 ธ.ค. 2569)
 * ตัวกรอง (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan AP5–AP7): ช่วงวันที่หรือทุกช่วงเวลา · บริษัท · สถานะ · พนักงาน · ประเภทข้อมูล
 * ไม่เลือกสถานะ พนักงาน หรือประเภท = ทั้งหมด · เลือกลบการลงเวลาแล้วคำขอแก้เวลาของแถวนั้นถูกลบตามเสมอ (ล็อกช่องไว้)
 * ระบบนับจำนวนที่จะถูกลบให้ก่อน (dry_run) และต้องพิมพ์คำยืนยันให้ตรงก่อนปุ่มลบจะกดได้ · Backend ตรวจสิทธิ์และ confirm ซ้ำอีกชั้น
 */
export default function AttendancePurgeModal({ open, companies = [], defaults = {}, onClose, onPurged }) {
  if (!open) return null
  return <PurgeModalContent companies={companies} defaults={defaults} onClose={onClose} onPurged={onPurged} />
}

function todayIso() {
  const now = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function PurgeModalContent({ companies, defaults, onClose, onPurged }) {
  const { t } = useLang()
  const baseId = useId()
  const titleId = `${baseId}-title`
  const cancelBtnRef = useRef(null)
  useBodyScrollLock(true)

  const [dateFrom, setDateFrom] = useState(defaults.date_from || defaults.date_to || todayIso())
  const [dateTo, setDateTo] = useState(defaults.date_to || defaults.date_from || todayIso())
  const [companyId, setCompanyId] = useState(defaults.company_id || '')
  const [allDates, setAllDates] = useState(false)
  const [statuses, setStatuses] = useState([])
  const [types, setTypes] = useState(TYPE_OPTIONS)
  // พนักงานที่เลือก [{ id, label }] · ค้นจากชื่อไทย อังกฤษ ชื่อเล่น หรือรหัส (รวมผู้ลาออก)
  const [pickedEmployees, setPickedEmployees] = useState([])
  const [employeeQuery, setEmployeeQuery] = useState('')
  const [employeeResults, setEmployeeResults] = useState([])
  const [confirmText, setConfirmText] = useState('')
  const [preview, setPreview] = useState(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [submitError, setSubmitError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const confirmWord = t('adminAttendance.purge.confirmWord')
  const rangeError = !allDates && dateFrom && dateTo && dateTo < dateFrom ? t('adminAttendance.purge.errRange') : ''
  const rangeReady = (allDates || Boolean(dateFrom && dateTo)) && !rangeError && types.length > 0
  const employeeIds = pickedEmployees.map((e) => e.id)
  const filterKey = `${statuses.join(',')}|${types.join(',')}|${employeeIds.join(',')}`
  const attendanceLocked = types.includes('attendances')

  function toggleIn(list, value) {
    return list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
  }

  function toggleType(value) {
    setTypes((prev) => {
      let next = toggleIn(prev, value)
      // ลบการลงเวลาแล้วคำขอแก้เวลาของแถวนั้นถูกลบตามเสมอ
      if (next.includes('attendances') && !next.includes('time_corrections')) next = [...next, 'time_corrections']
      return TYPE_OPTIONS.filter((v) => next.includes(v))
    })
  }

  // ค้นพนักงานเพื่อเลือก (ชื่อไทย อังกฤษ ชื่อเล่น รหัส · Backend ค้นด้วย matchingName)
  useEffect(() => {
    const term = employeeQuery.trim()
    if (!term) return undefined
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const res = await listEmployees({ search: term, company_id: companyId, include_resigned: true, per_page: 20 })
        if (!cancelled) setEmployeeResults(Array.isArray(res?.data) ? res.data : [])
      } catch {
        if (!cancelled) setEmployeeResults([])
      }
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [employeeQuery, companyId])

  function pickEmployee(emp) {
    if (!pickedEmployees.some((p) => p.id === emp.id)) {
      setPickedEmployees((prev) => [...prev, { id: emp.id, name: formatEmployeeDisplayName(emp), label: `${emp.employee_code} ${formatEmployeeDisplayName(emp)}` }])
    }
    setEmployeeQuery('')
    setEmployeeResults([])
  }
  const total = preview
    ? preview.attendances + preview.time_corrections + preview.early_leave_requests + (preview.leave_requests || 0)
    : 0
  // ลบการลงเวลาโดยไม่กรองสถานะ Backend บันทึกช่วงที่ไม่นับขาดงาน (absence_range · 22 ธ.ค. 2569 test-plan AP8–AP10)
  // จึงกดล้างได้แม้ไม่มีแถวให้ลบ เช่น ช่วงที่เคยล้างไปแล้วแต่ยังแสดงขาดงาน
  const absenceRange = preview?.absence_range || null
  const canPurge = total > 0 || Boolean(absenceRange)
  const confirmMatches = confirmText.trim() === confirmWord

  useEffect(() => {
    cancelBtnRef.current?.focus()
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !submitting) onClose?.()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [submitting, onClose])

  // นับจำนวนที่จะถูกลบทุกครั้งที่เปลี่ยนช่วงวันที่หรือบริษัท (ไม่ลบจริง)
  useEffect(() => {
    if (!rangeReady) return undefined
    let cancelled = false
    const timer = setTimeout(async () => {
      setPreviewLoading(true)
      setSubmitError(null)
      try {
        const res = await purgeAttendance({ ...requestFilters(), dry_run: true })
        if (!cancelled) setPreview(res?.data || null)
      } catch (err) {
        if (!cancelled) {
          setPreview(null)
          setSubmitError(toMappedError(err))
        }
      } finally {
        if (!cancelled) setPreviewLoading(false)
      }
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // requestFilters อ่านค่าจาก state ชุดเดียวกับ dependency ด้านล่าง (filterKey รวมสถานะ ประเภท และพนักงาน)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateFrom, dateTo, companyId, rangeReady, allDates, filterKey])

  function requestFilters() {
    return {
      date_from: dateFrom,
      date_to: dateTo,
      company_id: companyId,
      all_dates: allDates,
      statuses,
      employee_ids: employeeIds,
      types: types.length === TYPE_OPTIONS.length ? [] : types,
    }
  }

  const companyLabel = companyId
    ? (() => {
        const found = companies.find((c) => String(c.id) === String(companyId))
        return found ? `${found.name}${found.branch ? ` (${found.branch})` : ''}` : preview?.company_name || '-'
      })()
    : t('adminAttendance.allCompanies')

  async function handleSubmit(event) {
    event.preventDefault()
    if (!rangeReady || !confirmMatches || !canPurge) return
    setSubmitError(null)
    setSubmitting(true)
    try {
      const res = await purgeAttendance(requestFilters())
      onPurged?.(res)
      onClose?.()
    } catch (err) {
      setSubmitError(toMappedError(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="att-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose?.()
      }}
    >
      <div className="att-modal att-modal--narrow" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="att-modal__handle" aria-hidden="true" />
        <div className="att-modal__header">
          <h2 id={titleId} className="att-modal__title">
            {t('adminAttendance.purge.title')}
          </h2>
          <button
            ref={cancelBtnRef}
            type="button"
            className="dialog-panel__close"
            disabled={submitting}
            onClick={onClose}
            aria-label={t('common.close')}
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="att-modal__body">
            {submitError && <ErrorMessage error={submitError} showCode />}

            <div className="att-banner att-banner--warning" role="alert">
              <span>{t('adminAttendance.purge.warning')}</span>
            </div>

            <label className="att-purge-check">
              <input type="checkbox" checked={allDates} disabled={submitting} onChange={(e) => setAllDates(e.target.checked)} />
              <span>{t('adminAttendance.purge.allDates')}</span>
            </label>
            {!allDates && (
              <div className="att-purge-grid">
                <FormField label={t('adminAttendance.dateFrom')} htmlFor={`${baseId}-from`} required>
                  <DateInput
                    id={`${baseId}-from`}
                    value={dateFrom}
                    disabled={submitting}
                    onChange={(e) => setDateFrom(e.target.value)}
                  />
                </FormField>
                <FormField label={t('adminAttendance.dateTo')} htmlFor={`${baseId}-to`} required error={rangeError}>
                  <DateInput
                    id={`${baseId}-to`}
                    value={dateTo}
                    disabled={submitting}
                    onChange={(e) => setDateTo(e.target.value)}
                  />
                </FormField>
              </div>
            )}

            <fieldset className="att-purge-fieldset">
              <legend>{t('adminAttendance.purge.statusLabel')}</legend>
              <div className="att-purge-options">
                {STATUS_OPTIONS.map((s) => (
                  <label key={s} className="att-purge-check">
                    <input
                      type="checkbox"
                      checked={statuses.includes(s)}
                      disabled={submitting}
                      onChange={() => setStatuses((prev) => toggleIn(prev, s))}
                    />
                    <span>{t(`adminAttendance.purge.status.${s}`)}</span>
                  </label>
                ))}
              </div>
              <p className="att-purge-hint">{t('adminAttendance.purge.statusHint')}</p>
            </fieldset>

            <fieldset className="att-purge-fieldset">
              <legend>{t('adminAttendance.purge.typeLabel')}</legend>
              <div className="att-purge-options">
                {TYPE_OPTIONS.map((type) => (
                  <label key={type} className="att-purge-check">
                    <input
                      type="checkbox"
                      checked={types.includes(type)}
                      disabled={submitting || (type === 'time_corrections' && attendanceLocked)}
                      onChange={() => toggleType(type)}
                    />
                    <span>{t(`adminAttendance.purge.type.${type}`)}</span>
                  </label>
                ))}
              </div>
              <p className="att-purge-hint">
                {types.length === 0 ? t('adminAttendance.purge.typeRequired') : t('adminAttendance.purge.typeHint')}
              </p>
            </fieldset>

            <FormField label={t('adminAttendance.companyLabel')} htmlFor={`${baseId}-company`}>
              <SelectDropdown
                id={`${baseId}-company`}
                className="att-select"
                value={companyId}
                disabled={submitting}
                onChange={(e) => setCompanyId(e.target.value)}
              >
                <option value="">{t('adminAttendance.allCompanies')}</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.branch ? ` (${c.branch})` : ''}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>

            <FormField label={t('adminAttendance.purge.employeeLabel')} htmlFor={`${baseId}-emp`}>
              <div className="att-purge-employees">
                {pickedEmployees.length > 0 && (
                  <div className="att-purge-chips">
                    {pickedEmployees.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="att-purge-chip"
                        disabled={submitting}
                        aria-label={t('adminAttendance.purge.removeEmployee', { name: p.label })}
                        onClick={() => setPickedEmployees((prev) => prev.filter((x) => x.id !== p.id))}
                      >
                        <EmployeeAvatar employeeId={p.id} name={p.name} size="sm" />
                        {p.label} <span aria-hidden="true">×</span>
                      </button>
                    ))}
                  </div>
                )}
                <input
                  id={`${baseId}-emp`}
                  className="att-input"
                  value={employeeQuery}
                  autoComplete="off"
                  disabled={submitting}
                  placeholder={t('adminAttendance.purge.employeePlaceholder')}
                  onChange={(e) => setEmployeeQuery(e.target.value)}
                />
                {employeeQuery.trim() && employeeResults.length > 0 && (
                  <ul className="att-purge-results" role="listbox">
                    {employeeResults.map((emp) => (
                      <li key={emp.id}>
                        <button type="button" onClick={() => pickEmployee(emp)}>
                          <EmployeeAvatar employeeId={emp.id} name={formatEmployeeDisplayName(emp)} size="sm" />
                          <span className="mono">{emp.employee_code}</span> {formatEmployeeDisplayName(emp)}
                          <InternTag employeeId={emp.id} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="att-purge-hint">{t('adminAttendance.purge.employeeHint')}</p>
              </div>
            </FormField>

            <div className="att-readonly-box" aria-live="polite">
              {previewLoading || !preview || !rangeReady ? (
                <span>{rangeReady ? t('adminAttendance.purge.counting') : t('adminAttendance.purge.pickRange')}</span>
              ) : (
                <>
                  <span>
                    <strong>{t('adminAttendance.purge.scope')}</strong>{' '}
                    {allDates
                      ? t('adminAttendance.purge.allDates')
                      : `${formatDate(dateFrom)}${dateTo !== dateFrom ? ` – ${formatDate(dateTo)}` : ''}`}{' '}
                    · {companyLabel}
                    {statuses.length > 0 && ` · ${statuses.map((s) => t(`adminAttendance.purge.status.${s}`)).join(', ')}`}
                    {pickedEmployees.length > 0 && ` · ${t('adminAttendance.purge.employeeCount', { count: pickedEmployees.length })}`}
                  </span>
                  <span>
                    <strong>{t('adminAttendance.purge.countAttendances')}</strong> {preview.attendances}
                  </span>
                  <span>
                    <strong>{t('adminAttendance.purge.countCorrections')}</strong> {preview.time_corrections}
                  </span>
                  <span>
                    <strong>{t('adminAttendance.purge.countEarlyLeaves')}</strong> {preview.early_leave_requests}
                  </span>
                  <span>
                    <strong>{t('adminAttendance.purge.countLeaves')}</strong> {preview.leave_requests || 0}
                  </span>
                  {absenceRange && (
                    <span>
                      {absenceRange.from
                        ? t('adminAttendance.purge.absenceNote', { from: formatDate(absenceRange.from), to: formatDate(absenceRange.to) })
                        : t('adminAttendance.purge.absenceNoteAll', { to: formatDate(absenceRange.to) })}
                    </span>
                  )}
                </>
              )}
            </div>

            <FormField
              label={t('adminAttendance.purge.confirmLabel', { word: confirmWord })}
              htmlFor={`${baseId}-confirm`}
              required
              helperText={t('adminAttendance.purge.auditNote')}
            >
              <input
                id={`${baseId}-confirm`}
                className="att-input"
                value={confirmText}
                autoComplete="off"
                placeholder={confirmWord}
                disabled={submitting || !canPurge}
                onChange={(e) => setConfirmText(e.target.value)}
              />
            </FormField>
          </div>

          <div className="att-modal__footer">
            <button
              type="submit"
              className="att-btn att-btn--danger"
              disabled={submitting || previewLoading || !rangeReady || !confirmMatches || !canPurge}
            >
              {submitting ? t('common.processing') : t('adminAttendance.purge.confirmBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
