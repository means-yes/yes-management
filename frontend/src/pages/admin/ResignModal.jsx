import { useEffect, useId, useRef, useState } from 'react'
import {
  getEmployee,
  normalizeEmployeeError,
  resignEmployee,
} from '../../api/employees.js'
import { ErrorMessage, FormField, StatusBadge } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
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

  const [heldAssets, setHeldAssets] = useState([])
  const [loadingAssets, setLoadingAssets] = useState(true)

  const [endDate, setEndDate] = useState('')
  const [endReason, setEndReason] = useState('resigned')
  const [deactivateAccount, setDeactivateAccount] = useState(true)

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
      const response = await resignEmployee(employee.id, {
        end_date: endDate,
        end_reason: endReason,
        deactivate_account: deactivateAccount,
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
              {employee.full_name_th} · {employee.company?.name || '-'} ·{' '}
              {employee.team?.name || '-'}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClose}
            disabled={submitting}
          >
            {t('common.close')}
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
            error={fieldErrors.end_date}
          >
            <input
              id={`${baseId}-end-date`}
              type="date"
              className="input-control"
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
            <select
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
            </select>
          </FormField>

          <label className="emp-chk-wrap">
            <input
              type="checkbox"
              checked={deactivateAccount}
              onChange={(e) => setDeactivateAccount(e.target.checked)}
              disabled={submitting}
            />
            <span>{t('employees.resignModal.deactivateAccount')}</span>
          </label>

          <div className="info-note">
            {t('employees.resignModal.keepHistoryNote', { code: employee.employee_code })}
          </div>

          <div className="emp-modal-foot">
            <span className="mut">{t('employees.resignModal.auditNote')}</span>
            <div className="emp-modal-foot__actions">
              <button
                ref={cancelBtnRef}
                type="button"
                className="btn btn-secondary"
                onClick={onClose}
                disabled={submitting}
              >
                {t('common.cancel')}
              </button>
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
