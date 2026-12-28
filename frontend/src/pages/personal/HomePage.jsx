import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { internLeavesApi } from '../../api/approvals.js'
import { getPersonalDashboard, mapDashboardError } from '../../api/dashboard.js'
import { listCompanyHolidays, listMyLeaves, listTeamLeaves } from '../../api/leaves.js'
import { EmployeeAvatar, ErrorMessage, LoadingState, StatusBadge } from '../../components/common/index.js'
import UpcomingEvents from '../../components/dashboard/UpcomingEvents.jsx'
import TeamLeaveCalendar from '../../components/leave/TeamLeaveCalendar.jsx'
import { ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useAutoRefresh from '../../hooks/useAutoRefresh.js'
import { formatDate } from '../attendanceFormat.js'
import '../admin/dashboard.css'

/**
 * แจ้งเตือน "ได้รับการอนุมัติแล้ว" ที่ผู้ใช้กดดูแล้ว จะไม่แสดงซ้ำในเครื่องนี้
 * เก็บเฉพาะรหัสรายการแยกตามบัญชีใน localStorage ไม่มีข้อมูลพนักงาน
 */
const seenApprovedKey = (userId) => `yes_home_seen_approved_${userId ?? 'me'}`

function readSeenApproved(userId) {
  try {
    const ids = JSON.parse(window.localStorage.getItem(seenApprovedKey(userId)) || '[]')
    return Array.isArray(ids) ? ids : []
  } catch {
    return []
  }
}

function markApprovedSeen(userId, id, activeIds) {
  try {
    // เก็บเฉพาะรายการที่ Backend ยังส่งมา รายการเก่าที่พ้นช่วงแจ้งเตือนจึงไม่สะสม
    const kept = readSeenApproved(userId).filter((seen) => activeIds.includes(seen) && seen !== id)
    window.localStorage.setItem(seenApprovedKey(userId), JSON.stringify([...kept, id]))
  } catch {
    // เบราว์เซอร์ปิด localStorage: รายการแสดงจนพ้นช่วงแจ้งเตือน
  }
}

const isApprovedNotice = (item) => String(item.type).endsWith('_approved')

/** สีตามสถานะให้ตรงกับหน้าใบลาและหน้าลงเวลา: รออนุมัติ เหลือง · ขอเหตุผลเพิ่ม น้ำเงิน (25 ธ.ค. 2569) */
function actionVariant(item) {
  const type = String(item.type)
  if (type.endsWith('_pending')) return 'warning'
  if (type.endsWith('_need_reason')) return 'info'
  return item.badge_variant
}

const dateRange = (p) =>
  p.start_date === p.end_date ? formatDate(p.start_date) : `${formatDate(p.start_date)} – ${formatDate(p.end_date)}`

function leaveTypeLabel(name, t) {
  const key = `leaveTypeNames.${name}`
  return name ? (t(key) !== key ? t(key) : name) : t('home.actions.leaveFallback')
}

const OPEN_LEAVE_STATUSES = ['pending', 'need_reason', 'approved']

/**
 * การ์ดวันลาในแถบเหตุการณ์ใกล้ถึง ตั้งแต่วันนี้ถึงสิ้นเดือน (ช่วงเดียวกับวันเกิดจาก Backend) · 1 ใบลาต่อ 1 การ์ด
 * ใบลาของผู้อื่นแสดงเฉพาะที่ Backend ส่งชื่อมา Employee และ Intern จึงเห็นเฉพาะของตนเอง (28 ธ.ค. 2569)
 */
function upcomingLeaves(myLeaves, teamLeaves, today, t) {
  const monthEnd = `${today.slice(0, 7)}-31`
  const rows = [
    ...myLeaves.map((leave) => ({ leave, title: t('leave.calendar.legendMe') })),
    ...teamLeaves
      .filter((leave) => leave.employee_label)
      .map((leave) => ({ leave, title: leave.employee_label, employee_id: leave.employee_id })),
  ]
  return rows
    .filter(({ leave }) => OPEN_LEAVE_STATUSES.includes(leave.status) && leave.end_date >= today && leave.start_date <= monthEnd)
    .map(({ leave, title, employee_id }) => ({
      type: 'leave',
      title,
      employee_id,
      date: leave.start_date,
      in_days: Math.max(0, Math.round((Date.parse(leave.start_date) - Date.parse(today)) / 86400000)),
      subtitle: [
        leaveTypeLabel(leave.leave_type_name, t),
        dateRange(leave),
        leave.status === 'approved' ? null : t(`leave.status.${leave.status}`),
      ].filter(Boolean).join(' · '),
    }))
}

/**
 * ข้อความรายการที่ต้องดำเนินการตามภาษาที่เลือก · สร้างจาก type + params ของ Backend
 * รายการที่ไม่รู้จัก (หรือข้อมูลจำลอง) ใช้ title / subtitle / badge_label เดิมจาก Backend
 */
function personalActionText(item, t) {
  const p = item.params || {}
  const leaveName = (name) => leaveTypeLabel(name, t)
  switch (item.type) {
    case 'leave_need_reason':
      return {
        title: t('home.actions.leaveNeedReasonTitle'),
        subtitle: t('home.actions.leaveNeedReasonSub', {
          type: leaveName(p.leave_type),
          dates: dateRange(p),
          edits: p.edits_left > 0 ? t('home.actions.editsLeft', { count: p.edits_left }) : t('home.actions.editsNone'),
        }),
        badge: t('home.actions.actionRequired'),
      }
    case 'leave_pending':
      return {
        title: t('home.actions.leavePendingTitle'),
        subtitle: t('home.actions.awaitingApprover'),
        badge: t('home.actions.requestsCount', { count: p.count }),
      }
    case 'time_correction_need_reason':
      return {
        title: t('home.actions.timeCorrectionNeedReasonTitle'),
        subtitle: formatDate(p.work_date),
        badge: t('home.actions.actionRequired'),
      }
    case 'time_correction_pending':
      return {
        title: t('home.actions.timeCorrectionPendingTitle'),
        subtitle: t('home.actions.awaitingApprover'),
        badge: t('home.actions.itemsCount', { count: p.count }),
      }
    case 'early_leave_pending':
      return {
        title: t('home.actions.earlyLeavePendingTitle'),
        subtitle: t('home.actions.awaitingApprover'),
        badge: t('home.actions.itemsCount', { count: p.count }),
      }
    case 'asset_pending':
      return {
        title: t('home.actions.assetPendingTitle'),
        subtitle: t('home.actions.awaitingApprover'),
        badge: t('home.actions.itemsCount', { count: p.count }),
      }
    case 'leave_approved':
      return {
        title: t('home.actions.leaveApprovedTitle'),
        subtitle: `${leaveName(p.leave_type)} ${dateRange(p)}`,
        badge: t('leave.status.approved'),
      }
    case 'time_correction_approved':
      return {
        title: t('home.actions.timeCorrectionApprovedTitle'),
        subtitle: formatDate(p.work_date),
        badge: t('leave.status.approved'),
      }
    case 'early_leave_approved':
      return {
        title: t('home.actions.earlyLeaveApprovedTitle'),
        subtitle: formatDate(p.work_date),
        badge: t('leave.status.approved'),
      }
    case 'asset_approved':
      return {
        title: t('home.actions.assetApprovedTitle'),
        subtitle: [p.asset_code, p.asset_name].filter(Boolean).join(' '),
        badge: t('leave.status.approved'),
      }
    default:
      return { title: item.title, subtitle: item.subtitle, badge: item.badge_label }
  }
}

function PersonalActionIcon({ type, variant }) {
  const tone = ['danger', 'info', 'success'].includes(variant) ? variant : 'warning'

  if (['leave_need_reason', 'leave_pending', 'leave_approved','leave', 'intern_leave'].includes(type)) {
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
  const navigate = useNavigate()
  const isLead = role === ROLES.LEAD

  const [dashboard, setDashboard] = useState(null)
  const [calendar, setCalendar] = useState({ myLeaves: [], teamLeaves: [], holidays: [] })
  const [leadInternPendingCount, setLeadInternPendingCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const loadAll = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true)
      setError(null)
      try {
        const [dashRes, myLeavesRes, teamLeavesRes, holidaysRes, internRes] = await Promise.all([
          getPersonalDashboard({
            actorRole: role,
            actorTeamId: user?.team_id ?? 1,
            actorCompanyId: user?.company_id ?? 1,
          }),
          listMyLeaves({}).catch(() => null),
          listTeamLeaves().catch(() => null),
          listCompanyHolidays().catch(() => null),
          isLead ? internLeavesApi.list({ status: 'pending' }).catch(() => null) : Promise.resolve(null),
        ])

        setDashboard(dashRes?.data || null)
        // ปฏิทินเป็นข้อมูลเสริม ส่วนที่โหลดไม่สำเร็จคงข้อมูลเดิมไว้
        setCalendar((prev) => ({
          myLeaves: Array.isArray(myLeavesRes?.data) ? myLeavesRes.data : prev.myLeaves,
          teamLeaves: Array.isArray(teamLeavesRes?.data) ? teamLeavesRes.data : prev.teamLeaves,
          holidays: Array.isArray(holidaysRes?.data) ? holidaysRes.data : prev.holidays,
        }))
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
  const allActions = dashboard?.pending_actions || []
  const seenApproved = readSeenApproved(user?.id)
  const pendingActions = allActions.filter((item) => !isApprovedNotice(item) || !seenApproved.includes(item.id))
  const awaitingApprovals = dashboard?.awaiting_approvals || []
  const serverDate = dashboard?.server_date || null
  const upcomingItems = serverDate
    ? [...(dashboard.upcoming_items || []), ...upcomingLeaves(calendar.myLeaves, calendar.teamLeaves, serverDate, t)].sort(
        (a, b) => a.in_days - b.in_days,
      )
    : []

  return (
    <div className="dash-page dash-page--home">
      {error && <ErrorMessage error={error} onRetry={loadAll} showCode />}

      {loading && !dashboard && <LoadingState />}

      {isLead && leadInternPendingCount > 0 && (
        <section className="dash-action-banner dash-action-banner--intern" aria-label={t('home.leadInternPendingTitle')}>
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

      {/* HR, Admin, Super admin: คำขอที่ค้างในหน้ารออนุมัติ แยกตามประเภท (ผู้ใช้สั่ง 23 ธ.ค. 2569) */}
      {awaitingApprovals.length > 0 && (
        <section className="dash-action-banner" aria-label={t('home.awaitingApprovalsTitle')}>
          <div className="dash-action-banner__head">
            <div className="dash-action-banner__head-left">
              <span className="dash-action-banner__icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <polyline points="22 4 12 14.01 9 11.01" />
                </svg>
              </span>
              <h2 className="dash-action-banner__title">{t('home.awaitingApprovalsTitle')}</h2>
            </div>
          </div>
          <div className="dash-action-grid">
            {awaitingApprovals.map((item) => (
              <Link key={item.type} to="/admin/approvals" state={{ tab: item.type }} className="dash-action-item">
                <div className="dash-action-item__top">
                  <PersonalActionIcon type={item.type} variant="warning" />
                  <StatusBadge variant="warning" label={t('home.actions.itemsCount', { count: item.count })} />
                </div>
                <div className="dash-action-item__title">
                  {item.type === 'intern_leave' ? t('approvals.intern.title') : t(`approvals.types.${item.type}`)}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {pendingActions.length > 0 && (
        <section className="dash-action-banner dash-action-banner--personal" aria-label={t('home.pendingTitle')}>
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
                <Link
                  key={item.id}
                  to={item.to}
                  className="dash-action-item"
                  onClick={() => {
                    if (isApprovedNotice(item)) markApprovedSeen(user?.id, item.id, allActions.map((a) => a.id))
                  }}
                >
                  <div className="dash-action-item__top">
                    <PersonalActionIcon type={item.type} variant={actionVariant(item)} />
                    <StatusBadge variant={actionVariant(item)} label={text.badge} />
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

      {/* ปฏิทินเดียวกับหน้าใบลา แทนตารางโควตา และเหตุการณ์ใกล้ถึงด้านล่าง (ผู้ใช้สั่ง 28 ธ.ค. 2569) */}
      {serverDate && (
        <TeamLeaveCalendar
          key={serverDate}
          serverDate={serverDate}
          myLeaves={calendar.myLeaves}
          teamLeaves={calendar.teamLeaves}
          holidays={calendar.holidays}
          onSelectDate={(isoDate) => navigate('/leave#leave-request', { state: { leaveDate: isoDate } })}
          showUpcomingHolidays={false}
        />
      )}
      <UpcomingEvents items={upcomingItems} />
    </div>
  )
}
