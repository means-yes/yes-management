import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { internLeavesApi } from '../../api/approvals.js'
import { getPersonalDashboard, mapDashboardError } from '../../api/dashboard.js'
import { getMyLeaveQuotas } from '../../api/leaveQuota.js'
import { EmployeeAvatar, ErrorMessage, LoadingState, StatusBadge } from '../../components/common/index.js'
import LeaveQuotaTable from '../../components/leave/LeaveQuotaTable.jsx'
import { ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useAutoRefresh from '../../hooks/useAutoRefresh.js'
import { formatDate } from '../attendanceFormat.js'
import '../admin/dashboard.css'

/**
 * ข้อความรายการที่ต้องดำเนินการตามภาษาที่เลือก · สร้างจาก type + params ของ Backend
 * รายการที่ไม่รู้จัก (หรือข้อมูลจำลอง) ใช้ title / subtitle / badge_label เดิมจาก Backend
 */
function personalActionText(item, t) {
  const p = item.params || {}
  const leaveName = (name) => {
    const key = `leaveTypeNames.${name}`
    return name ? (t(key) !== key ? t(key) : name) : t('home.actions.leaveFallback')
  }
  switch (item.type) {
    case 'leave_need_reason':
      return {
        title: t('home.actions.leaveNeedReasonTitle'),
        subtitle: t('home.actions.leaveNeedReasonSub', {
          type: leaveName(p.leave_type),
          dates: p.start_date === p.end_date ? formatDate(p.start_date) : `${formatDate(p.start_date)} – ${formatDate(p.end_date)}`,
          edits: p.edits_left > 0 ? t('home.actions.editsLeft', { count: p.edits_left }) : t('home.actions.editsNone'),
        }),
        badge: t('home.actions.actionRequired'),
      }
    case 'leave_pending':
      return {
        title: t('home.actions.leavePendingTitle'),
        subtitle: t('home.actions.awaitingReview'),
        badge: t('home.actions.requestsCount', { count: p.count }),
      }
    case 'time_correction_pending':
      return {
        title: t('home.actions.timeCorrectionPendingTitle'),
        subtitle: t('home.actions.awaitingReview'),
        badge: t('home.actions.itemsCount', { count: p.count }),
      }
    default:
      return { title: item.title, subtitle: item.subtitle, badge: item.badge_label }
  }
}

function PersonalActionIcon({ type, variant }) {
  const tone =
    variant === 'danger' ? 'danger' : variant === 'info' ? 'info' : 'warning'

  if (type === 'leave_need_reason' || type === 'leave_pending') {
    return (
      <span className={`dash-action-item__icon dash-action-item__icon--${tone}`} aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      </span>
    )
  }

  return (
    <span className={`dash-action-item__icon dash-action-item__icon--${tone}`} aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    </span>
  )
}

export default function HomePage() {
  const { user, role } = useAuth()
  const { t } = useLang()
  const isLead = role === ROLES.LEAD

  const [dashboard, setDashboard] = useState(null)
  const [quotaRows, setQuotaRows] = useState([])
  const [leadInternPendingCount, setLeadInternPendingCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const loadAll = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true)
      setError(null)
      try {
        const [dashRes, quotaRes, internRes] = await Promise.all([
          getPersonalDashboard({
            actorRole: role,
            actorTeamId: user?.team_id ?? 1,
            actorCompanyId: user?.company_id ?? 1,
          }),
          getMyLeaveQuotas().catch(() => ({ data: [] })),
          isLead ? internLeavesApi.list({ status: 'pending' }).catch(() => null) : Promise.resolve(null),
        ])

        setDashboard(dashRes?.data || null)
        setQuotaRows(
          Array.isArray(quotaRes?.data) ? quotaRes.data : quotaRes?.data?.items || [],
        )
        if (isLead) {
          setLeadInternPendingCount(Number(internRes?.meta?.awaiting_me_count) || 0)
        }
      } catch (err) {
        setError(mapDashboardError(err))
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [role, user, isLead],
  )

  useAutoRefresh(() => loadAll({ silent: true }))

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (cancelled) return
      await loadAll()
    })()
    return () => {
      cancelled = true
    }
  }, [loadAll])

  const overview = dashboard?.overview || null
  const pendingActions = dashboard?.pending_actions || []

  return (
    <div className="dash-page">
      <header className="dash-header">
        <div className="dash-header__actions">
          <Link to="/attendance" className="dash-btn dash-btn--primary">
            {t('home.checkInOut')}
          </Link>
          <Link to="/leave" className="dash-btn dash-btn--secondary">
            {t('home.requestLeave')}
          </Link>
        </div>
      </header>

      {error && <ErrorMessage error={error} onRetry={loadAll} showCode />}

      {loading && !dashboard && <LoadingState />}

      {isLead && leadInternPendingCount > 0 && (
        <section className="dash-action-banner" aria-label={t('home.leadInternPendingTitle')}>
          <div className="dash-action-banner__head">
            <div className="dash-action-banner__head-left">
              <span className="dash-action-banner__icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                  <polyline points="22,6 12,13 2,6" />
                </svg>
              </span>
              <div>
                <h2 className="dash-action-banner__title">{t('home.leadInternPendingTitle')}</h2>
                <p className="dash-muted" style={{ margin: '2px 0 0' }}>
                  {t('home.leadInternPendingDesc', { count: leadInternPendingCount })}
                </p>
              </div>
            </div>
            <Link to="/admin/approvals" className="dash-btn dash-btn--primary dash-btn--sm">
              <span>{t('home.leadInternPendingBtn')}</span>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="5" y1="12" x2="19" y2="12" />
                <polyline points="12 5 19 12 12 19" />
              </svg>
            </Link>
          </div>
        </section>
      )}

      {pendingActions.length > 0 && (
        <section className="dash-action-banner" aria-label={t('home.pendingTitle')}>
          <div className="dash-action-banner__head">
            <div className="dash-action-banner__head-left">
              <span className="dash-action-banner__icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
              </span>
              <h2 className="dash-action-banner__title">{t('home.pendingTitle')}</h2>
            </div>
          </div>
          <div className="dash-action-grid">
            {pendingActions.map((item) => {
              const text = personalActionText(item, t)
              return (
                <Link key={item.id} to={item.to} className="dash-action-item">
                  <div className="dash-action-item__top">
                    <PersonalActionIcon type={item.type} variant={item.badge_variant} />
                    <StatusBadge variant={item.badge_variant} label={text.badge} />
                  </div>
                  <div className="dash-action-item__title">{text.title}</div>
                  {text.subtitle && <div className="dash-action-item__sub">{text.subtitle}</div>}
                </Link>
              )
            })}
          </div>
        </section>
      )}

      {overview && (
        <section className="dash-card" aria-label={overview.scope_label}>
          <div className="dash-card__head">
            <div>
              <h2 className="dash-card__title">
                {overview.scope_type === 'team'
                  ? t('home.teamOverviewTitle')
                  : t('home.companyOverviewTitle')}
              </h2>
              <p className="dash-muted">
                {overview.scope_type === 'team' && overview.lead_name && (
                  <EmployeeAvatar employeeId={overview.lead_employee_id} name={overview.lead_name} size="sm" />
                )}
                {overview.scope_type === 'team'
                  ? t('home.teamSub', { lead: overview.lead_name || '-', total: overview.total })
                  : t('home.companySub', { total: overview.total })}
              </p>
            </div>
            {isLead && (
              <Link to="/admin/dashboard" className="dash-btn dash-btn--secondary dash-btn--sm">
                {t('home.openTeamDashboard')}
              </Link>
            )}
          </div>

          <div className="dash-kpi-grid">
            <div className="dash-kpi-card dash-kpi-card--static">
              <span className="dash-kpi-card__label">{t('home.onTime')}</span>
              <span className="dash-kpi-card__val dash-text--success">
                {overview.on_time} / {overview.total}
              </span>
            </div>
            <div className="dash-kpi-card dash-kpi-card--static">
              <span className="dash-kpi-card__label">{t('home.lateToday')}</span>
              <span className="dash-kpi-card__val dash-text--warning">{overview.late}</span>
            </div>
            <div className="dash-kpi-card dash-kpi-card--static">
              <span className="dash-kpi-card__label">{t('home.halfDayAbsent')}</span>
              <span className="dash-kpi-card__val dash-text--danger">
                {overview.absent_half_morning}
              </span>
            </div>
            <div className="dash-kpi-card dash-kpi-card--static">
              <span className="dash-kpi-card__label">{t('home.onLeaveToday')}</span>
              <span className="dash-kpi-card__val dash-text--info">{overview.on_leave}</span>
            </div>
            <div className="dash-kpi-card dash-kpi-card--static">
              <span className="dash-kpi-card__label">{t('home.notCheckedIn')}</span>
              <span className="dash-kpi-card__val">{overview.not_checked_in}</span>
            </div>
          </div>
        </section>
      )}

      <section className="dash-card" aria-label={t('home.myLeaveQuota')}>
        <div className="dash-card__head">
          <div>
            <h2 className="dash-card__title">{t('home.myLeaveQuota')}</h2>
            <p className="dash-muted">{t('home.myLeaveQuotaSub')}</p>
          </div>
          <Link to="/leave" className="dash-btn dash-btn--secondary dash-btn--sm">
            {t('home.viewRulesAndLeave')}
          </Link>
        </div>
        <LeaveQuotaTable items={quotaRows} quotas={quotaRows} loading={loading} />
      </section>
    </div>
  )
}
