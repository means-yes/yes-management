import { useMemo } from 'react'
import { formatDays, quotaUnpaidSummary, roundHalfDay } from '../../api/leaveQuota.js'
import { useLang } from '../../contexts/languageContextValue.js'
import './leave-quota.css'

const RING_RADIUS = 23
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

const RING_TONES = [
  'lq-ring-card--primary',
  'lq-ring-card--info',
  'lq-ring-card--success',
  'lq-ring-card--warning',
]

function formatLeaveTypeName(name, t) {
  if (!name) return '-'
  const key = `leaveTypeNames.${name}`
  const translated = t(key)
  return translated !== key ? translated : name
}

/**
 * การ์ดโควตาวันลาแบบ SVG Ring Chart (อ้างอิง mockup leave.html SECTION 1)
 * แสดงยอดคงเหลือ / สิทธิ์ต่อปี / ยกมา / รออนุมัติ แยกตามประเภทลาจาก API
 * วงแหวนและตัวเลขหลักคือวันรับค่าจ้าง · บรรทัดล่างแสดงวันลาสูงสุดรวมไม่รับค่าจ้าง (11 ธ.ค. 2569)
 */

export default function LeaveQuotaCards({ quotas = [], leaveTypes = [], myLeaves = [], loading = false }) {
  const { t, lang } = useLang()

  const mergedQuotas = useMemo(() => {
    const existingIds = new Set(quotas.map((q) => Number(q.leave_type_id)))
    const extras = (leaveTypes || [])
      .filter((lt) => lt && lt.is_active !== false && !existingIds.has(Number(lt.id)))
      .map((lt) => {
        const paidDays = lt.paid_days_per_year ?? null
        return {
          id: `lt-${lt.id}`,
          leave_type_id: lt.id,
          leave_type_name: lt.name,
          leave_type_name_en: lt.name_en || null,
          entitled_days: paidDays,
          carried_days: 0,
          remaining_days: paidDays,
          max_days_per_year: lt.max_days_per_year ?? null,
          is_paid: lt.is_paid,
        }
      })
    return [...quotas, ...extras]
  }, [quotas, leaveTypes])

  const pendingByType = useMemo(() => {
    const map = new Map()
    for (const leave of myLeaves) {
      if (leave.status === 'pending' || leave.status === 'need_reason') {
        const key = Number(leave.leave_type_id)
        map.set(key, roundHalfDay((map.get(key) || 0) + Number(leave.total_days || 0)))
      }
    }
    return map
  }, [myLeaves])

  if (loading && mergedQuotas.length === 0) {
    return (
      <div className="lq-kpi-grid" aria-busy="true" aria-label={t('leaveQuota.cardsLoadingAria')}>
        {[1, 2, 3, 4].map((idx) => (
          <div key={idx} className="lq-kpi-card lq-kpi-card--skeleton">
            <div className="lq-kpi-card__body">
              <span className="lq-kpi-card__label">{t('common.loading')}</span>
              <span className="lq-kpi-card__val">-</span>
            </div>
          </div>
        ))}
      </div>
    )
  }

  if (mergedQuotas.length === 0) {
    return null
  }

  return (
    <div className="lq-kpi-grid" aria-label={t('leaveQuota.cardsAria')}>
      {mergedQuotas.map((item, idx) => {
        const isUnlimited = item.entitled_days === null || item.entitled_days === undefined
        const total = isUnlimited
          ? null
          : roundHalfDay(Number(item.entitled_days || 0) + Number(item.carried_days || 0))
        const remaining = isUnlimited ? null : roundHalfDay(item.remaining_days || 0)
        const pending = pendingByType.get(Number(item.leave_type_id)) || 0
        const pct = isUnlimited
          ? 100
          : total > 0
            ? Math.max(0, Math.min(100, Math.round((remaining / total) * 100)))
            : 0
        const dashOffset = RING_CIRCUMFERENCE * (1 - pct / 100)
        const toneClass = RING_TONES[idx % RING_TONES.length]
        const displayName =
          lang === 'en' && item.leave_type_name_en
            ? item.leave_type_name_en
            : formatLeaveTypeName(item.leave_type_name, t)
        const unlimitedLabel = lang === 'en' ? 'Unlimited' : 'ไม่จำกัด'

        return (
          <article key={item.id ?? item.leave_type_id} className={`lq-kpi-card ${toneClass}`}>
            <div className="lq-kpi-card__body">
              <span className="lq-kpi-card__label">
                {displayName}
              </span>
              <div className="lq-kpi-card__val-row">
                <span className="lq-kpi-card__val">
                  {isUnlimited ? unlimitedLabel : formatDays(remaining)}
                </span>
                {!isUnlimited && <span className="lq-kpi-card__unit">{t('leaveQuota.daysLeft')}</span>}
              </div>
              <div className="lq-kpi-card__meta">
                <span>
                  {isUnlimited
                    ? unlimitedLabel
                    : t('leaveQuota.entitledShort', { days: formatDays(item.entitled_days) })}
                </span>
                {item.carried_days > 0 && (
                  <span>
                    {t('leaveQuota.carriedShort', { days: formatDays(item.carried_days) })}
                  </span>
                )}
                {pending > 0 && (
                  <span className="lq-kpi-card__pending">
                    {t('leaveQuota.pendingShort', { days: formatDays(pending) })}
                  </span>
                )}
              </div>
              {quotaUnpaidSummary(item, t) && <div className="lq-kpi-card__meta">{quotaUnpaidSummary(item, t)}</div>}
            </div>

            <div className="lq-ring-wrap" aria-hidden="true">
              <svg viewBox="0 0 56 56" className="lq-ring-svg">
                <circle className="lq-ring-track" cx="28" cy="28" r={RING_RADIUS} />
                <circle
                  className="lq-ring-fill"
                  cx="28"
                  cy="28"
                  r={RING_RADIUS}
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={dashOffset}
                />
              </svg>
              <span className="lq-ring-pct">{pct}%</span>
            </div>
          </article>
        )
      })}
    </div>
  )
}
