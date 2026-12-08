// role และเมนูตาม role (ADR-0006) ใช้เพื่อแสดงผลเท่านั้น Backend ตรวจสิทธิ์จริงทุกครั้ง

export const ROLE = {
  SUPER_ADMIN: 'SA',
  ADMIN: 'ADMIN',
  HR: 'HR',
  LEAD: 'LEAD',
  EMPLOYEE: 'EMP',
}

export const ACCOUNT_MANAGERS = [ROLE.SUPER_ADMIN, ROLE.ADMIN, ROLE.HR]

export function hasRole(user, ...codes) {
  return Boolean(user && codes.includes(user.role?.code))
}

// เมนูของแต่ละมุมมอง (docs/feature-summary.md หัวข้อ "การจัดวาง Sub-feature ตามหน้า")
// ใส่เฉพาะหน้าที่ทำเสร็จแล้ว หน้าของ Feature อื่นเพิ่มที่นี่เมื่อพร้อม
const PERSONAL_MENU = [
  { to: '/', label: 'หน้าแรก', end: true },
  { to: '/me', label: 'ข้อมูลของฉัน' },
]

const ADMIN_MENU = [
  { to: '/admin/accounts', label: 'บัญชีผู้ใช้และ Role', roles: ACCOUNT_MANAGERS },
  { to: '/admin/roles', label: 'ตารางสิทธิ์ของ role', roles: ACCOUNT_MANAGERS },
]

export function menuFor(user, view) {
  if (view === 'admin') {
    return ADMIN_MENU.filter((item) => hasRole(user, ...item.roles))
  }
  return PERSONAL_MENU
}

// ตัวสลับมุมมองแสดงเมื่อมีหน้าในมุมมองผู้ดูแลให้ role นั้นใช้ (Lead จะเห็นเมื่อหน้า Dashboard ของทีมพร้อม)
export function canUseAdminView(user) {
  return menuFor(user, 'admin').length > 0
}

export const ROLE_OPTIONS = [
  { code: ROLE.SUPER_ADMIN, label: 'Super admin (CEO)' },
  { code: ROLE.ADMIN, label: 'Admin (Director)' },
  { code: ROLE.HR, label: 'HR (Manager)' },
  { code: ROLE.LEAD, label: 'Lead (Team Lead)' },
  { code: ROLE.EMPLOYEE, label: 'Employee (พนักงาน)' },
]

export function roleLabel(code) {
  return ROLE_OPTIONS.find((role) => role.code === code)?.label ?? code
}
