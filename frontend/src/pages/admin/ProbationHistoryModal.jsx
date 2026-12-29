import { useEffect, useId, useRef, useState } from 'react'
import { getProbationDetail, normalizeProbationError } from '../../api/probation.js'
import { EmployeeAvatar, ErrorMessage, StatusBadge } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { formatDateDDMMYYYY, formatDateTimeDDMMYYYY } from '../../utils/dateText.js'

const STATUS_BADGE_MAP = {
  in_probation: { variant: 'info', labelKey: 'probation.historyModal.statusInProbation' },
  passed: { variant: 'success', labelKey: 'probation.historyModal.statusPassed' },
  failed: { variant: 'danger', labelKey: 'probation.historyModal.statusFailed' },
}

function getStageLabel(stage, totalDays, t) {
  if (stage === 'pre_probation') {
    return t('probation.historyModal.stagePre', { days: totalDays })
  }
  return t('probation.historyModal.stageFull', { days: totalDays })
}

function getCardModifier(status) {
  if (status === 'passed') return 'prb-stage-card--passed'
  if (status === 'failed') return 'prb-stage-card--failed'
  return 'prb-stage-card--active'
}

export default function ProbationHistoryModal({ item, onClose }) {
  const { t } = useLang()
  const titleId = useId()
  const closeBtnRef = useRef(null)
  useBodyScrollLock(Boolean(item))

  const [detail, setDetail] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    closeBtnRef.current?.focus()
  }, [])

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  useEffect(() => {
    if (!item?.id) return
    let cancelled = false

    async function fetchDetail() {
      setLoading(true)
      setError(null)
      try {
        const response = await getProbationDetail(item.id)
        if (!cancelled) {
          setDetail(response?.data ?? null)
        }
      } catch (err) {
        if (!cancelled) {
          setError(normalizeProbationError(err))
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    fetchDetail()
    return () => {
      cancelled = true
    }
  }, [item?.id, retryKey])

  if (!item) return null

  const history = Array.isArray(detail?.stage_history) ? detail.stage_history : []

  return (
    <div
      className="prb-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        className="prb-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="prb-modal__handle" aria-hidden="true" />

        <div className="prb-modal__header">
          <div className="prb-modal__person">
            <EmployeeAvatar code={item.employee_code} name={item.full_name} />
            <div>
              <h2 id={titleId} className="prb-modal__title">
                {t('probation.historyModal.title', { name: item.full_name })}
              </h2>
              <p className="prb-modal__subtitle">
                {item.employee_code} · {item.company_name} · {item.team_name} · {t('probation.historyModal.currentPeriod')}
              </p>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="dialog-panel__close"
            onClick={onClose}
            aria-label={t('common.close')}
          >
            ×
          </button>
        </div>

        <div className="prb-modal__body">
          {loading ? (
            <div className="prb-state-box">{t('probation.historyModal.loading')}</div>
          ) : error ? (
            <ErrorMessage
              title={t('probation.historyModal.loadError')}
              error={error}
              onRetry={() => setRetryKey((k) => k + 1)}
              showCode
            />
          ) : history.length === 0 ? (
            <div className="prb-state-box">{t('probation.historyModal.empty')}</div>
          ) : (
            <div className="prb-vtimeline">
              {history.map((entry) => {
                const badge = STATUS_BADGE_MAP[entry.status] || {
                  variant: 'neutral',
                  label: entry.status,
                }
                const dotMod =
                  entry.status === 'passed'
                    ? 'prb-vtimeline__dot--passed'
                    : entry.status === 'failed'
                      ? 'prb-vtimeline__dot--failed'
                      : ''
                return (
                  <div key={`${entry.id}-${entry.stage}`} className="prb-vtimeline__item">
                    <span className={`prb-vtimeline__dot ${dotMod}`} aria-hidden="true" />
                    <div className={`prb-vtimeline__card ${getCardModifier(entry.status)}`}>
                      <div className="prb-stage-card__title">
                        <span>{getStageLabel(entry.stage, entry.total_days, t)}</span>
                        <StatusBadge variant={badge.variant} label={badge.labelKey ? t(badge.labelKey) : badge.label} />
                      </div>

                      <div className="prb-stage-card__meta">
                        {t('probation.historyModal.dateRange', {
                          start: formatDateDDMMYYYY(entry.start_date),
                          due: formatDateDDMMYYYY(entry.due_date),
                          days: entry.total_days,
                        })}
                      </div>

                      {entry.status === 'in_probation' ? (
                        <div className="prb-stage-card__meta">
                          {t('probation.historyModal.progress', {
                            elapsed: entry.days_elapsed,
                            total: entry.total_days,
                            left: entry.days_left,
                          })}
                        </div>
                      ) : (
                        <>
                          {entry.result_note && (
                            <p className="prb-timeline__note">
                              {t('probation.historyModal.note', { note: entry.result_note })}
                            </p>
                          )}
                          <div className="prb-stage-card__meta">
                            {t('probation.historyModal.decidedBy', {
                              by: entry.decided_by || '-',
                              at: formatDateTimeDDMMYYYY(entry.decided_at),
                            })}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

      </div>
    </div>
  )
}
