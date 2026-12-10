import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getPersonalDashboard, mapDashboardError } from '../../api/dashboard.js'
import { getMyLeaveQuotas } from '../../api/leaveQuota.js'
import { ErrorMessage, StatusBadge } from '../../components/common/index.js'
import LeaveQuotaTable from '../../components/leave/LeaveQuotaTable.jsx'
import { ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import '../admin/dashboard.css'

export default function HomePage() {
  const { user, role } = useAuth()
  const isLead = role === ROLES.LEAD

  const [dashboard, setDashboard] = useState(null)
  const [quotaRows, setQuotaRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const loadAll = useCallback(async () => {
    setLoading(true)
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
      setQuotaRows(Array.isArray(quotaRes?.data) ? quotaRes.data : quotaRes?.data?.items || [])
    } catch (err) {
      setError(mapDashboardError(err))
    } finally {
      setLoading(false)
    }
  }, [role, user])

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
        <div>
          <h1 className="dash-header__title">หน้าแรก</h1>
          <p className="dash-header__subtitle">
            <span>
              {dashboard?.server_date_label
                ? `ภาพรวมการทำงานประจำวัน · ${dashboard.server_date_label}`
                : 'ภาพรวมสถานะการทำงานและโควตาวันลาของฉัน'}
            </span>
            {dashboard?.company_name && (
              <span className="dash-scope-pill">
                {isLead && dashboard?.team_name
                  ? `${dashboard.company_name} · ${dashboard.team_name}`
                  : dashboard.company_name}
              </span>
            )}
          </p>
        </div>
        <div className="dash-header__actions">
          <Link to="/attendance" className="dash-btn dash-btn--primary">
            ลงเวลาเข้า–ออก
          </Link>
          <Link to="/leave" className="dash-btn dash-btn--secondary">
            ยื่นใบลา
          </Link>
        </div>
      </header>

      {error && <ErrorMessage error={error} onRetry={loadAll} showCode />}

      {/* 1. แจ้งเตือนส่วนตัวที่ต้องดำเนินการ */}
      {pendingActions.length > 0 && (
        <section className="dash-action-banner" aria-label="แจ้งเตือนส่วนตัวที่ต้องดำเนินการ">
          <div className="dash-action-banner__head">
            <div>
              <h2 className="dash-action-banner__title">แจ้งเตือนส่วนตัวที่ต้องดำเนินการ</h2>
              <p className="dash-muted">อัปเดตสถานะคำขอและการลงเวลาล่าสุดของท่าน</p>
            </div>
            <Link to="/leave" className="dash-btn dash-btn--primary dash-btn--sm">
              จัดการใบลาของฉัน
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

      {/* 2. ภาพรวมบริษัท (EMP) หรือ ทีม (LEAD) */}
      {overview && (
        <section className="dash-card" aria-label={overview.scope_label}>
          <div className="dash-card__head">
            <div>
              <h2 className="dash-card__title">{overview.scope_label}</h2>
              <p className="dash-muted">
                {overview.scope_type === 'team'
                  ? `หัวหน้าทีม: ${overview.lead_name || '-'} · สมาชิกทั้งหมด ${overview.total} คน`
                  : `บุคลากรที่ปฏิบัติงานในบริษัททั้งหมด ${overview.total} คน`}
              </p>
            </div>
            {isLead && (
              <Link to="/admin/dashboard" className="dash-btn dash-btn--secondary dash-btn--sm">
                เปิด Dashboard ทีม
              </Link>
            )}
          </div>

          <div className="dash-kpi-grid">
            <div className="dash-kpi-card dash-kpi-card--static">
              <span className="dash-kpi-card__label">มาทำงานตรงเวลา</span>
              <span className="dash-kpi-card__val dash-text--success">
                {overview.on_time} / {overview.total}
              </span>
            </div>
            <div className="dash-kpi-card dash-kpi-card--static">
              <span className="dash-kpi-card__label">มาสายวันนี้</span>
              <span className="dash-kpi-card__val dash-text--warning">{overview.late}</span>
            </div>
            <div className="dash-kpi-card dash-kpi-card--static">
              <span className="dash-kpi-card__label">ขาดครึ่งเช้า</span>
              <span className="dash-kpi-card__val dash-text--danger">
                {overview.absent_half_morning}
              </span>
            </div>
            <div className="dash-kpi-card dash-kpi-card--static">
              <span className="dash-kpi-card__label">ลาวันนี้</span>
              <span className="dash-kpi-card__val dash-text--info">{overview.on_leave}</span>
            </div>
            <div className="dash-kpi-card dash-kpi-card--static">
              <span className="dash-kpi-card__label">ยังไม่ลงเวลา</span>
              <span className="dash-kpi-card__val">{overview.not_checked_in}</span>
            </div>
          </div>
        </section>
      )}

      {/* 3. ตารางโควตาวันลาของตนเอง (F6) */}
      <section className="dash-card" aria-label="โควตาวันลาของฉัน">
        <div className="dash-card__head">
          <div>
            <h2 className="dash-card__title">โควตาวันลาของฉัน</h2>
            <p className="dash-muted">สรุปสิทธิ์วันลาคงเหลือประจำปีปฏิทินปัจจุบัน</p>
          </div>
          <Link to="/leave" className="dash-btn dash-btn--secondary dash-btn--sm">
            ดูกติกาและยื่นใบลา
          </Link>
        </div>
        <LeaveQuotaTable items={quotaRows} quotas={quotaRows} loading={loading} />
      </section>
    </div>
  )
}
