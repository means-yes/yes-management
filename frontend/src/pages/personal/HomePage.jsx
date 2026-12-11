import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getDevNow } from '../../api/attendance.js'
import { getPersonalDashboard, mapDashboardError } from '../../api/dashboard.js'
import { getMyLeaveQuotas } from '../../api/leaveQuota.js'
import { ErrorMessage, StatusBadge } from '../../components/common/index.js'
import LeaveQuotaTable from '../../components/leave/LeaveQuotaTable.jsx'
import { ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useAutoRefresh from '../../hooks/useAutoRefresh.js'
import '../admin/dashboard.css'

export default function HomePage() {
  const { user, role } = useAuth()
  const { t } = useLang()
  const isLead = role === ROLES.LEAD

  const [dashboard, setDashboard] = useState(null)
  const [quotaRows, setQuotaRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const loadAll = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true)
      setError(null)
      try {
        const [dashRes, quotaRes] = await Promise.all([
          getPersonalDashboard({
            actorRole: role,
            actorTeamId: user?.team_id ?? 1,
            actorCompanyId: user?.company_id ?? 1,
          }),
          getMyLeaveQuotas().catch(() => ({ data: [] })),
        ])

        setDashboard(dashRes?.data || null)
        setQuotaRows(
          Array.isArray(quotaRes?.data) ? quotaRes.data : quotaRes?.data?.items || [],
        )
      } catch (err) {
        setError(mapDashboardError(err))
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [role, user],
  )

  useAutoRefresh(() => loadAll({ silent: true }))
  const devNow = import.meta.env.DEV ? getDevNow() : null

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
      {devNow && (
        <p className="dash-muted" role="status">
          {t('home.devModeNotice', { devNow })}
        </p>
      )}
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

      {pendingActions.length > 0 && (
        <section className="dash-action-banner" aria-label={t('home.pendingTitle')}>
          <div className="dash-action-banner__head">
            <div>
              <h2 className="dash-action-banner__title">{t('home.pendingTitle')}</h2>
              <p className="dash-muted">{t('home.pendingSub')}</p>
            </div>
            <Link to="/leave" className="dash-btn dash-btn--primary dash-btn--sm">
              {t('home.manageMyLeave')}
            </Link>
          </div>
          <div className="dash-action-grid">
            {pendingActions.map((item) => (
              <Link key={item.id} to={item.to} className="dash-action-item">
                <div>
                  <div className="dash-action-item__title">{item.title}</div>
                  <div className="dash-action-item__sub">{item.subtitle}</div>
                </div>
                <StatusBadge variant={item.badge_variant} label={item.badge_label} />
              </Link>
            ))}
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
