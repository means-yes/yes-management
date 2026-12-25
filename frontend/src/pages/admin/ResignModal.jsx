import { useEffect, useId, useRef, useState } from 'react'
import {
  getEmployee,
  normalizeEmployeeError,
  resignEmployee,
} from '../../api/employees.js'
import { DateInput, EmployeeAvatar, ErrorMessage, FormField, InternTag, StatusBadge, SelectDropdown } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import useEmployeeOptions from '../../hooks/useEmployeeOptions.js'

export default function ResignModal({ employee, onClose, onResigned }) {
  if (!employee) return null
  return (
    <ResignModalContent
      key={employee.id}
      employee={employee}
      onClose={onClose}
      onResigned={onResigned}
    />
  )
}

function ResignModalContent({ employee, onClose, onResigned }) {
  const { t } = useLang()
  // เหตุผลการสิ้นสุดการจ้างจาก Backend (GET /v1/employees/options · end_reasons) · text แปลตามภาษาที่เลือก
  const RESIGN_REASON_OPTIONS = useEmployeeOptions().options.end_reasons
  const baseId = useId()
  const titleId = `${baseId}-title`
  const cancelBtnRef = useRef(null)

  useBodyScrollLock(true)

  const [heldAssets, setHeldAssets] = useState([])
  const [loadingAssets, setLoadingAssets] = useState(true)

  const [endDate, setEndDate] = useState('')
  const [endReason, setEndReason] = useState('resigned')

  const [fieldErrors, setFieldErrors] = useState({})
  const [submitError, setSubmitError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    cancelBtnRef.current?.focus()
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !submitting) {
        onClose?.()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [submitting, onClose])

  useEffect(() => {
    let cancelled = false
    getEmployee(employee.id)
      .then((res) => {
        if (!cancelled) {
          setHeldAssets(res?.data?.held_assets || [])
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHeldAssets([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingAssets(false)
      })
    return () => {
      cancelled = true
    }
  }, [employee.id])

  async function handleSubmit(event) {
    event.preventDefault()
    const errors = {}
    if (!endDate) errors.end_date = t('employees.resignModal.errEndDate')
    if (!endReason) errors.end_reason = t('employees.resignModal.errEndReason')

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      return
    }

    setFieldErrors({})
    setSubmitError(null)
    setSubmitting(true)

    try {
      // ส่งเป็นคำขอให้ CEO อนุมัติ (Backend ตอบ 202) การลาออกและการปิดบัญชีมีผลเมื่ออนุมัติและพ้นวันที่มีผล
      const response = await resignEmployee(employee.id, {
        end_date: endDate,
        end_reason: endReason,
      })
      onResigned?.(response)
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

  const assetsCount = heldAssets.length > 0 ? heldAssets.length : employee.held_assets_count || 0

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose?.()
        }
      }}
    >
      <div
        className="dialog-panel emp-modal-panel emp-modal-panel--narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="emp-modal-head">
          <div>
            <h2 id={titleId} className="emp-modal-title">
              <span>{t('employees.resignModal.title')}</span>
              <StatusBadge variant="neutral" label={employee.employee_code} showDot={false} />
            </h2>
            <p className="emp-modal-sub">
              <EmployeeAvatar code={employee.employee_code} name={employee.full_name_th} size="sm" />
              {employee.full_name_th} · {employee.org?.company_name || '-'} ·{' '}
              {employee.org?.team_name || '-'}
              <InternTag code={employee.employee_code} />
            </p>
          </div>
          <button
            ref={cancelBtnRef}
            type="button"
            className="dialog-panel__close"
            onClick={onClose}
            disabled={submitting}
            aria-label={t('common.cancel')}
            title={t('common.cancel')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {submitError && (
          <ErrorMessage
            title={t('employees.resignModal.submitError')}
            error={submitError}
            onDismiss={() => setSubmitError(null)}
            showCode
          />
        )}

        {/* แจ้งเตือนทรัพย์สินที่ถือครองค้างอยู่ */}
        {loadingAssets && assetsCount > 0 && (
          <div className="emp-warn-note">{t('employees.resignModal.checkingAssets')}</div>
        )}

        {!loadingAssets && heldAssets.length > 0 && (
          <div className="emp-warn-note" role="alert">
            <strong>
              {t('employees.resignModal.heldAssetsWarn', { count: heldAssets.length })}
            </strong>
            <ul className="emp-warn-note__list">
              {heldAssets.map((asset) => (
                <li key={asset.id}>
                  <span className="mono">{asset.asset_code}</span> — {asset.name} ({asset.category})
                </li>
              ))}
            </ul>
            <span>{t('employees.resignModal.heldAssetsNote')}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="emp-modal-body" noValidate>
          <FormField
            label={t('employees.resignModal.endDateLabel')}
            htmlFor={`${baseId}-end-date`}
            required
            helperText={t('employees.resignModal.endDateHelper')}
            error={fieldErrors.end_date}
          >
            <DateInput
              id={`${baseId}-end-date`}
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value)
                if (fieldErrors.end_date) {
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next.end_date
                    return next
                  })
                }
              }}
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.end_date)}
            />
          </FormField>

          <FormField
            label={t('employees.resignModal.endReasonLabel')}
            htmlFor={`${baseId}-end-reason`}
            required
            error={fieldErrors.end_reason}
          >
            <SelectDropdown
              id={`${baseId}-end-reason`}
              className="input-control"
              value={endReason}
              onChange={(e) => setEndReason(e.target.value)}
              disabled={submitting}
            >
              {RESIGN_REASON_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.text}
                </option>
              ))}
            </SelectDropdown>
          </FormField>

          {/* ระบบปิดบัญชีเองเมื่อการลาออกมีผล จึงแสดงเป็นข้อความแจ้ง ไม่ใช่ตัวเลือก */}
          <p className="mut">{t('employees.resignModal.deactivateAccount')}</p>

          <div className="info-note emp-resign-notes" role="note">
            <strong>{t('employees.resignModal.noteTitle')}</strong>
            <ol className="emp-resign-notes__list">
              <li>{t('employees.resignModal.effectiveDateNote')}</li>
              <li>{t('employees.resignModal.ceoApprovalNote')}</li>
              <li>
                {t('employees.resignModal.keepHistoryNote', { code: employee.employee_code })}
              </li>
            </ol>
          </div>

          <div className="emp-modal-foot">
            <span className="mut">{t('employees.resignModal.auditNote')}</span>
            <div className="emp-modal-foot__actions">
              <button type="submit" className="btn btn-danger-solid" disabled={submitting}>
                {submitting ? t('common.processing') : t('employees.resignModal.confirmBtn')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
