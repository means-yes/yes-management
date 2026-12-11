import { useEffect, useState } from 'react'
import { listLeaveTypes } from '../../api/settings.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { DataTable, ErrorMessage, StatusBadge } from '../common/index.js'
import './leave-quota.css'

export default function LeavePolicyModal({ open, onClose }) {
  const { t } = useLang()
  const [leaveTypes, setLeaveTypes] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    if (!open) return undefined
    let cancelled = false
    Promise.resolve()
      .then(() => {
        if (cancelled) return null
        setLoading(true)
        setError(null)
        return listLeaveTypes()
      })
      .then((res) => {
        if (cancelled || !res) return
        const items = Array.isArray(res?.data) ? res.data : []
        setLeaveTypes(items)
      })
      .catch((err) => {
        if (!cancelled) setError(err)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, reloadTick])

  useEffect(() => {
    if (!open) return undefined
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        onClose?.()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open) return null

  const columns = [
    {
      key: 'name',
      label: t('leave.policy.colType'),
      render: (row) => (
        <div className="lq-type-cell">
          <span className="lq-type-name">{row.name}</span>
          {row.code && <span className="lq-type-code">{row.code}</span>}
        </div>
      ),
    },
    {
      key: 'max_days_per_year',
      label: t('leave.policy.colMaxDays'),
      // วันรับค่าจ้าง และวันลาสูงสุดรวมไม่รับค่าจ้าง (11 ธ.ค. 2569)
      render: (row) => (
        <div>
          <span className="lq-num lq-num--strong">
            {row.max_days_per_year !== null && row.max_days_per_year !== undefined
              ? t('leave.policy.paidPerYear', { days: row.max_days_per_year })
              : t('leave.policy.perCompanyPolicy')}
          </span>
          {row.max_days === null ? (
            <span className="lq-sub-note">{t('leave.policy.unpaidUnlimitedNote')}</span>
          ) : Number(row.max_days) > Number(row.paid_days) ? (
            <span className="lq-sub-note">
              {t('leave.policy.unpaidMaxNote', {
                max: row.max_days,
                unpaid: Number(row.max_days) - Number(row.paid_days),
              })}
            </span>
          ) : (
            <span className="lq-sub-note">{t('leave.policy.noUnpaidNote')}</span>
          )}
        </div>
      ),
    },
    {
      key: 'count_holidays',
      label: t('leave.policy.colCountHolidays'),
      render: (row) => (
        <StatusBadge
          variant={row.count_holidays ? 'warning' : 'neutral'}
          label={
            row.count_holidays
              ? t('leave.policy.countHolidaysYes')
              : t('leave.policy.countHolidaysNo')
          }
          showDot={false}
        />
      ),
    },
    {
      key: 'require_medical_cert_days',
      label: t('leave.policy.colMedCert'),
      render: (row) =>
        row.require_medical_cert_days
          ? t('leave.policy.medCertRequired', { days: row.require_medical_cert_days })
          : t('leave.policy.medCertNotRequired'),
    },
    {
      key: 'allow_team_overlap',
      label: t('leave.policy.colOverlap'),
      render: (row) => (
        <StatusBadge
          variant={row.allow_team_overlap ? 'success' : 'warning'}
          label={
            row.allow_team_overlap
              ? t('leave.policy.overlapAllowed')
              : t('leave.policy.overlapBlocked')
          }
          showDot={false}
        />
      ),
    },
    {
      key: 'allow_during_probation',
      label: t('leave.policy.colProbation'),
      render: (row) => (
        <StatusBadge
          variant={row.allow_during_probation ? 'info' : 'neutral'}
          label={
            row.allow_during_probation
              ? t('leave.policy.probationAllowed')
              : t('leave.policy.probationAfter')
          }
          showDot={false}
        />
      ),
    },
  ]

  return (
    <div
      className="lq-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.()
      }}
    >
      <div
        className="lq-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="leave-policy-modal-title"
      >
        <div className="lq-modal__head">
          <div>
            <h2 id="leave-policy-modal-title" className="lq-modal__title">
              {t('leave.policy.title')}
            </h2>
            <p className="lq-modal__sub">{t('leave.policy.sub')}</p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm lq-touch-btn"
            onClick={onClose}
            aria-label={t('leave.policy.closeAria')}
          >
            {t('common.close')}
          </button>
        </div>

        <div className="lq-modal__body">
          {error && (
            <ErrorMessage
              error={error}
              showCode
              onRetry={() => setReloadTick((tick) => tick + 1)}
              onDismiss={() => setError(null)}
            />
          )}

          <DataTable
            columns={columns}
            rows={leaveTypes}
            loading={loading}
            emptyMessage={t('leave.policy.empty')}
          />
        </div>

        <div className="lq-modal__foot">
          <button type="button" className="btn btn-primary btn-sm lq-touch-btn" onClick={onClose}>
            {t('leave.policy.ackBtn')}
          </button>
        </div>
      </div>
    </div>
  )
}
