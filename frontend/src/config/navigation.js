// Role structure and navigation configuration (Phase 1: English + Employee starts at /attendance)

export const ROLES = {
  SA: 'SA',
  ADMIN: 'ADMIN',
  HR: 'HR',
  LEAD: 'LEAD',
  EMP: 'EMP',
}

export const ROLE_LABELS = {
  SA: 'Super Admin · CEO',
  ADMIN: 'Admin · Director',
  HR: 'HR · Manager',
  LEAD: 'Lead · Team Lead',
  EMP: 'Employee',
}

export const ADMIN_VIEW_ROLES = [ROLES.LEAD, ROLES.HR, ROLES.ADMIN, ROLES.SA]

const ALL_ROLES = [ROLES.EMP, ROLES.LEAD, ROLES.HR, ROLES.ADMIN, ROLES.SA]
const LEAD_UP = [ROLES.LEAD, ROLES.HR, ROLES.ADMIN, ROLES.SA]
const HR_UP = [ROLES.HR, ROLES.ADMIN, ROLES.SA]
const SA_ONLY = [ROLES.SA]

export const PERSONAL_NAV_GROUPS = [
  {
    id: 'overview',
    label: 'Overview',
    items: [{ path: '/', label: 'Home', icon: 'dashboard', roles: LEAD_UP }],
  },
  {
    id: 'personal',
    label: 'My Workspace',
    items: [
      { path: '/attendance', label: 'Attendance', icon: 'clock', roles: ALL_ROLES },
      { path: '/leave', label: 'Leave', icon: 'file', roles: ALL_ROLES },
      { path: '/my-assets', label: 'My Assets', icon: 'monitor', roles: ALL_ROLES },
      { path: '/profile', label: 'Profile', icon: 'user', roles: ALL_ROLES },
    ],
  },
]

export const ADMIN_NAV_GROUPS = [
  {
    id: 'overview',
    label: 'Overview',
    items: [{ path: '/admin/dashboard', label: 'Dashboard', icon: 'dashboard', roles: LEAD_UP }],
  },
  {
    id: 'manage',
    label: 'Management',
    items: [
      { path: '/admin/approvals', label: 'Approvals', icon: 'check', roles: HR_UP },
      { path: '/admin/employees', label: 'Employees', icon: 'users', roles: LEAD_UP },
      { path: '/admin/attendance', label: 'Employee Attendance', icon: 'clock', roles: HR_UP },
      { path: '/admin/probation', label: 'Probation', icon: 'userCheck', roles: HR_UP },
      { path: '/admin/assets', label: 'Assets', icon: 'briefcase', roles: HR_UP },
      { path: '/admin/holidays', label: 'Holidays', icon: 'calendar', roles: HR_UP },
      { path: '/admin/reports', label: 'Monthly Reports', icon: 'chart', roles: HR_UP },
      { path: '/admin/users', label: 'User Accounts & Roles', icon: 'shield', roles: HR_UP },
      { path: '/admin/organization', label: 'Organization', icon: 'org', tag: 'CEO', roles: SA_ONLY },
    ],
  },
  {
    id: 'system',
    label: 'System',
    items: [
      { path: '/admin/notifications', label: 'Notifications', icon: 'bell', roles: HR_UP },
      { path: '/admin/settings', label: 'System Settings', icon: 'settings', tag: 'CEO', roles: SA_ONLY },
      {
        path: '/admin/audit-log',
        label: 'Audit Log',
        icon: 'file',
        tag: 'CEO',
        roles: SA_ONLY,
      },
    ],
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
    subtitle: 'Submit leave requests, attach documents, and track approval status',
  },
  '/leave-rules': {
    title: 'Leave Policy',
    subtitle: 'Company leave rules and holiday calendar',
  },
  '/my-assets': {
    title: 'My Assets',
    subtitle: 'View assigned assets and submit borrow, return, or replace requests',
  },
  '/profile': {
    title: 'Profile',
    subtitle: 'Work information, attendance history, leave quota, and account security',
  },
  '/admin/dashboard': {
    title: 'Dashboard',
    subtitle: 'Workforce overview, attendance, leave summary, and quota tracking',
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
    subtitle: 'Manage annual holiday calendars and Excel imports',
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
    subtitle: 'Review approval gate, leave & working days summary, and Excel export',
  },
  '/admin/notifications': {
    title: 'Notifications',
    subtitle: 'Automated notification history and alert rules',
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

export function getPageMetaByPath(pathname) {
  return (
    PAGE_META[pathname] || {
      title: 'Yes Web Management',
      subtitle: 'Internal HR Management System',
    }
  )
}
