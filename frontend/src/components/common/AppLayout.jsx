import { useCallback, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  getFooterNavItems,
  getGroupedNavItems,
  getPageMetaByPath,
  ROLES,
} from '../../config/navigation.js'
import { approvalsApi, getMyApprovalFlows, sumAwaiting } from '../../api/approvals.js'
import { listAllAssetRequests } from '../../api/assets.js'
import { listUsers } from '../../api/auth.js'
import { getAdminDashboard } from '../../api/dashboard.js'
import { listMyTimeCorrections } from '../../api/attendance.js'
import { listMyEarlyLeaveRequests } from '../../api/earlyLeave.js'
import { listResignationApprovals } from '../../api/resignations.js'
import { listFeedback } from '../../api/feedback.js'
import { listMyLeaves } from '../../api/leaves.js'
import { getPatchNoteUnreadCount } from '../../api/patchNotes.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import usePwaInstall from '../../hooks/usePwaInstall.js'
import ConfirmDialog from './ConfirmDialog.jsx'
import EmployeeAvatar from './EmployeeAvatar.jsx'
import LanguageSwitcher from './LanguageSwitcher.jsx'
import ThemeToggle from './ThemeToggle.jsx'
import { formatEmployeeDisplayName } from '../../utils/employeeName.js'
import './common.css'

function NavIcon({ name }) {
  const props = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: '2',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
  }

  switch (name) {
    case 'dashboard':
      return (
        <svg {...props}>
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
        </svg>
      )
    case 'clock':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <polyline points="12 7 12 12 15 15" />
        </svg>
      )
    case 'file':
      return (
        <svg {...props}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="8" y1="13" x2="16" y2="13" />
          <line x1="8" y1="17" x2="13" y2="17" />
        </svg>
      )
    case 'book':
      return (
        <svg {...props}>
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
        </svg>
      )
    case 'monitor':
      return (
        <svg {...props}>
          <rect x="2" y="4" width="20" height="14" rx="2" />
          <line x1="8" y1="21" x2="16" y2="21" />
          <line x1="12" y1="18" x2="12" y2="21" />
        </svg>
      )
    case 'user':
      return (
        <svg {...props}>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
        </svg>
      )
    case 'check':
      return (
        <svg {...props}>
          <polyline points="20 6 9 17 4 12" />
        </svg>
      )
    case 'users':
      return (
        <svg {...props}>
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      )
    case 'userCheck':
      return (
        <svg {...props}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="8.5" cy="7" r="4" />
          <polyline points="17 11 19 13 23 9" />
        </svg>
      )
    case 'briefcase':
      return (
        <svg {...props}>
          <rect x="2" y="7" width="20" height="14" rx="2" />
          <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
        </svg>
      )
    case 'calendar':
      return (
        <svg {...props}>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      )
    case 'chart':
      return (
        <svg {...props}>
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </svg>
      )
    case 'shield':
      return (
        <svg {...props}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      )
    case 'org':
      return (
        <svg {...props}>
          <rect x="9" y="3" width="6" height="5" rx="1" />
          <rect x="3" y="16" width="6" height="5" rx="1" />
          <rect x="15" y="16" width="6" height="5" rx="1" />
          <path d="M12 8v4M6 16v-4h12v4" />
        </svg>
      )
    case 'bell':
      return (
        <svg {...props}>
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
      )
    case 'settings':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      )
    case 'menu':
      return (
        <svg {...props}>
          <line x1="3" y1="6" x2="21" y2="6" />
          <line x1="3" y1="12" x2="21" y2="12" />
          <line x1="3" y1="18" x2="21" y2="18" />
        </svg>
      )
    case 'messageSquare':
      return (
        <svg {...props}>
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      )
    case 'sparkle':
      return (
        <svg {...props}>
          <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
          <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
        </svg>
      )
    default:
      return null
  }
}

export default function AppLayout({ title, subtitle, children }) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [iosGuideOpen, setIosGuideOpen] = useState(false)
  const [headerActions, setHeaderActions] = useState(null)
  const [navBadges, setNavBadges] = useState({})
  const [expandedMenus, setExpandedMenus] = useState({})
  const { canInstall, isIosGuide, promptInstall } = usePwaInstall()
  useBodyScrollLock(drawerOpen)

  const updateNavBadge = useCallback((path, count) => {
    const nextCount = Number(count) || 0
    setNavBadges((prev) => {
      if ((prev[path] || 0) === nextCount) return prev
      return { ...prev, [path]: nextCount }
    })
  }, [])
  const location = useLocation()
  const navigate = useNavigate()
  const { user, role, viewMode, canSwitchView, setViewMode, logout } = useAuth()
  const { t, lang } = useLang()

  const navGroups = getGroupedNavItems(role, viewMode)
  const footerNavItems = getFooterNavItems(role, viewMode)
  const meta = getPageMetaByPath(location.pathname, t)
  const pageTitle = title || meta.title
  const pageSubtitle = subtitle || meta.subtitle
  const displayUserName = user ? formatEmployeeDisplayName(user, lang) : ''
  const isMgmtRole = [ROLES.SA, ROLES.ADMIN, ROLES.HR].includes(role)

  useEffect(() => {
    if (!role) return undefined
    let active = true

    // โหลดจำนวนใบลาของตนเองที่รอดำเนินการ (ไม่ติด Filter ปี/สถานะ)
    listMyLeaves({})
      .then((res) => {
        if (!active) return
        const rows = Array.isArray(res?.data) ? res.data : []
        const count = rows.filter(
          (r) => r.status === 'pending' || r.status === 'need_reason',
        ).length
        updateNavBadge('/leave', count)
      })
      .catch(() => {})

    // คำขอแก้เวลาและออกก่อนเวลาของตนเองที่รอดำเนินการ (ผู้ใช้สั่ง 25 ธ.ค. 2569) · โหลดไม่ครบไม่แสดงยอดที่ขาด
    Promise.all([listMyTimeCorrections({ page: 1, per_page: 1 }), listMyEarlyLeaveRequests()])
      .then(([correctionRes, earlyRes]) => {
        if (!active) return
        updateNavBadge('/attendance', (correctionRes?.meta?.pending_count ?? 0) + (earlyRes?.meta?.pending_count ?? 0))
      })
      .catch(() => {})

    if (isMgmtRole) {
      // 1. ทดลองงานใกล้ครบกำหนด + คำขอทรัพย์สิน จาก Dashboard (ขอบเขตเต็ม ไม่ติด Filter)
      getAdminDashboard({
        actorRole: role,
        actorTeamId: user?.team_id ?? 1,
        actorCompanyId: user?.company_id ?? 1,
      })
        .then((res) => {
          if (!active) return
          const items = res?.data?.action_center || []
          const byId = Object.fromEntries(items.map((it) => [it.id, Number(it.count) || 0]))
          updateNavBadge('/admin/probation', (byId['probation-due'] || 0) + (byId['internship-due'] || 0))
          updateNavBadge('/admin/assets', byId['pending-asset-requests'] || 0)
        })
        .catch(() => {})

      // 2. บัญชีรอยืนยันอีเมล (unverified) จาก /v1/accounts summary ตรงกับหน้า Users
      listUsers({ page: 1, per_page: 5 })
        .then((res) => {
          if (!active) return
          const unverified = res?.meta?.summary?.unverified
          if (unverified !== undefined) {
            updateNavBadge('/admin/users', unverified)
          }
        })
        .catch(() => {})

      // 3. รออนุมัติ: SA นับ gate.total (ใบลา pending+need_reason + แก้เวลา + ออกก่อนเวลา) + คำขอทรัพย์สิน
      //    SA นับคำขอลาออกที่รออนุมัติรวมด้วย (18 ธ.ค. 2569) แสดงจนกว่าจะตัดสิน
      if (role === ROLES.SA) {
        Promise.all([
          approvalsApi.list({ status: 'pending' }).catch(() => null),
          listAllAssetRequests({ status: 'pending' }).catch(() => null),
          listResignationApprovals({ status: 'pending' }).catch(() => null),
        ]).then(([aprRes, assetRes, resignRes]) => {
          if (!active) return
          const gate = aprRes?.meta?.gate
          const gateTotal = gate
            ? (gate.total ?? ((gate.leave ?? 0) + (gate.time_correction ?? 0) + (gate.early_leave ?? 0)))
            : 0
          const assetItems = assetRes?.data ?? []
          const assetPending = Array.isArray(assetItems) ? assetItems.length : 0
          const resignPending = resignRes?.meta?.pending_count ?? 0
          if (aprRes || assetRes || resignRes) {
            updateNavBadge('/admin/approvals', gateTotal + assetPending + resignPending)
            updateNavBadge('/admin/assets', assetPending)
          }
        })
      }
    }

    // HR, Admin และ Lead: รออนุมัติ = คำขอทุกประเภทที่ถึงขั้นของตนตามหน้าตั้งค่าระบบ (25 ธ.ค. 2569) ตรงกับหน้ารออนุมัติ
    if ([ROLES.HR, ROLES.ADMIN, ROLES.LEAD].includes(role)) {
      getMyApprovalFlows()
        .then((res) => {
          if (active) updateNavBadge('/admin/approvals', sumAwaiting(res.data))
        })
        .catch(() => {})
    }

    return () => {
      active = false
    }
  }, [role, user?.team_id, user?.company_id, isMgmtRole, updateNavBadge])

  // ข่าวสารใหม่ที่ยังไม่ได้เปิดดู: อัปเดตระบบ (ทุก role) และกระทู้ข้อเสนอแนะ (ผู้ดูแล)
  // โหลดตอนเข้าระบบ และโหลดใหม่เมื่อผู้ใช้กลับมาที่แท็บนี้ รายการที่เพิ่งเข้ามาจึงขึ้นตัวเลขโดยไม่ต้องรีเฟรชหน้า
  useEffect(() => {
    if (!role) return undefined
    let active = true
    function loadNewsBadges() {
      if (isMgmtRole) {
        listFeedback({ page: 1, per_page: 1 })
          .then((res) => {
            // กระทู้ open ที่ผู้ใช้ยังไม่เคยเปิดอ่าน (21 ธ.ค. 2569) · เปิดอ่านแล้วไม่นับอีกแม้มีคำตอบใหม่
            if (active && res?.meta?.counts?.unread !== undefined) {
              updateNavBadge('/admin/feedback', res.meta.counts.unread)
            }
          })
          .catch(() => {})
      }
      getPatchNoteUnreadCount(role)
        .then((res) => {
          if (!active || !res?.data) return
          // แยกตัวเลขแจ้งเตือนอัปเดตระบบระหว่างมุมมองส่วนตัว (personal) และผู้ดูแล (ส่วนต่าง all - personal)
          const personalUnread = Number(res.data.personal) || 0
          const adminUnread =
            res.data.all !== null && res.data.all !== undefined
              ? Math.max(0, (Number(res.data.all) || 0) - personalUnread)
              : 0
          updateNavBadge('/patch-notes', personalUnread)
          updateNavBadge('/admin/patch-notes', adminUnread)
        })
        .catch(() => {})
    }
    function handleVisibility() {
      if (document.visibilityState === 'visible') loadNewsBadges()
    }
    loadNewsBadges()
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [role, isMgmtRole, updateNavBadge])

  // ตัวเลขบนแท็บ "เมนู" ของมือถือ = อัปเดตระบบ + ข้อเสนอแนะที่ยังไม่ได้อ่าน (ผู้ใช้เลือก 24 ธ.ค. 2569)
  // เมนูอัปเดตระบบ 2 มุมมองเป็นรายการเดียวกัน จึงนับครั้งเดียว (ย้ายไปรวมใน menuBadgeCount ของปุ่มเมนูแล้ว)

  const logoTarget =
    viewMode === 'admin' && canSwitchView
      ? '/admin/dashboard'
      : !canSwitchView
        ? '/attendance'
        : '/'

  useEffect(() => {
    if (!drawerOpen) return undefined
    function handleKeyDown(event) {
      if (event.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [drawerOpen])

  function handleSwitchView(nextMode) {
    setDrawerOpen(false)
    setViewMode(nextMode)
    if (nextMode === 'admin') {
      navigate('/admin/dashboard')
    } else {
      navigate(!canSwitchView ? '/attendance' : '/')
    }
  }

  function handleBottomNavClick(path, targetMode) {
    setDrawerOpen(false)
    if (targetMode && canSwitchView && viewMode !== targetMode) {
      setViewMode(targetMode)
    }
    navigate(path)
  }

  async function handleLogout() {
    await logout()
    navigate('/login')
  }

  async function handleInstallApp() {
    setDrawerOpen(false)
    if (isIosGuide) {
      setIosGuideOpen(true)
      return
    }
    await promptInstall()
  }

  // ลิงก์เมนูใน sidebar ใช้ร่วมกันระหว่างกลุ่มเมนูและเมนูท้าย sidebar (เช่น อัปเดตระบบ) ให้หน้าตาและป้ายตัวเลขเหมือนกัน
  // รองรับเมนูที่มี children เป็น dropdown กาง/พับได้ (เช่น ติดตามช่วงเวลางาน → พนักงานทดลองงาน / นักศึกษาฝึกงาน)
  function renderNavLink(item) {
    const count = navBadges[item.path]
    const badgeLabel = item.badgeLabelKey ? t(item.badgeLabelKey, { count }) : String(count)

    if (Array.isArray(item.children) && item.children.length > 0) {
      const visibleChildren = item.children.filter((child) => !child.roles || child.roles.includes(role))
      const isParentActive = location.pathname === item.path
      const isExpanded = expandedMenus[item.path] ?? isParentActive
      const currentFull = `${location.pathname}${location.search}`

      return (
        <div className="app-sidebar__group-item">
          <button
            type="button"
            className={`app-sidebar__link app-sidebar__link--toggle ${isParentActive ? 'app-sidebar__link--parent-active' : ''}`}
            aria-expanded={isExpanded}
            onClick={() =>
              setExpandedMenus((prev) => ({
                ...prev,
                [item.path]: !(prev[item.path] ?? isParentActive),
              }))
            }
          >
            <NavIcon name={item.icon} />
            <span className="app-sidebar__toggle-label">{item.labelKey ? t(item.labelKey) : item.label}</span>
            <svg
              className={`app-sidebar__chevron ${isExpanded ? 'app-sidebar__chevron--open' : ''}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
            {count > 0 && (
              <span
                className="nav-item__badge"
                title={item.badgeLabelKey ? badgeLabel : undefined}
                aria-label={badgeLabel}
              >
                {count > 99 ? '99+' : count}
              </span>
            )}
          </button>

          {isExpanded && visibleChildren.length > 0 && (
            <ul className="app-sidebar__submenu">
              {visibleChildren.map((child, idx) => {
                const isChildActive =
                  currentFull === child.path ||
                  (idx === 0 && isParentActive && !location.search)
                return (
                  <li key={child.path}>
                    <Link
                      to={child.path}
                      onClick={() => setDrawerOpen(false)}
                      className={`app-sidebar__sublink ${isChildActive ? 'app-sidebar__sublink--active' : ''}`}
                    >
                      <span>{child.labelKey ? t(child.labelKey) : child.label}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )
    }

    return (
      <NavLink
        to={item.path}
        end={item.path === '/'}
        onClick={() => setDrawerOpen(false)}
        className={({ isActive }) =>
          `app-sidebar__link ${isActive ? 'app-sidebar__link--active' : ''}`
        }
      >
        <NavIcon name={item.icon} />
        <span>{item.labelKey ? t(item.labelKey) : item.label}</span>
        {count > 0 && (
          <span
            className="nav-item__badge"
            title={item.badgeLabelKey ? badgeLabel : undefined}
            aria-label={badgeLabel}
          >
            {count > 99 ? '99+' : count}
          </span>
        )}
        {item.tag && <span className="nav-tag">{item.tag}</span>}
      </NavLink>
    )
  }

  const showApprovalsInBottomNav = isMgmtRole || role === ROLES.LEAD
  const bottomNavItems = showApprovalsInBottomNav
    ? [
        { path: '/leave', label: t('nav.bottom.leave'), icon: 'file', mode: 'personal' },
        { path: '/my-assets', label: t('nav.bottom.assets'), icon: 'monitor', mode: 'personal' },
        {
          path: '/attendance',
          label: t('nav.bottom.checkin'),
          icon: 'clock',
          mode: 'personal',
          center: true,
        },
        { path: '/admin/approvals', label: t('nav.bottom.approvals'), icon: 'check', mode: 'admin' },
      ]
    : [
        { path: '/leave', label: t('nav.bottom.leave'), icon: 'file', mode: 'personal' },
        { path: '/my-assets', label: t('nav.bottom.assets'), icon: 'monitor', mode: 'personal' },
        {
          path: '/attendance',
          label: t('nav.bottom.checkin'),
          icon: 'clock',
          mode: 'personal',
          center: true,
        },
        { path: '/profile', label: t('nav.bottom.profile'), icon: 'user', mode: 'personal' },
      ]

  const bottomPaths = bottomNavItems.map((it) => it.path)
  const isMenuTabActive = !bottomPaths.includes(location.pathname)
  // ยอดรวมแจ้งเตือนทั้งหมดของเมนูที่อยู่ภายใน Drawer (ไม่นับซ้ำกับปุ่มบน Bottom Nav)
  const menuBadgeCount = Object.entries(navBadges).reduce((sum, [path, cnt]) => {
    if (bottomPaths.includes(path)) return sum
    return sum + (Number(cnt) || 0)
  }, 0)

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        {t('common.skipToContent')}
      </a>

      {drawerOpen && (
        <div
          className="app-drawer-overlay"
          aria-hidden="true"
          onClick={() => setDrawerOpen(false)}
        />
      )}

      <aside
        className={`app-sidebar ${drawerOpen ? 'app-sidebar--open' : ''}`}
        aria-label={t('nav.mainNav')}
      >
        <div className="app-sidebar__brand">
          <Link
            to={logoTarget}
            className="app-sidebar__logo"
            onClick={() => setDrawerOpen(false)}
          >
            <div className="brand-mark">
              <img src="/Yes-Attendance_logo.svg" alt="Yes Attendance" />
            </div>
            <div>
              <div className="brand-title">Yes Attendance</div>
            </div>
          </Link>
          {user && (
            <Link
              to="/profile"
              className="user-chip user-chip--link app-sidebar__user"
              onClick={() => {
                setViewMode('personal')
                setDrawerOpen(false)
              }}
              aria-label={t('nav.items.profile')}
            >
              <EmployeeAvatar employeeId={user.employee_id} src={user.avatar_url} name={displayUserName} />
              <span className="user-chip__text">
                <span className="user-chip__name">{displayUserName}</span>
                {user.email && user.email !== displayUserName && (
                  <span className="user-chip__email">{user.email}</span>
                )}
              </span>
            </Link>
          )}
          <button
            type="button"
            className="app-sidebar__close"
            onClick={() => setDrawerOpen(false)}
            aria-label={t('nav.closeNav')}
          >
            ✕
          </button>
        </div>

        {canSwitchView && (
          <div className="app-sidebar__switcher">
            <div className="view-switcher" role="group" aria-label={t('nav.switchView')}>
              <button
                type="button"
                className={`view-switcher__btn ${viewMode === 'personal' ? 'view-switcher__btn--active' : ''}`}
                aria-pressed={viewMode === 'personal'}
                onClick={() => handleSwitchView('personal')}
              >
                {t('nav.personal')}
              </button>
              <button
                type="button"
                className={`view-switcher__btn ${viewMode === 'admin' ? 'view-switcher__btn--active' : ''}`}
                aria-pressed={viewMode === 'admin'}
                onClick={() => handleSwitchView('admin')}
              >
                {t('nav.admin')}
              </button>
            </div>
          </div>
        )}

        <nav className="app-sidebar__nav">
          {navGroups.map((group) => (
            <div key={group.id} className="app-sidebar__group">
              <div className="nav-group">
                {group.labelKey ? t(group.labelKey) : group.label}
              </div>
              <ul className="app-sidebar__list">
                {group.items.map((item) => (
                  <li key={item.path}>{renderNavLink(item)}</li>
                ))}
              </ul>
            </div>
          ))}
          {footerNavItems.length > 0 && (
            <ul className="app-sidebar__list">
              {footerNavItems.map((item) => (
                <li key={item.path}>{renderNavLink(item)}</li>
              ))}
            </ul>
          )}
        </nav>
        <div className="app-sidebar__footer">
          {canInstall && (
            <button type="button" className="app-sidebar__link" onClick={handleInstallApp}>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span>{t('nav.installApp')}</span>
            </button>
          )}
          <div className="app-sidebar__prefs">
            <ThemeToggle />
            <LanguageSwitcher />
          </div>
          <button type="button" className="app-sidebar__link app-sidebar__logout" onClick={handleLogout}>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span>{t('nav.logout')}</span>
          </button>
        </div>
      </aside>

      <main id="main-content" className="app-main">
        <div className="app-mobile-brandbar">
          <Link
            to={logoTarget}
            className="app-mobile-brandbar__link"
            onClick={() => setDrawerOpen(false)}
          >
            <div className="brand-mark">
              <img src="/Yes-Attendance_logo.svg" alt="Yes Attendance" />
            </div>
            <span className="app-mobile-brandbar__title">Yes Attendance</span>
          </Link>
        </div>

        <header
          className={`app-topbar ${headerActions ? 'app-topbar--has-actions' : ''} ${location.pathname === '/leave' ? 'app-topbar--mobile-sub' : ''}`}
        >
          <div className="app-topbar__left">
            <div className="app-topbar__title-row">
              <h1 className="app-topbar__title">{pageTitle}</h1>
            </div>
            <div className="app-topbar__sub">
              <span>{pageSubtitle}</span>
            </div>
          </div>

          <div className="app-topbar__right">
            {headerActions}
            {user && (
              <Link
                to="/profile"
                className="user-chip user-chip--link"
                onClick={() => setViewMode('personal')}
                aria-label={t('nav.items.profile')}
              >
                <EmployeeAvatar employeeId={user.employee_id} src={user.avatar_url} name={displayUserName} />
                <span>{displayUserName}</span>
              </Link>
            )}
          </div>
        </header>

        <div className="app-content">
          {children ?? <Outlet context={{ setHeaderActions, updateNavBadge }} />}
        </div>
      </main>

      <nav className="mobile-bottom-nav" aria-label={t('nav.mobileNav')}>
        {bottomNavItems.map((item) => {
          const isActive = location.pathname === item.path
          const badgeCount = ['/admin/approvals', '/leave', '/attendance'].includes(item.path)
            ? Number(navBadges[item.path] || 0)
            : 0
          if (item.center) {
            return (
              <button
                key={item.path}
                type="button"
                className={`mbn-item mbn-center ${isActive ? 'mbn-item--active' : ''}`}
                onClick={() => handleBottomNavClick(item.path, item.mode)}
              >
                <span className="mbn-fab">
                  <NavIcon name={item.icon} />
                  {badgeCount > 0 && (
                    <span className="mbn-badge" aria-hidden="true">
                      {badgeCount > 99 ? '99+' : badgeCount}
                    </span>
                  )}
                </span>
                <span>{item.label}</span>
                {badgeCount > 0 && <span className="sr-only">{String(badgeCount)}</span>}
              </button>
            )
          }
          return (
            <button
              key={item.path}
              type="button"
              className={`mbn-item ${isActive ? 'mbn-item--active' : ''}`}
              onClick={() => handleBottomNavClick(item.path, item.mode)}
            >
              <span className="mbn-icon">
                <NavIcon name={item.icon} />
                {badgeCount > 0 && (
                  <span className="mbn-badge" aria-hidden="true">
                    {badgeCount > 99 ? '99+' : badgeCount}
                  </span>
                )}
              </span>
              <span>{item.label}</span>
              {badgeCount > 0 && <span className="sr-only">{String(badgeCount)}</span>}
            </button>
          )
        })}

        <button
          type="button"
          className={`mbn-item ${isMenuTabActive || drawerOpen ? 'mbn-item--active' : ''}`}
          onClick={() => setDrawerOpen((open) => !open)}
          aria-expanded={drawerOpen}
        >
          <span className="mbn-icon">
            <NavIcon name="menu" />
            {menuBadgeCount > 0 && (
              <span className="mbn-badge" aria-hidden="true">
                {menuBadgeCount > 99 ? '99+' : menuBadgeCount}
              </span>
            )}
          </span>
          <span>{t('nav.menu')}</span>
          {menuBadgeCount > 0 && <span className="sr-only">{t('nav.badges.news', { count: menuBadgeCount })}</span>}
        </button>
      </nav>
      <ConfirmDialog
        open={iosGuideOpen}
        title={t('nav.installIosTitle')}
        description={t('nav.installIosDesc')}
        confirmLabel={t('nav.installIosOk')}
        cancelLabel={t('common.close')}
        onConfirm={() => setIosGuideOpen(false)}
        onCancel={() => setIosGuideOpen(false)}
      />
    </div>
  )
}
