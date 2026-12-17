import { useEffect, useId, useRef, useState } from 'react'
import { purgeAttendance, toMappedError } from '../../api/attendance.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { DateInput, ErrorMessage, FormField, SelectDropdown } from '../common/index.js'

/**
 * ล้างข้อมูลการลงเวลาของทุกคน (Feature 4 · Super admin เท่านั้น · 17 ธ.ค. 2569)
 * เลือกช่วงวันที่และบริษัท (หรือทุกบริษัท) ระบบนับจำนวนที่จะถูกลบให้ก่อน (dry_run)
 * ต้องพิมพ์คำยืนยันให้ตรงก่อนปุ่มลบจะกดได้ เพราะการลบย้อนกลับไม่ได้ · Backend ตรวจสิทธิ์และ confirm ซ้ำอีกชั้น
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

  const [dateFrom, setDateFrom] = useState(defaults.date_from || defaults.date_to || todayIso())
  const [dateTo, setDateTo] = useState(defaults.date_to || defaults.date_from || todayIso())
  const [companyId, setCompanyId] = useState(defaults.company_id || '')
  const [confirmText, setConfirmText] = useState('')
  const [preview, setPreview] = useState(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [submitError, setSubmitError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const confirmWord = t('adminAttendance.purge.confirmWord')
  const rangeError = dateFrom && dateTo && dateTo < dateFrom ? t('adminAttendance.purge.errRange') : ''
  const rangeReady = Boolean(dateFrom && dateTo) && !rangeError
  const total = preview ? preview.attendances + preview.time_corrections + preview.early_leave_requests : 0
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
        const res = await purgeAttendance({ date_from: dateFrom, date_to: dateTo, company_id: companyId, dry_run: true })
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
  }, [dateFrom, dateTo, companyId, rangeReady])

  const companyLabel = companyId
    ? (() => {
        const found = companies.find((c) => String(c.id) === String(companyId))
        return found ? `${found.name}${found.branch ? ` (${found.branch})` : ''}` : preview?.company_name || '-'
      })()
    : t('adminAttendance.allCompanies')

  async function handleSubmit(event) {
    event.preventDefault()
    if (!rangeReady || !confirmMatches || total === 0) return
    setSubmitError(null)
    setSubmitting(true)
    try {
      const res = await purgeAttendance({ date_from: dateFrom, date_to: dateTo, company_id: companyId })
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
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="att-modal__body">
            {submitError && <ErrorMessage error={submitError} showCode />}

            <div className="att-banner att-banner--warning" role="alert">
              <span>{t('adminAttendance.purge.warning')}</span>
            </div>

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

            <div className="att-readonly-box" aria-live="polite">
              {previewLoading || !preview || !rangeReady ? (
                <span>{rangeReady ? t('adminAttendance.purge.counting') : t('adminAttendance.purge.pickRange')}</span>
              ) : (
                <>
                  <span>
                    <strong>{t('adminAttendance.purge.scope')}</strong>{' '}
                    {formatDate(dateFrom)}
                    {dateTo !== dateFrom ? ` – ${formatDate(dateTo)}` : ''} · {companyLabel}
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
                disabled={submitting || total === 0}
                onChange={(e) => setConfirmText(e.target.value)}
              />
            </FormField>
          </div>

          <div className="att-modal__footer">
            <button ref={cancelBtnRef} type="button" className="att-btn att-btn--secondary" disabled={submitting} onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              className="att-btn att-btn--danger"
              disabled={submitting || previewLoading || !rangeReady || !confirmMatches || total === 0}
            >
              {submitting ? t('common.processing') : t('adminAttendance.purge.confirmBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
