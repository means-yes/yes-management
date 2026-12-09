import { useEffect, useId, useRef, useState } from 'react'
import { getProbationDetail, normalizeProbationError } from '../../api/probation.js'
import { ErrorMessage, StatusBadge } from '../../components/common/index.js'

const STATUS_BADGE_MAP = {
  in_probation: { variant: 'info', label: 'กำลังทดลองงาน' },
  passed: { variant: 'success', label: 'ผ่านแล้ว' },
  failed: { variant: 'danger', label: 'ไม่ผ่าน' },
}

function getStageLabel(stage, totalDays) {
  if (stage === 'pre_probation') {
    return `ขั้นที่ 1: Pre-Probation (${totalDays} วัน)`
  }
  return `ขั้นหลัก: Full Probation (${totalDays} วัน)`
}

function getCardModifier(status) {
  if (status === 'passed') return 'prb-stage-card--passed'
  if (status === 'failed') return 'prb-stage-card--failed'
  return 'prb-stage-card--active'
}

export default function ProbationHistoryModal({ item, onClose }) {
  const titleId = useId()
  const closeBtnRef = useRef(null)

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
          <div>
            <h2 id={titleId} className="prb-modal__title">
              ประวัติและไทม์ไลน์การทดลองงาน: {item.full_name}
            </h2>
            <p className="prb-modal__subtitle">
              {item.employee_code} · {item.company_name} · {item.team_name} · รอบการจ้างปัจจุบัน
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="prb-btn"
            onClick={onClose}
          >
            ปิด
          </button>
        </div>

        <div className="prb-modal__body">
          {loading ? (
            <div className="prb-state-box">กำลังโหลดประวัติการทดลองงาน...</div>
          ) : error ? (
            <ErrorMessage
              title="ไม่สามารถโหลดประวัติการทดลองงานได้"
              error={error}
              onRetry={() => setRetryKey((k) => k + 1)}
              showCode
            />
          ) : history.length === 0 ? (
            <div className="prb-state-box">ไม่พบข้อมูลประวัติการทดลองงานของพนักงานรายนี้</div>
          ) : (
            <div className="prb-timeline">
              {history.map((entry) => {
                const badge = STATUS_BADGE_MAP[entry.status] || {
                  variant: 'neutral',
                  label: entry.status,
                }
                return (
                  <div
                    key={`${entry.id}-${entry.stage}`}
                    className={`prb-stage-card ${getCardModifier(entry.status)}`}
                  >
                    <div className="prb-stage-card__title">
                      <span>{getStageLabel(entry.stage, entry.total_days)}</span>
                      <StatusBadge variant={badge.variant} label={badge.label} />
                    </div>

                    <div className="prb-stage-card__meta">
                      ช่วงวันที่: {entry.start_date} – {entry.due_date} (รวม {entry.total_days} วัน)
                    </div>

                    {entry.status === 'in_probation' ? (
                      <div className="prb-stage-card__meta">
                        ความคืบหน้าปัจจุบัน: {entry.days_elapsed} / {entry.total_days} วัน (เหลือ{' '}
                        {entry.days_left} วัน)
                      </div>
                    ) : (
                      <>
                        {entry.result_note && (
                          <p className="prb-timeline__note">หมายเหตุ: {entry.result_note}</p>
                        )}
                        <div className="prb-stage-card__meta">
                          ผู้บันทึกผล: {entry.decided_by || '-'} · วันที่บันทึก:{' '}
                          {entry.decided_at || '-'}
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="prb-modal__footer">
          <button type="button" className="prb-btn" onClick={onClose}>
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  )
}
