import { api, ApiError } from './client.js'

// เปิดใช้ Dev Mock Adapter เฉพาะตอนพัฒนาเมื่อกำหนด VITE_USE_DEV_MOCK=true เท่านั้น
// ใน production build (import.meta.env.DEV === false) จะเรียก API จริงเสมอ
export const isDevMockEnabled =
  import.meta.env.DEV && import.meta.env.VITE_USE_DEV_MOCK === 'true'

// ================= Dev Mock Store (ข้อมูลสมมติในหน่วยความจำเท่านั้น ไม่เก็บใน storage) =================

const MOCK_ROLES = [
  {
    id: 1,
    code: 'SA',
    name: 'Super Admin (CEO)',
    position_equivalent: 'ประธานเจ้าหน้าที่บริหาร / CEO',
    scope: 'ทุกบริษัท',
    permissions_summary:
      'จัดการองค์กร ตั้งค่าระบบ กำหนดบทบาท Admin/Super Admin อนุมัติใบลา คำขอแก้เวลา และคำขอทรัพย์สินทั้งหมด',
  },
  {
    id: 2,
    code: 'ADMIN',
    name: 'Admin (Director)',
    position_equivalent: 'ผู้อำนวยการ / Director',
    scope: 'บริษัทที่สังกัดเท่านั้น',
    permissions_summary:
      'จัดการพนักงาน กำหนดบทบาท Employee/Lead เปิด-ปิดบัญชี อนุมัติคำขอทรัพย์สิน ดู Dashboard และออกรายงานของบริษัทตน',
  },
  {
    id: 3,
    code: 'HR',
    name: 'HR',
    position_equivalent: 'ผู้จัดการ / Manager',
    scope: 'บริษัทที่สังกัดเท่านั้น',
    permissions_summary:
      'จัดการพนักงาน โควตา ทดลองงาน ปฏิทินวันหยุด ทรัพย์สิน กำหนดบทบาท Employee/Lead เปิด-ปิดบัญชี และอนุมัติคำขอทรัพย์สิน',
  },
  {
    id: 4,
    code: 'LEAD',
    name: 'หัวหน้าทีม (Lead)',
    position_equivalent: 'หัวหน้าทีม / Team Lead',
    scope: 'ตนเองและทีมที่ดูแล',
    permissions_summary:
      'ใช้งานมุมมองส่วนตัวทั้งหมด และดูภาพรวมการลงเวลา การลา โควตา และรายชื่อพนักงานเฉพาะทีมของตนเอง',
  },
  {
    id: 5,
    code: 'EMP',
    name: 'พนักงาน (Employee)',
    position_equivalent: 'พนักงาน',
    scope: 'ตนเองและภาพรวมบริษัท',
    permissions_summary:
      'ลงเวลาเข้า-ออกงาน ขอแก้เวลา ยื่นใบลา ดูกติกาวันลา จัดการทรัพย์สินของตนเอง และดูข้อมูลส่วนตัว',
  },
]

let mockUsers = [
  {
    id: 1,
    employee_id: 1,
    employee_code: 'YES001',
    full_name: 'สมชาย บริหาร (ตัวอย่าง)',
    email: 'sa.demo@example.com',
    role: 'SA',
    company_id: 1,
    company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
    email_verified: true,
    is_active: true,
  },
  {
    id: 2,
    employee_id: 2,
    employee_code: 'YES002',
    full_name: 'สุดา อำนวยการ (ตัวอย่าง)',
    email: 'admin.demo@example.com',
    role: 'ADMIN',
    company_id: 1,
    company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
    email_verified: true,
    is_active: true,
  },
  {
    id: 3,
    employee_id: 3,
    employee_code: 'YES003',
    full_name: 'วิภา บุคคล (ตัวอย่าง)',
    email: 'hr.demo@example.com',
    role: 'HR',
    company_id: 1,
    company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
    email_verified: true,
    is_active: true,
  },
  {
    id: 4,
    employee_id: 4,
    employee_code: 'YES004',
    full_name: 'กิตติ พัฒนา (ตัวอย่าง)',
    email: 'lead.demo@example.com',
    role: 'LEAD',
    company_id: 1,
    company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
    email_verified: true,
    is_active: true,
  },
  {
    id: 5,
    employee_id: 5,
    employee_code: 'YES005',
    full_name: 'นภา ทำงาน (ตัวอย่าง)',
    email: 'emp.demo@example.com',
    role: 'EMP',
    company_id: 2,
    company_name: 'บริษัท ตัวอย่าง 2 จำกัด',
    email_verified: true,
    is_active: true,
  },
  {
    id: 6,
    employee_id: 6,
    employee_code: 'YES006',
    full_name: 'ธนากร รอยืนยัน (ตัวอย่าง)',
    email: 'new.demo@example.com',
    role: 'EMP',
    company_id: 1,
    company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
    email_verified: false,
    is_active: true,
  },
  {
    id: 7,
    employee_id: 7,
    employee_code: 'YES007',
    full_name: 'ปวีณา ลาออก (ตัวอย่าง)',
    email: 'resigned.demo@example.com',
    role: 'EMP',
    company_id: 1,
    company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
    email_verified: true,
    is_active: false,
  },
]

let mockCurrentUserId = 1

function delay(ms = 180) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getMockSessionUser() {
  if (!mockCurrentUserId) return null
  return mockUsers.find((u) => u.id === mockCurrentUserId) || null
}

function validatePasswordStrength(password, email = '') {
  const errors = []
  if (!password || password.length < 8) {
    errors.push('รหัสผ่านต้องมีความยาวอย่างน้อย 8 ตัวอักษร')
  }
  if (password && (!/[A-Za-z]/.test(password) || !/\d/.test(password))) {
    errors.push('รหัสผ่านต้องประกอบด้วยตัวอักษรภาษาอังกฤษและตัวเลขอย่างน้อยอย่างละ 1 ตัว')
  }
  if (password && email && password.toLowerCase() === email.toLowerCase()) {
    errors.push('รหัสผ่านต้องไม่ตรงกับอีเมลผู้ใช้งาน')
  }
  return errors
}

export function setMockCurrentRole(roleCode) {
  if (!isDevMockEnabled) return null
  const found = mockUsers.find((u) => u.role === roleCode && u.is_active)
  if (!found) return null
  mockCurrentUserId = found.id
  return { ...found }
}

// ================= ตัวแปลงข้อมูลระหว่าง Backend จริงกับหน้าจอ =================
// สัญญา API จริงอยู่ที่ docs/postman/yes-management.postman_collection.json (ADR-0003, ADR-0004)
// หน้าจอใช้ข้อมูลรูปแบบแบน (role เป็นข้อความ, company_name) จึงแปลงที่จุดเดียวนี้ หน้าจอไม่ต้องรู้รูปแบบของ Backend

// Backend: { id, email, role: {code,name}, employee: {id, employee_code}, company: {id,name}, email_verified_at, is_active, status, can, assignable_roles }
export function toUiUser(apiUser) {
  if (!apiUser) return null
  return {
    id: apiUser.id,
    employee_id: apiUser.employee?.id ?? null,
    employee_code: apiUser.employee?.employee_code ?? '',
    // ชื่อพนักงานมาจาก EMPLOYEE_PROFILE ของ Feature 3 ระหว่างที่ยังไม่มี ใช้อีเมลแทน
    full_name: apiUser.full_name || apiUser.email,
    search_names: Array.isArray(apiUser.search_names) ? apiUser.search_names : [],
    email: apiUser.email,
    avatar_url: apiUser.avatar_url || '',
    role: apiUser.role?.code ?? null,
    role_name: apiUser.role?.name ?? '',
    company_id: apiUser.company?.id ?? null,
    company_name: apiUser.company?.name ?? '',
    email_verified: Boolean(apiUser.email_verified_at),
    is_active: apiUser.is_active ?? true,
    status: apiUser.status,
    // สิทธิ์ที่ Backend คำนวณจาก Policy (มีเฉพาะในรายการบัญชี) ใช้ซ่อนปุ่มให้ตรงกับสิทธิ์จริง
    can: apiUser.can,
    assignable_roles: apiUser.assignable_roles,
  }
}

function withUiUser(response) {
  return { ...response, data: toUiUser(response?.data) }
}

// ลิงก์ในอีเมลตั้งรหัสผ่านครั้งแรก: /verify-email?token=<user>.<expires>.<hash>.<signature>&email=...
// Backend ต้องการ 4 ค่าแยกกันที่ POST /v1/auth/setup-password
function parseSetupToken(token) {
  const [user, expires, hash, signature] = String(token || '').split('.')
  return { user: Number(user) || 0, expires: Number(expires) || 0, hash: hash || '', signature: signature || '' }
}

// ================= API Functions (ADR-0003 / ADR-0004) =================

export async function getMe() {
  if (isDevMockEnabled) {
    await delay(120)
    const user = getMockSessionUser()
    if (!user) {
      throw new ApiError({
        status: 401,
        code: 'UNAUTHENTICATED',
        message: 'กรุณาเข้าสู่ระบบก่อนดำเนินการ',
      })
    }
    return { data: { ...user } }
  }
  return withUiUser(await api.get('/v1/auth/me'))
}

export async function login({ email, password, remember = false }) {
  if (isDevMockEnabled) {
    await delay()
    const fieldErrors = {}
    if (!email?.trim()) fieldErrors.email = ['กรุณาระบุอีเมลบริษัท']
    if (!password) fieldErrors.password = ['กรุณาระบุรหัสผ่าน']
    if (Object.keys(fieldErrors).length > 0) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'กรุณาตรวจสอบข้อมูลที่กรอกให้ครบถ้วน',
        errors: fieldErrors,
      })
    }

    const user = mockUsers.find((u) => u.email.toLowerCase() === email.trim().toLowerCase())
    if (!user) {
      throw new ApiError({
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
      })
    }
    if (!user.is_active) {
      throw new ApiError({
        status: 403,
        code: 'ACCOUNT_INACTIVE',
        message: 'บัญชีผู้ใช้งานนี้ถูกปิดการใช้งานแล้ว กรุณาติดต่อฝ่ายบุคคล',
      })
    }
    if (!user.email_verified) {
      throw new ApiError({
        status: 403,
        code: 'EMAIL_NOT_VERIFIED',
        message: 'บัญชีนี้ยังไม่ได้ยืนยันอีเมล กรุณาตรวจสอบอีเมลหรือติดต่อฝ่ายบุคคลเพื่อส่งลิงก์ใหม่',
      })
    }

    mockCurrentUserId = user.id
    return { data: { ...user } }
  }

  return withUiUser(await api.post('/v1/auth/login', { email, password, remember }))
}

export async function logout() {
  if (isDevMockEnabled) {
    await delay(100)
    mockCurrentUserId = null
    return null
  }
  return api.post('/v1/auth/logout')
}

export async function requestPasswordReset({ email }) {
  if (isDevMockEnabled) {
    await delay()
    if (!email?.trim() || !email.includes('@')) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'กรุณาระบุอีเมลบริษัทให้ถูกต้อง',
        errors: { email: ['กรุณาระบุอีเมลบริษัทให้ถูกต้อง'] },
      })
    }
    return {
      message: 'หากอีเมลดังกล่าวมีอยู่ในระบบ ระบบได้ส่งลิงก์สำหรับตั้งรหัสผ่านใหม่เรียบร้อยแล้ว',
    }
  }
  return api.post('/v1/auth/forgot-password', { email })
}

export async function resetPassword({ token, email, password, password_confirmation }) {
  if (isDevMockEnabled) {
    await delay()
    const fieldErrors = {}
    if (!token?.trim()) fieldErrors.token = ['ไม่พบรหัสยืนยันคำขอ หรือลิงก์ไม่ถูกต้อง']
    if (!email?.trim()) fieldErrors.email = ['กรุณาระบุอีเมลบริษัท']
    const pwdErrors = validatePasswordStrength(password, email)
    if (pwdErrors.length > 0) fieldErrors.password = pwdErrors
    if (password !== password_confirmation) {
      fieldErrors.password_confirmation = ['การยืนยันรหัสผ่านไม่ตรงกัน']
    }
    if (Object.keys(fieldErrors).length > 0) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'ข้อมูลการตั้งรหัสผ่านใหม่ไม่ถูกต้อง',
        errors: fieldErrors,
      })
    }
    return { message: 'ตั้งรหัสผ่านใหม่สำเร็จ กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่' }
  }

  return api.post('/v1/auth/reset-password', {
    token,
    email,
    password,
    password_confirmation,
  })
}

export async function verifyEmailAndSetPassword({ token, email, password, password_confirmation }) {
  if (isDevMockEnabled) {
    await delay()
    const fieldErrors = {}
    if (!token?.trim()) fieldErrors.token = ['ไม่พบรหัสยืนยันอีเมล หรือลิงก์หมดอายุแล้ว']
    if (!email?.trim()) fieldErrors.email = ['กรุณาระบุอีเมลบริษัท']
    const pwdErrors = validatePasswordStrength(password, email)
    if (pwdErrors.length > 0) fieldErrors.password = pwdErrors
    if (password !== password_confirmation) {
      fieldErrors.password_confirmation = ['การยืนยันรหัสผ่านไม่ตรงกัน']
    }
    if (Object.keys(fieldErrors).length > 0) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'ข้อมูลการยืนยันอีเมลและตั้งรหัสผ่านไม่ถูกต้อง',
        errors: fieldErrors,
      })
    }

    mockUsers = mockUsers.map((u) =>
      u.email.toLowerCase() === email.trim().toLowerCase() ? { ...u, email_verified: true } : u,
    )
    return { message: 'ยืนยันอีเมลและตั้งรหัสผ่านเรียบร้อยแล้ว สามารถเข้าสู่ระบบได้ทันที' }
  }

  // Backend อ่านอีเมลจากบัญชีที่ลิงก์ชี้ จึงไม่ต้องส่ง email
  return api.post('/v1/auth/setup-password', {
    ...parseSetupToken(token),
    password,
    password_confirmation,
  })
}

export async function changePassword({ current_password, password, password_confirmation }) {
  if (isDevMockEnabled) {
    await delay()
    const user = getMockSessionUser()
    const fieldErrors = {}
    if (!current_password) fieldErrors.current_password = ['กรุณาระบุรหัสผ่านเดิม']
    const pwdErrors = validatePasswordStrength(password, user?.email)
    if (pwdErrors.length > 0) fieldErrors.password = pwdErrors
    if (password !== password_confirmation) {
      fieldErrors.password_confirmation = ['การยืนยันรหัสผ่านใหม่ไม่ตรงกัน']
    }
    if (Object.keys(fieldErrors).length > 0) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'กรุณาตรวจสอบข้อมูลรหัสผ่านอีกครั้ง',
        errors: fieldErrors,
      })
    }
    return {
      message: 'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว ระบบได้ส่งอีเมลแจ้งเตือนไปยังอีเมลบริษัทของท่าน',
    }
  }

  return api.put('/v1/auth/password', {
    current_password,
    password,
    password_confirmation,
  })
}

export async function listUsers({
  search = '',
  company_id = '',
  role = '',
  verified = '',
  active = '',
  page = 1,
  per_page = 10,
} = {}) {
  if (isDevMockEnabled) {
    await delay()
    const actor = getMockSessionUser()
    if (!actor || !['HR', 'ADMIN', 'SA'].includes(actor.role)) {
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN',
        message: 'ท่านไม่มีสิทธิ์ดูรายชื่อบัญชีผู้ใช้งาน',
      })
    }

    const scoped = mockUsers.filter((u) => actor.role === 'SA' || u.company_id === actor.company_id)

    const summary = {
      total: scoped.length,
      active: scoped.filter((u) => u.is_active).length,
      unverified: scoped.filter((u) => u.is_active && !u.email_verified).length,
      inactive: scoped.filter((u) => !u.is_active).length,
      privileged: scoped.filter((u) => u.is_active && ['SA', 'ADMIN'].includes(u.role)).length,
    }

    let filtered = scoped

    if (search.trim()) {
      const q = search.trim().toLowerCase()
      filtered = filtered.filter(
        (u) =>
          u.full_name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.employee_code.toLowerCase().includes(q),
      )
    }

    if (company_id) {
      filtered = filtered.filter((u) => Number(u.company_id) === Number(company_id))
    }

    if (role) {
      filtered = filtered.filter((u) => u.role === role)
    }

    if (verified === 'verified') {
      filtered = filtered.filter((u) => u.email_verified)
    } else if (verified === 'unverified') {
      filtered = filtered.filter((u) => !u.email_verified)
    }

    if (active === 'active') {
      filtered = filtered.filter((u) => u.is_active)
    } else if (active === 'inactive') {
      filtered = filtered.filter((u) => !u.is_active)
    }

    // เรียงตาม role สูงไปต่ำ แล้วตามอีเมล ให้ตรงกับ Backend (test-plan UL2)
    const roleRank = { SA: 1, ADMIN: 2, HR: 3, LEAD: 4, EMP: 5 }
    filtered = [...filtered].sort(
      (a, b) => (roleRank[a.role] ?? 9) - (roleRank[b.role] ?? 9) || a.email.localeCompare(b.email),
    )

    const total = filtered.length
    const totalPages = Math.max(1, Math.ceil(total / per_page))
    const safePage = Math.min(Math.max(1, page), totalPages)
    const start = (safePage - 1) * per_page
    const items = filtered.slice(start, start + per_page)

    return {
      data: items,
      meta: {
        current_page: safePage,
        last_page: totalPages,
        per_page,
        total,
        summary,
      },
    }
  }

  const params = new URLSearchParams()
  if (search) params.set('q', search)
  if (company_id) params.set('company_id', String(company_id))
  if (role) params.set('role', role)
  // หน้าจอใช้ verified/unverified และ active/inactive · Backend รับ email_verified=verified|pending และ active=active|inactive
  if (verified) params.set('email_verified', verified === 'unverified' ? 'pending' : verified)
  if (active) params.set('active', active)
  params.set('page', String(page))
  params.set('per_page', String(per_page))
  const response = await api.get(`/v1/accounts?${params.toString()}`)
  return { ...response, data: (response?.data ?? []).map(toUiUser) }
}

export async function updateUserRole(userId, { role_code, company_scope, reason = '' }) {
  if (isDevMockEnabled) {
    await delay()
    const actor = getMockSessionUser()
    if (!actor || !['HR', 'ADMIN', 'SA'].includes(actor.role)) {
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN',
        message: 'ท่านไม่มีสิทธิ์เปลี่ยนบทบาทผู้ใช้งาน',
      })
    }
    if (actor.role !== 'SA' && ['ADMIN', 'SA'].includes(role_code)) {
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN_ROLE_ASSIGNMENT',
        message: 'เฉพาะ Super Admin เท่านั้นที่สามารถกำหนดบทบาท Admin หรือ Super Admin ได้',
      })
    }

    const target = mockUsers.find((u) => u.id === userId)
    if (!target || (actor.role !== 'SA' && target.company_id !== actor.company_id)) {
      throw new ApiError({
        status: 404,
        code: 'USER_NOT_FOUND',
        message: 'ไม่พบบัญชีผู้ใช้งานที่ต้องการแก้ไข',
      })
    }
    if (actor.role !== 'SA' && ['ADMIN', 'SA'].includes(target.role)) {
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN_ROLE_ASSIGNMENT',
        message: 'ท่านไม่สามารถเปลี่ยนบทบาทของบัญชีระดับ Admin หรือ Super Admin ได้',
      })
    }

    const scopeLabelMap = {
      ALL: 'ทุกบริษัท (2 บริษัท)',
      C1: 'บริษัท ตัวอย่าง 1 จำกัด',
      C2: 'บริษัท ตัวอย่าง 2 จำกัด',
    }
    mockUsers = mockUsers.map((u) =>
      u.id === userId
        ? {
            ...u,
            role: role_code,
            ...(company_scope && scopeLabelMap[company_scope]
              ? { company_name: scopeLabelMap[company_scope] }
              : {}),
          }
        : u,
    )
    const updated = mockUsers.find((u) => u.id === userId)
    return {
      data: { ...updated },
      message: `อัปเดตบทบาทผู้ใช้งานเรียบร้อยแล้ว${reason ? ` (${reason})` : ''}`,
    }
  }

  // reason บังคับเมื่อแต่งตั้งหรือถอด Admin / Super admin และบันทึกลงประวัติระบบ
  const response = await api.put(`/v1/accounts/${userId}/role`, { role_code, reason })
  // ข้อความจาก Backend บอกด้วยว่าหัวหน้าทีมเปลี่ยนตาม role หรือไม่ (TeamLeadSync · 18 ธ.ค. 2569)
  return { ...withUiUser(response), message: response?.message || 'อัปเดตบทบาทผู้ใช้งานเรียบร้อยแล้ว' }
}

export async function updateUserStatus(userId, { is_active, reason = '' }) {
  if (isDevMockEnabled) {
    await delay()
    const actor = getMockSessionUser()
    if (!actor || !['HR', 'ADMIN', 'SA'].includes(actor.role)) {
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN',
        message: 'ท่านไม่มีสิทธิ์เปิดหรือปิดบัญชีผู้ใช้งาน',
      })
    }
    if (actor.id === userId && !is_active) {
      throw new ApiError({
        status: 409,
        code: 'CANNOT_DEACTIVATE_SELF',
        message: 'ไม่สามารถปิดการใช้งานบัญชีของตนเองได้',
      })
    }

    const target = mockUsers.find((u) => u.id === userId)
    if (!target || (actor.role !== 'SA' && target.company_id !== actor.company_id)) {
      throw new ApiError({
        status: 404,
        code: 'USER_NOT_FOUND',
        message: 'ไม่พบบัญชีผู้ใช้งานที่ต้องการดำเนินการ',
      })
    }

    mockUsers = mockUsers.map((u) => (u.id === userId ? { ...u, is_active: Boolean(is_active) } : u))
    const updated = mockUsers.find((u) => u.id === userId)
    return {
      data: { ...updated },
      message: is_active
        ? 'เปิดการใช้งานบัญชีผู้ใช้งานเรียบร้อยแล้ว'
        : `ปิดการใช้งานบัญชีผู้ใช้งานเรียบร้อยแล้ว${reason ? ` (${reason})` : ''}`,
    }
  }

  const action = is_active ? 'activate' : 'deactivate'
  const response = await api.post(`/v1/accounts/${userId}/${action}`, { reason })
  return {
    ...withUiUser(response),
    message: is_active ? 'เปิดการใช้งานบัญชีผู้ใช้งานเรียบร้อยแล้ว' : 'ปิดการใช้งานบัญชีผู้ใช้งานเรียบร้อยแล้ว',
  }
}

export async function resendVerificationEmail(userId) {
  if (isDevMockEnabled) {
    await delay()
    const target = mockUsers.find((u) => u.id === userId)
    if (!target) {
      throw new ApiError({
        status: 404,
        code: 'USER_NOT_FOUND',
        message: 'ไม่พบบัญชีผู้ใช้งาน',
      })
    }
    if (target.email_verified) {
      throw new ApiError({
        status: 409,
        code: 'EMAIL_ALREADY_VERIFIED',
        message: 'บัญชีนี้ยืนยันอีเมลเรียบร้อยแล้ว ไม่จำเป็นต้องส่งอีเมลซ้ำ',
      })
    }
    return {
      message: `ส่งอีเมลยืนยันและตั้งรหัสผ่านใหม่ไปยัง ${target.email} เรียบร้อยแล้ว`,
    }
  }

  return api.post(`/v1/accounts/${userId}/resend-setup`)
}

export async function listRoles() {
  if (isDevMockEnabled) {
    await delay(100)
    return { data: MOCK_ROLES }
  }
  const response = await api.get('/v1/roles')
  return {
    ...response,
    data: (response?.data ?? []).map((item, index) => ({
      id: index + 1,
      code: item.code,
      name: item.name,
      position_equivalent: item.position,
      scope: item.scope,
      permissions_summary: (item.rights ?? []).join(' · '),
    })),
  }
}
