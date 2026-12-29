// โครงสร้าง Role และเมนูนำทางกลางของระบบ (รองรับ i18n EN/TH + Phase 1 Employee starts at /attendance)
// หมายเหตุ: การซ่อนเมนูฝั่ง Frontend เป็นเพียงการแสดงผล Backend ตรวจสิทธิ์จริง 3 ชั้นเสมอ

export const ROLES = {
  SA: 'SA',
  ADMIN: 'ADMIN',
  HR: 'HR',
  LEAD: 'LEAD',
  EMP: 'EMP',
  INTERN: 'INTERN',
}

export const ROLE_LABELS = {
  SA: 'Super Admin · CEO',
  ADMIN: 'Admin · Director',
  HR: 'HR · Manager',
  LEAD: 'Lead · Team Lead',
  EMP: 'Employee',
  INTERN: 'Intern',
}

export const ADMIN_VIEW_ROLES = [ROLES.LEAD, ROLES.HR, ROLES.ADMIN, ROLES.SA]

const ALL_ROLES = [ROLES.INTERN, ROLES.EMP, ROLES.LEAD, ROLES.HR, ROLES.ADMIN, ROLES.SA]
const LEAD_UP = [ROLES.LEAD, ROLES.HR, ROLES.ADMIN, ROLES.SA]
const HR_UP = [ROLES.HR, ROLES.ADMIN, ROLES.SA]
const ADMIN_UP = [ROLES.ADMIN, ROLES.SA]
const SA_ONLY = [ROLES.SA]

export const PERSONAL_NAV_GROUPS = [
  {
    id: 'overview',
    label: 'Overview',
    labelKey: 'nav.groups.overview',
    items: [
      { path: '/', label: 'Home', labelKey: 'nav.items.home', icon: 'dashboard', roles: ADMIN_UP },
    ],
  },
  {
    id: 'personal',
    label: 'My Workspace',
    labelKey: 'nav.groups.personal',
    items: [
      {
        path: '/attendance',
        label: 'Attendance',
        labelKey: 'nav.items.attendance',
        badgeLabelKey: 'nav.badges.attendance',
        icon: 'clock',
        roles: ALL_ROLES,
      },
      {
        path: '/leave',
        label: 'Leave',
        labelKey: 'nav.items.leave',
        badgeLabelKey: 'nav.badges.leave',
        icon: 'file',
        roles: ALL_ROLES,
      },
      {
        path: '/my-assets',
        label: 'My Assets',
        labelKey: 'nav.items.myAssets',
        icon: 'monitor',
        roles: ALL_ROLES,
      },
      {
        path: '/feedback',
        label: 'Feedback',
        labelKey: 'nav.items.feedback',
        icon: 'messageSquare',
        roles: ALL_ROLES,
      },
      {
        path: '/profile',
        label: 'Profile',
        labelKey: 'nav.items.profile',
        icon: 'user',
        roles: ALL_ROLES,
      },
    ],
  },
]

export const ADMIN_NAV_GROUPS = [
  {
    id: 'overview',
    label: 'Overview',
    labelKey: 'nav.groups.overview',
    items: [
      {
        path: '/admin/dashboard',
        label: 'Dashboard',
        labelKey: 'nav.items.dashboard',
        icon: 'dashboard',
        roles: LEAD_UP,
      },
    ],
  },
  {
    id: 'manage',
    label: 'Management',
    labelKey: 'nav.groups.manage',
    items: [
      {
        path: '/admin/approvals',
        label: 'Approvals',
        labelKey: 'nav.items.approvals',
        badgeLabelKey: 'nav.badges.approvals',
        icon: 'check',
        // Lead เห็นเมนูนี้เพื่ออนุมัติใบลานักศึกษาฝึกงานขั้นที่ 1 ของทีมที่ตนเป็นหัวหน้า (21 ธ.ค. 2569)
        roles: LEAD_UP,
      },
      {
        path: '/admin/employees',
        label: 'Employees',
        labelKey: 'nav.items.employees',
        icon: 'users',
        roles: LEAD_UP,
      },
      {
        path: '/admin/attendance',
        label: 'Employee Attendance',
        labelKey: 'nav.items.adminAttendance',
        icon: 'clock',
        roles: HR_UP,
      },
      {
        path: '/admin/probation',
        label: 'Work Period Tracking',
        labelKey: 'nav.items.probation',
        badgeLabelKey: 'nav.badges.probation',
        icon: 'userCheck',
        roles: HR_UP,
        children: [
          {
            path: '/admin/probation?view=probation',
            label: 'Probationary Employees',
            labelKey: 'probation.viewProbation',
            roles: HR_UP,
          },
          {
            path: '/admin/probation?view=internship',
            label: 'Interns',
            labelKey: 'probation.viewInternship',
            roles: HR_UP,
          },
        ],
      },
      {
        path: '/admin/assets',
        label: 'Assets',
        labelKey: 'nav.items.assets',
        // คำอธิบายตัวเลขบนป้าย (title / aria-label) · ป้ายนับเฉพาะคำขอทรัพย์สินรออนุมัติ
        badgeLabelKey: 'nav.badges.assets',
        icon: 'briefcase',
        roles: HR_UP,
      },
      {
        path: '/admin/holidays',
        label: 'Holidays',
        labelKey: 'nav.items.holidays',
        icon: 'calendar',
        roles: HR_UP,
      },
      {
        path: '/admin/reports',
        label: 'Monthly Reports',
        labelKey: 'nav.items.reports',
        icon: 'chart',
        roles: HR_UP,
      },
      {
        path: '/admin/users',
        label: 'User Accounts & Roles',
        labelKey: 'nav.items.users',
        badgeLabelKey: 'nav.badges.users',
        icon: 'shield',
        roles: HR_UP,
      },
      {
        path: '/admin/organization',
        label: 'Organization',
        labelKey: 'nav.items.organization',
        icon: 'org',
        roles: ADMIN_UP,
      },
      {
        // Lead ดูได้อย่างเดียว · HR ขึ้นไปแก้ไขได้ (30 ธ.ค. 2569)
        path: '/admin/org-chart',
        label: 'Organization Chart',
        labelKey: 'nav.items.orgChart',
        icon: 'org',
        roles: LEAD_UP,
      },
    ],
  },
  {
    id: 'system',
    label: 'System',
    labelKey: 'nav.groups.system',
    items: [
      {
        path: '/admin/notifications',
        label: 'Notifications',
        labelKey: 'nav.items.notifications',
        icon: 'bell',
        roles: HR_UP,
      },
      {
        path: '/admin/feedback',
        label: 'Feedback',
        labelKey: 'nav.items.feedback',
        badgeLabelKey: 'nav.badges.feedback',
        icon: 'messageSquare',
        roles: HR_UP,
      },
      {
        path: '/admin/settings',
        label: 'System Settings',
        labelKey: 'nav.items.settings',
        icon: 'settings',
        tag: 'CEO',
        roles: SA_ONLY,
      },
      {
        path: '/admin/audit-log',
        label: 'Audit Log',
        labelKey: 'nav.items.auditLog',
        icon: 'file',
        tag: 'CEO',
        roles: SA_ONLY,
      },
    ],
  },
]

// เมนูท้าย sidebar: แสดงล่างสุดเหนือปุ่มออกจากระบบ แยกตามมุมมองเหมือนกลุ่มเมนูด้านบน
export const PERSONAL_FOOTER_NAV = [
  {
    // Feature 16 · อัปเดตระบบ: รายการเดียวกันทั้ง 2 มุมมอง (24 ธ.ค. 2569) · ป้าย = อัปเดตที่ยังไม่ได้เปิดดู
    path: '/patch-notes',
    label: 'Updates',
    labelKey: 'nav.items.patchNotes',
    badgeLabelKey: 'nav.badges.patchNotes',
    icon: 'sparkle',
    roles: ALL_ROLES,
  },
  {
    path: '/guide',
    label: 'User Guide',
    labelKey: 'nav.items.userGuide',
    icon: 'book',
    roles: ALL_ROLES,
  },
]

export const ADMIN_FOOTER_NAV = [
  {
    // Feature 16 · อัปเดตระบบ: รายการเดียวกับมุมมองส่วนตัว (SA, Admin, HR · Lead ใช้มุมมองส่วนตัว)
    path: '/admin/patch-notes',
    label: 'Updates',
    labelKey: 'nav.items.patchNotes',
    badgeLabelKey: 'nav.badges.patchNotes',
    icon: 'sparkle',
    roles: HR_UP,
  },
]

const PAGE_META = {
  '/': {
    title: 'Home',
    subtitle: 'Daily work overview, attendance summary, and quick actions',
  },
  '/attendance': {
    title: 'Attendance',
    subtitle: 'Check-in, check-out, working hours, and time correction requests',
  },
  '/leave': {
    title: 'Leave',
    subtitle: 'Check leave balances, submit requests, attach documents, view the team calendar, and track approval status',
  },
  '/leave-rules': {
    title: 'Leave Policy',
    subtitle: 'Company leave rules and holiday calendar',
  },
  '/my-assets': {
    title: 'My Assets',
    subtitle: 'View assigned assets and submit borrow, return, or replace requests',
  },
  '/feedback': {
    title: 'Feedback Board',
    subtitle: 'Report bugs, suggest new features, and track progress from the admin team',
  },
  '/patch-notes': {
    title: 'System Updates',
    subtitle: 'What has been fixed or added, with the date and time of each update',
  },
  '/guide': {
    title: 'User Guide',
    subtitle: 'Quick step-by-step instructions for employee menus',
  },
  '/profile': {
    title: 'Profile',
    subtitle: 'Work information, attendance history, leave quota, and account security',
  },
  '/admin/dashboard': {
    title: 'Dashboard',
    subtitle: 'Workforce overview, attendance, leave, and organization structure',
  },
  '/admin/approvals': {
    title: 'Approvals',
    subtitle: 'Review and process pending requests with approval history',
  },
  '/admin/employees': {
    title: 'Employees',
    subtitle: 'Employee directory, status filters, and onboarding management',
  },
  '/admin/attendance': {
    title: 'Employee Attendance',
    subtitle: 'Monitor company-wide attendance records and manage late exemptions',
  },
  '/admin/probation': {
    title: 'Probation',
    subtitle: 'Track probation periods and record evaluation outcomes',
  },
  '/admin/holidays': {
    title: 'Holidays',
    subtitle: 'View holidays, birthdays, and leave, manage annual holidays, and choose observed Thai holidays',
  },
  '/admin/assets': {
    title: 'Assets',
    subtitle: 'Company asset registry, QR codes, and status overview',
  },
  '/admin/users': {
    title: 'User Accounts & Roles',
    subtitle: 'Manage account status and role permissions by company scope',
  },
  '/admin/reports': {
    title: 'Monthly Reports',
    subtitle: 'Review approval gate, leave & working days summary, and PDF export',
  },
  '/admin/notifications': {
    title: 'Notifications',
    subtitle: 'Automated notification history and alert rules',
  },
  '/admin/feedback': {
    title: 'Feedback Board',
    subtitle: 'Review user feedback, update status, and pin important announcements',
  },
  '/admin/patch-notes': {
    title: 'System Updates',
    subtitle: 'What has been fixed or added, with the date and time of each update',
  },
  '/admin/organization': {
    title: 'Organization',
    subtitle: 'Manage companies, positions, and teams',
  },
  '/admin/settings': {
    title: 'System Settings',
    subtitle: 'Configure company-wide rules and leave types',
  },
  '/admin/audit-log': {
    title: 'Audit Log',
    subtitle: 'Track critical data changes and permission updates',
  },
  '/health': {
    title: 'System Health Check',
    subtitle: 'Verify connection between Frontend and Laravel REST API',
  },
}

export function canAccessAdminView(role) {
  return ADMIN_VIEW_ROLES.includes(role)
}

export function getDefaultRouteForRole(role) {
  return canAccessAdminView(role) ? '/admin/dashboard' : '/attendance'
}

export function getGroupedNavItems(role, viewMode = 'personal') {
  if (!role) return []
  const useAdmin = viewMode === 'admin' && canAccessAdminView(role)
  const source = useAdmin ? ADMIN_NAV_GROUPS : PERSONAL_NAV_GROUPS
  return source
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.roles.includes(role)),
    }))
    .filter((group) => group.items.length > 0)
}

export function getFooterNavItems(role, viewMode = 'personal') {
  if (!role) return []
  const useAdmin = viewMode === 'admin' && canAccessAdminView(role)
  const source = useAdmin ? ADMIN_FOOTER_NAV : PERSONAL_FOOTER_NAV
  return source.filter((item) => item.roles.includes(role))
}

export function getPageMetaByPath(pathname, t) {
  if (typeof t === 'function') {
    const titleKey = `pageMeta.${pathname}.title`
    const subtitleKey = `pageMeta.${pathname}.subtitle`
    const title = t(titleKey)
    const subtitle = t(subtitleKey)
    if (title !== titleKey) {
      return {
        title,
        subtitle: subtitle !== subtitleKey ? subtitle : t('pageMeta.defaultSubtitle'),
      }
    }
    return {
      title: t('pageMeta.defaultTitle'),
      subtitle: t('pageMeta.defaultSubtitle'),
    }
  }

  return (
    PAGE_META[pathname] || {
      title: 'Yes Attendance',
      subtitle: 'Internal HR Management System',
    }
  )
}
