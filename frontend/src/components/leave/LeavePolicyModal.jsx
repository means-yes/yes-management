import { useEffect, useState } from 'react'
import { listLeaveTypes } from '../../api/settings.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import {
  getLeaveTypeDisplayName,
  isUnlimitedLeaveMax,
  isUnpaidLeaveType,
} from '../../utils/leaveTypeDisplay.js'
import { DataTable, ErrorMessage, StatusBadge } from '../common/index.js'
import './leave-quota.css'

export default function LeavePolicyModal({ open, onClose }) {
  const { t, lang } = useLang()
  const [leaveTypes, setLeaveTypes] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [reloadTick, setReloadTick] = useState(0)

  useBodyScrollLock(open)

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
          <span className="lq-type-name">{getLeaveTypeDisplayName(row, lang, t)}</span>
          {row.code && <span className="lq-type-code">{row.code}</span>}
        </div>
      ),
    },
    {
      key: 'max_days_per_year',
      label: t('leave.policy.colMaxDays'),
      // วันรับค่าจ้าง และวันลาสูงสุดรวมไม่รับค่าจ้าง (11 ธ.ค. 2569)
      render: (row) => {
        const paidDays = row.paid_days ?? row.default_days ?? row.max_days_per_year
        const unpaid = isUnpaidLeaveType({ is_paid: row.is_paid, default_days: paidDays })
        const maxDays = row.max_days
        return (
          <div>
            {unpaid ? (
              <StatusBadge variant="neutral" label={t('settings.leaveUnpaidBadge')} showDot={false} />
            ) : paidDays === null || paidDays === undefined ? (
              <StatusBadge variant="info" label={t('settings.leaveMaxUnlimited')} showDot={false} />
            ) : (
              <span className="lq-num lq-num--strong">
                {t('leave.policy.paidPerYear', { days: paidDays })}
              </span>
            )}
            {isUnlimitedLeaveMax(maxDays) ? (
              <span className="lq-sub-note">{t('settings.leaveMaxUnlimited')}</span>
            ) : Number(maxDays) > Number(paidDays ?? 0) && Number(paidDays ?? 0) > 0 ? (
              <span className="lq-sub-note">
                {t('leave.policy.unpaidMaxNote', {
                  max: maxDays,
                  unpaid: Number(maxDays) - Number(paidDays ?? 0),
                })}
              </span>
            ) : unpaid ? (
              <span className="lq-sub-note">
                {t('settings.leaveDaysUnit', { days: maxDays })}
              </span>
            ) : (
              <span className="lq-sub-note">{t('leave.policy.noUnpaidNote')}</span>
            )}
          </div>
        )
      },
    },
    {
      key: 'count_holidays',
      label: t('leave.policy.colCountHolidays'),
      render: (row) => {
        const countsHolidays = Boolean(row.count_holidays ?? row.counts_holidays)
        return (
          <StatusBadge
            variant={countsHolidays ? 'warning' : 'neutral'}
            label={
              countsHolidays
                ? t('leave.policy.countHolidaysYes')
                : t('leave.policy.countHolidaysNo')
            }
            showDot={false}
          />
        )
      },
    },
    {
      key: 'require_medical_cert_days',
      label: t('leave.policy.colMedCert'),
      render: (row) => {
        const certDays = Number(row.require_medical_cert_days ?? row.cert_required_days ?? 0)
        return certDays > 0
          ? t('leave.policy.medCertRequired', { days: certDays })
          : t('leave.policy.medCertNotRequired')
      },
    },
    {
      key: 'allow_team_overlap',
      label: t('leave.policy.colOverlap'),
      render: (row) => {
        const overlapOk = Boolean(row.allow_team_overlap ?? row.team_overlap_ok)
        return (
          <StatusBadge
            variant={overlapOk ? 'success' : 'warning'}
            label={
              overlapOk
                ? t('leave.policy.overlapAllowed')
                : t('leave.policy.overlapBlocked')
            }
            showDot={false}
          />
        )
      },
    },
    {
      key: 'allow_during_probation',
      label: t('leave.policy.colProbation'),
      render: (row) => {
        const probationOk = Boolean(row.allow_during_probation ?? row.probation_exempt)
        return (
          <StatusBadge
            variant={probationOk ? 'info' : 'neutral'}
            label={
              probationOk
                ? t('leave.policy.probationAllowed')
                : t('leave.policy.probationAfter')
            }
            showDot={false}
          />
        )
      },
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
            className="dialog-panel__close"
            onClick={onClose}
            aria-label={t('common.close')}
            title={t('common.close')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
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
      </div>
    </div>
  )
}
