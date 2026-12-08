// โครงสร้าง Role และเมนูนำทางกลางของระบบ (อิงจาก Mockup ใน d:\yeswebmanage\mockup\ และ ADR-0006)
// หมายเหตุ: การซ่อนเมนูฝั่ง Frontend เป็นเพียงการแสดงผล Backend ตรวจสิทธิ์จริง 3 ชั้นเสมอ

export const ROLES = {
  SA: 'SA',
  ADMIN: 'ADMIN',
  HR: 'HR',
  LEAD: 'LEAD',
  EMP: 'EMP',
}

export const ROLE_LABELS = {
  SA: 'Super admin · CEO',
  ADMIN: 'Admin · ผู้อำนวยการ',
  HR: 'HR · ผู้จัดการ',
  LEAD: 'Lead · หัวหน้าทีม',
  EMP: 'Employee · พนักงาน',
}

export const ADMIN_VIEW_ROLES = [ROLES.LEAD, ROLES.HR, ROLES.ADMIN, ROLES.SA]

const ALL_ROLES = [ROLES.EMP, ROLES.LEAD, ROLES.HR, ROLES.ADMIN, ROLES.SA]
const LEAD_UP = [ROLES.LEAD, ROLES.HR, ROLES.ADMIN, ROLES.SA]
const HR_UP = [ROLES.HR, ROLES.ADMIN, ROLES.SA]
const SA_ONLY = [ROLES.SA]

export const PERSONAL_NAV_GROUPS = [
  {
    id: 'overview',
    label: 'ภาพรวม',
    items: [{ path: '/', label: 'หน้าแรก', icon: 'dashboard', roles: ALL_ROLES }],
  },
  {
    id: 'personal',
    label: 'งานของฉัน',
    items: [
      { path: '/attendance', label: 'ลงเวลาและประวัติ', icon: 'clock', roles: ALL_ROLES },
      { path: '/leave', label: 'ใบลา', icon: 'file', roles: ALL_ROLES },
      { path: '/leave-rules', label: 'กติกาวันลา', icon: 'book', roles: ALL_ROLES },
      { path: '/my-assets', label: 'ทรัพย์สินของฉัน', icon: 'monitor', roles: ALL_ROLES },
      { path: '/profile', label: 'ข้อมูลของฉัน', icon: 'user', roles: ALL_ROLES },
    ],
  },
]

export const ADMIN_NAV_GROUPS = [
  {
    id: 'overview',
    label: 'ภาพรวม',
    items: [{ path: '/admin/dashboard', label: 'Dashboard', icon: 'dashboard', roles: LEAD_UP }],
  },
  {
    id: 'manage',
    label: 'จัดการ',
    items: [
      { path: '/admin/approvals', label: 'รออนุมัติ', icon: 'check', roles: HR_UP },
      { path: '/admin/employees', label: 'รายชื่อพนักงาน', icon: 'users', roles: LEAD_UP },
      { path: '/admin/attendance', label: 'การลงเวลาพนักงาน', icon: 'clock', roles: HR_UP },
      { path: '/admin/probation', label: 'ทดลองงาน', icon: 'userCheck', roles: HR_UP },
      { path: '/admin/assets', label: 'ทรัพย์สิน', icon: 'briefcase', roles: HR_UP },
      { path: '/admin/holidays', label: 'ปฏิทินวันหยุด', icon: 'calendar', roles: HR_UP },
      { path: '/admin/reports', label: 'รายงานรายเดือน', icon: 'chart', roles: HR_UP },
      { path: '/admin/users', label: 'บัญชีผู้ใช้และ Role', icon: 'shield', roles: HR_UP },
      { path: '/admin/organization', label: 'องค์กร', icon: 'org', tag: 'CEO', roles: SA_ONLY },
    ],
  },
  {
    id: 'system',
    label: 'ระบบ',
    items: [
      { path: '/admin/notifications', label: 'การแจ้งเตือน', icon: 'bell', roles: HR_UP },
      { path: '/admin/settings', label: 'ตั้งค่าระบบ', icon: 'settings', tag: 'CEO', roles: SA_ONLY },
      {
        path: '/admin/audit-log',
        label: 'ประวัติระบบ (Audit)',
        icon: 'file',
        tag: 'CEO',
        roles: SA_ONLY,
      },
    ],
  },
]

const PAGE_META = {
  '/': {
    title: 'หน้าแรก',
    subtitle: 'ลงเวลาเข้า-ออกงาน ตรวจสอบโควตาวันลา และภาพรวมการทำงานประจำวัน',
  },
  '/attendance': {
    title: 'ลงเวลาและประวัติ',
    subtitle: 'บันทึกเวลาเข้า-ออกงาน ดูประวัติการลงเวลา และยื่นคำขอแก้เวลา',
  },
  '/leave': {
    title: 'ใบลา',
    subtitle: 'ยื่นใบลา แนบใบรับรองแพทย์ และติดตามสถานะคำขอลาของตนเอง',
  },
  '/leave-rules': {
    title: 'กติกาวันลา',
    subtitle: 'รายละเอียดกติกาการลาแต่ละประเภทและปฏิทินวันหยุดของบริษัท',
  },
  '/my-assets': {
    title: 'ทรัพย์สินของฉัน',
    subtitle: 'ตรวจสอบรายการทรัพย์สินที่ถือครอง และยื่นคำขอยืม คืน หรือเปลี่ยนทรัพย์สิน',
  },
  '/profile': {
    title: 'ข้อมูลของฉัน',
    subtitle: 'ข้อมูลส่วนตัว สังกัด และความปลอดภัยบัญชี',
  },
  '/admin/dashboard': {
    title: 'Dashboard',
    subtitle: 'ภาพรวมสถานะบุคลากร การลงเวลา การลา และตารางโควตาวันลา',
  },
  '/admin/approvals': {
    title: 'รออนุมัติ',
    subtitle: 'ตรวจสอบและพิจารณาคำขอที่รออนุมัติพร้อมประวัติการอนุมัติ',
  },
  '/admin/employees': {
    title: 'รายชื่อพนักงาน',
    subtitle: 'ทะเบียนพนักงาน ค้นหา กรองตามสถานะ และเพิ่มพนักงานใหม่พร้อมสร้างบัญชีผู้ใช้',
  },
  '/admin/attendance': {
    title: 'การลงเวลาของพนักงาน',
    subtitle: 'ตรวจสอบการลงเวลาของพนักงานทั้งหมดและพิจารณายกเว้นการสาย',
  },
  '/admin/probation': {
    title: 'ทดลองงาน',
    subtitle: 'ติดตามรอบทดลองงานและบันทึกผลการประเมินผ่านหรือไม่ผ่าน',
  },
  '/admin/holidays': {
    title: 'ปฏิทินวันหยุด',
    subtitle: 'จัดการปฏิทินวันหยุดรายปี เตรียม template และนำเข้าไฟล์ Excel',
  },
  '/admin/assets': {
    title: 'ทรัพย์สิน',
    subtitle: 'ภาพรวมและทะเบียนทรัพย์สินของบริษัท สแกน QR และติดตามคำขอ',
  },
  '/admin/users': {
    title: 'บัญชีผู้ใช้และ Role',
    subtitle: 'จัดการสถานะบัญชีและสิทธิ์ Role ตามขอบเขตบริษัท',
  },
  '/admin/reports': {
    title: 'รายงานรายเดือน',
    subtitle: 'ตรวจสอบสถานะการออกรายงาน สรุปการลา เวลาทำงาน และส่งออกไฟล์ Excel',
  },
  '/admin/notifications': {
    title: 'การแจ้งเตือน',
    subtitle: 'ประวัติการแจ้งเตือนอัตโนมัติและการตั้งค่ากติกาการแจ้งเตือน',
  },
  '/admin/organization': {
    title: 'องค์กร',
    subtitle: 'จัดการบริษัท/สาขา ตำแหน่งงาน ทีมและหัวหน้าทีม รวมถึงจุด Check-in',
  },
  '/admin/settings': {
    title: 'ตั้งค่าระบบ',
    subtitle: 'กำหนดกติกาทั้งบริษัทและจัดการประเภทการลา',
  },
  '/admin/audit-log': {
    title: 'ประวัติระบบ (Audit)',
    subtitle: 'ตรวจสอบประวัติการแก้ไขข้อมูลสำคัญและการเปลี่ยนแปลงสิทธิ์ย้อนหลัง',
  },
  '/health': {
    title: 'ตรวจสอบการเชื่อมต่อระบบ',
    subtitle: 'ตรวจสอบสถานะการเชื่อมต่อระหว่าง Frontend และ Laravel REST API',
  },
}

export function canAccessAdminView(role) {
  return ADMIN_VIEW_ROLES.includes(role)
}

export function getDefaultRouteForRole(role) {
  return canAccessAdminView(role) ? '/admin/dashboard' : '/'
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
      subtitle: 'ระบบบริหารงานบุคคลภายในองค์กร',
    }
  )
}
