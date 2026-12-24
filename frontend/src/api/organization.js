import { isDevMockEnabled } from './auth.js'
import { api, ApiError } from './client.js'
import { emailThemePayload } from '../config/emailTheme.js'

// ================= Dev Mock Store (ข้อมูลสมมติในหน่วยความจำเท่านั้น) =================

let nextCompanyId = 4
let nextLocationId = 4
let nextTeamId = 7
let nextPositionId = 9

let mockCompanies = [
  {
    id: 1,
    name: 'บริษัท ตัวอย่าง 1 จำกัด',
    branch: 'สำนักงานใหญ่ (สุขุมวิท)',
    address: '99 อาคารตัวอย่าง ชั้น 12 ถ.สุขุมวิท เขตวัฒนา กรุงเทพฯ 10110',
    phone: '02-000-1100',
    email: 'contact@company-one.example',
    employees_count: 28,
  },
  {
    id: 2,
    name: 'บริษัท ตัวอย่าง 1 จำกัด',
    branch: 'สาขารัชดา',
    address: '55 อาคารรัชดาตัวอย่าง ชั้น 5 เขตห้วยขวาง กรุงเทพฯ 10310',
    phone: '02-000-1150',
    email: null,
    employees_count: 4,
  },
  {
    id: 3,
    name: 'บริษัท ตัวอย่าง 2 จำกัด',
    branch: 'สำนักงานใหญ่ (อโศก)',
    address: '88 อาคารอโศกตัวอย่าง ชั้น 8 เขตวัฒนา กรุงเทพฯ 10110',
    phone: '02-000-2200',
    email: 'contact@company-two.example',
    employees_count: 18,
  },
]

let mockLocations = [
  {
    id: 1,
    company_id: 1,
    name: 'สำนักงานใหญ่ บริษัท ตัวอย่าง 1 (สุขุมวิท)',
    wifi_name: 'Office-C1-HQ',
    wifi_ip: '203.0.113.10',
    latitude: 13.736717,
    longitude: 100.561248,
    radius_m: 100,
  },
  {
    id: 2,
    company_id: 2,
    name: 'สาขารัชดา บริษัท ตัวอย่าง 1',
    wifi_name: 'Office-C1-Ratchada',
    wifi_ip: '203.0.113.15',
    latitude: 13.764912,
    longitude: 100.56812,
    radius_m: 150,
  },
  {
    id: 3,
    company_id: 3,
    name: 'สำนักงานใหญ่ บริษัท ตัวอย่าง 2 (อโศก)',
    wifi_name: 'Office-C2-Asoke',
    wifi_ip: '203.0.113.20',
    latitude: 13.744105,
    longitude: 100.56341,
    radius_m: 120,
  },
]

const MOCK_LEAD_CANDIDATES = [
  { id: 101, company_id: 1, team_id: 4, employee_code: 'YES012', full_name: 'วิภา บุคคล (ตัวอย่าง)' },
  { id: 102, company_id: 1, team_id: 1, employee_code: 'YES104', full_name: 'กิตติ พัฒนา (ตัวอย่าง)' },
  { id: 103, company_id: 1, team_id: 2, employee_code: 'YES309', full_name: 'นภา ออกแบบ (ตัวอย่าง)' },
  { id: 104, company_id: 2, team_id: 3, employee_code: 'YES415', full_name: 'พิมพ์ การตลาด (ตัวอย่าง)' },
  { id: 201, company_id: 3, team_id: null, employee_code: 'YES700', full_name: 'สุรชัย บริหาร (ตัวอย่าง)' },
  { id: 202, company_id: 3, team_id: 5, employee_code: 'YES701', full_name: 'ปิยะ ระบบ (ตัวอย่าง)' },
  { id: 203, company_id: 3, team_id: 5, employee_code: 'YES742', full_name: 'อรอนงค์ ประสานงาน (ตัวอย่าง)' },
]

let mockTeams = [
  { id: 1, company_id: 1, name: 'ทีม Dev', lead_employee_id: 102, members_count: 12 },
  { id: 2, company_id: 1, name: 'ทีม Design', lead_employee_id: 103, members_count: 8 },
  { id: 3, company_id: 2, name: 'ทีม Marketing', lead_employee_id: 104, members_count: 7 },
  { id: 4, company_id: 1, name: 'ทีม HR & Admin', lead_employee_id: 101, members_count: 5 },
  { id: 5, company_id: 3, name: 'ทีม Dev (บริษัท 2)', lead_employee_id: 202, members_count: 10 },
  { id: 6, company_id: 3, name: 'ทีม QA (ยังไม่เปิดรับ)', lead_employee_id: null, members_count: 0 },
]

let mockPositions = [
  { id: 1, company_id: 1, name: 'Tech Lead', employees_count: 2 },
  { id: 2, company_id: 1, name: 'Full-Stack Developer', employees_count: 7 },
  { id: 3, company_id: 1, name: 'Frontend Developer', employees_count: 3 },
  { id: 4, company_id: 1, name: 'UX/UI Designer', employees_count: 5 },
  { id: 5, company_id: 1, name: 'HR Manager', employees_count: 1 },
  { id: 6, company_id: 1, name: 'Product Owner (ยังไม่ใช้งาน)', employees_count: 0 },
  { id: 7, company_id: 3, name: 'Backend Lead', employees_count: 2 },
  { id: 8, company_id: 3, name: 'QA Engineer', employees_count: 4 },
]

function delay(ms = 140) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getCompanyLabel(companyId) {
  const found = mockCompanies.find((c) => c.id === Number(companyId))
  return found ? `${found.name} — ${found.branch}` : '-'
}

function hydrateTeam(team) {
  const lead = MOCK_LEAD_CANDIDATES.find((c) => c.id === team.lead_employee_id)
  return {
    ...team,
    company_label: getCompanyLabel(team.company_id),
    lead_name: lead ? `${lead.employee_code} ${lead.full_name}` : null,
  }
}

// IP หรือชื่อโดเมน (22 ธ.ค. 2569) กฎเดียวกับ Backend (WifiAddressMatcher::isValidAddress)
// ชื่อต้องมีจุดและส่วนท้ายมีตัวอักษร ค่าที่มีแต่ตัวเลขกับจุดต้องเป็น IPv4 ที่ถูกต้อง · ยาวไม่เกิน 45 ตัวอักษรตามคอลัมน์
function isValidIpOrHost(value) {
  const trimmed = String(value || '').trim()
  if (trimmed.length > 45) return false
  const ipv4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/
  if (ipv4.test(trimmed) || trimmed.includes(':')) return true
  const labels = trimmed.toLowerCase().replace(/\.$/, '').split('.')
  if (labels.length < 2) return false
  const labelOk = labels.every((l) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l))
  return labelOk && /[a-z]/.test(labels[labels.length - 1])
}

// ================= Companies / Branches (COMPANY) =================

// อีเมลบริษัทไม่บังคับกรอก (18 ธ.ค. 2569) · Backend ตรวจด้วยกฎ email ของ Laravel ส่วนนี้ใช้เฉพาะโหมดข้อมูลจำลอง
const MOCK_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function listCompanies() {
  if (isDevMockEnabled) {
    await delay()
    return { data: mockCompanies.map((c) => ({ ...c })) }
  }
  return api.get('/v1/companies')
}

export async function createCompany(payload) {
  if (isDevMockEnabled) {
    await delay()
    const errors = {}
    if (!payload.name?.trim()) errors.name = ['กรุณาระบุชื่อบริษัท']
    if (!payload.branch?.trim()) errors.branch = ['กรุณาระบุชื่อสาขา']
    if (!payload.phone?.trim()) errors.phone = ['กรุณาระบุเบอร์ติดต่อที่ทำงาน']
    if (!payload.address?.trim()) errors.address = ['กรุณาระบุที่อยู่บริษัทหรือสาขา']
    if (payload.email && !MOCK_EMAIL_PATTERN.test(payload.email.trim())) errors.email = ['รูปแบบอีเมลบริษัทไม่ถูกต้อง']
    if (Object.keys(errors).length > 0) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'กรุณากรอกข้อมูลบริษัทและสาขาให้ครบถ้วน',
        errors,
      })
    }

    const created = {
      id: nextCompanyId++,
      name: payload.name.trim(),
      branch: payload.branch.trim(),
      address: payload.address.trim(),
      phone: payload.phone.trim(),
      email: payload.email?.trim() || null,
      ...emailThemePayload(payload),
      logo_url: payload.logo ? URL.createObjectURL(payload.logo) : null,
      employees_count: 0,
    }
    mockCompanies = [...mockCompanies, created]
    return { data: { ...created }, message: 'เพิ่มข้อมูลบริษัทและสาขาเรียบร้อยแล้ว' }
  }
  if (payload.logo instanceof File) {
    const fd = new FormData()
    fd.append('name', payload.name.trim())
    fd.append('branch', payload.branch.trim())
    fd.append('phone', payload.phone.trim())
    fd.append('address', payload.address.trim())
    if (payload.email?.trim()) fd.append('email', payload.email.trim())
    for (const [key, value] of Object.entries(emailThemePayload(payload))) if (value) fd.append(key, value)
    fd.append('logo', payload.logo)
    return api.post('/v1/companies', fd)
  }
  return api.post('/v1/companies', payload)
}

export async function updateCompany(id, payload) {
  if (isDevMockEnabled) {
    await delay()
    const errors = {}
    if (!payload.name?.trim()) errors.name = ['กรุณาระบุชื่อบริษัท']
    if (!payload.branch?.trim()) errors.branch = ['กรุณาระบุชื่อสาขา']
    if (!payload.phone?.trim()) errors.phone = ['กรุณาระบุเบอร์ติดต่อที่ทำงาน']
    if (!payload.address?.trim()) errors.address = ['กรุณาระบุที่อยู่บริษัทหรือสาขา']
    if (payload.email && !MOCK_EMAIL_PATTERN.test(payload.email.trim())) errors.email = ['รูปแบบอีเมลบริษัทไม่ถูกต้อง']
    if (Object.keys(errors).length > 0) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'กรุณากรอกข้อมูลบริษัทและสาขาให้ครบถ้วน',
        errors,
      })
    }

    const exists = mockCompanies.find((c) => c.id === Number(id))
    if (!exists) {
      throw new ApiError({ status: 404, code: 'COMPANY_NOT_FOUND', message: 'ไม่พบข้อมูลบริษัทหรือสาขา' })
    }
    const updated = {
      ...exists,
      name: payload.name.trim(),
      branch: payload.branch.trim(),
      address: payload.address.trim(),
      phone: payload.phone.trim(),
      email: payload.email?.trim() || null,
      ...emailThemePayload(payload),
      logo_url: payload.remove_logo
        ? null
        : payload.logo
          ? URL.createObjectURL(payload.logo)
          : (exists.logo_url ?? null),
    }
    mockCompanies = mockCompanies.map((c) => (c.id === Number(id) ? updated : c))
    return { data: { ...updated }, message: 'แก้ไขข้อมูลบริษัทและสาขาเรียบร้อยแล้ว' }
  }
  if (payload.logo instanceof File) {
    const fd = new FormData()
    fd.append('_method', 'PUT')
    fd.append('name', payload.name.trim())
    fd.append('branch', payload.branch.trim())
    fd.append('phone', payload.phone.trim())
    fd.append('address', payload.address.trim())
    // ส่งค่าว่างไปด้วยเพื่อล้างค่าเดิม เพราะ Backend ถือว่าช่องที่ไม่ส่งมาคือคงค่าเดิม
    fd.append('email', payload.email?.trim() ?? '')
    for (const [key, value] of Object.entries(emailThemePayload(payload))) fd.append(key, value ?? '')
    fd.append('logo', payload.logo)
    return api.post(`/v1/companies/${id}`, fd)
  }
  return api.put(`/v1/companies/${id}`, payload)
}

export async function deleteCompany(id) {
  if (isDevMockEnabled) {
    await delay()
    const target = mockCompanies.find((c) => c.id === Number(id))
    if (!target) {
      throw new ApiError({ status: 404, code: 'COMPANY_NOT_FOUND', message: 'ไม่พบข้อมูลบริษัทหรือสาขา' })
    }
    if (target.employees_count > 0) {
      throw new ApiError({
        status: 409,
        code: 'COMPANY_IN_USE',
        message: 'ไม่สามารถลบสาขานี้ได้ เนื่องจากยังมีพนักงานอ้างอิงอยู่',
      })
    }
    mockCompanies = mockCompanies.filter((c) => c.id !== Number(id))
    return { message: 'ลบข้อมูลสาขาเรียบร้อยแล้ว' }
  }
  return api.delete(`/v1/companies/${id}`)
}

// ================= Check-in Locations (OFFICE_LOCATION) =================

export async function listOfficeLocations() {
  if (isDevMockEnabled) {
    await delay()
    return {
      data: mockLocations.map((loc) => ({
        ...loc,
        company_label: getCompanyLabel(loc.company_id),
      })),
    }
  }
  return api.get('/v1/office-locations')
}

export async function createOfficeLocation(payload) {
  if (isDevMockEnabled) {
    await delay()
    const errors = validateLocationPayload(payload)
    if (Object.keys(errors).length > 0) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'กรุณาตรวจสอบข้อมูลจุด Check-in ให้ถูกต้อง',
        errors,
      })
    }
    const created = {
      id: nextLocationId++,
      company_id: Number(payload.company_id),
      name: payload.name.trim(),
      wifi_name: payload.wifi_name?.trim() || null,
      wifi_ip: payload.wifi_ip?.trim() || null,
      require_ip: payload.require_ip !== false,
      latitude: payload.latitude == null ? null : Number(payload.latitude),
      longitude: payload.longitude == null ? null : Number(payload.longitude),
      require_gps: payload.require_gps !== false,
      radius_m: Number(payload.radius_m),
    }
    mockLocations = [...mockLocations, created]
    return {
      data: { ...created, company_label: getCompanyLabel(created.company_id) },
      message: 'เพิ่มจุด Check-in เรียบร้อยแล้ว ค่าใหม่มีผลกับการลงเวลาครั้งถัดไปทันที',
    }
  }
  return api.post('/v1/office-locations', payload)
}

export async function updateOfficeLocation(id, payload) {
  if (isDevMockEnabled) {
    await delay()
    const errors = validateLocationPayload(payload)
    if (Object.keys(errors).length > 0) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'กรุณาตรวจสอบข้อมูลจุด Check-in ให้ถูกต้อง',
        errors,
      })
    }
    const exists = mockLocations.find((l) => l.id === Number(id))
    if (!exists) {
      throw new ApiError({ status: 404, code: 'LOCATION_NOT_FOUND', message: 'ไม่พบจุด Check-in ที่ต้องการแก้ไข' })
    }
    const updated = {
      ...exists,
      company_id: Number(payload.company_id),
      name: payload.name.trim(),
      wifi_name: payload.wifi_name?.trim() || null,
      wifi_ip: payload.wifi_ip?.trim() || null,
      require_ip: payload.require_ip !== false,
      latitude: payload.latitude == null ? null : Number(payload.latitude),
      longitude: payload.longitude == null ? null : Number(payload.longitude),
      require_gps: payload.require_gps !== false,
      radius_m: Number(payload.radius_m),
    }
    mockLocations = mockLocations.map((l) => (l.id === Number(id) ? updated : l))
    return {
      data: { ...updated, company_label: getCompanyLabel(updated.company_id) },
      message: 'บันทึกการแก้ไขจุด Check-in เรียบร้อยแล้ว ค่าใหม่มีผลกับการลงเวลาครั้งถัดไปทันที',
    }
  }
  return api.put(`/v1/office-locations/${id}`, payload)
}

export async function deleteOfficeLocation(id) {
  if (isDevMockEnabled) {
    await delay()
    mockLocations = mockLocations.filter((l) => l.id !== Number(id))
    return { message: 'ลบจุด Check-in เรียบร้อยแล้ว' }
  }
  return api.delete(`/v1/office-locations/${id}`)
}

function validateLocationPayload(payload) {
  const errors = {}
  if (!payload.company_id) errors.company_id = ['กรุณาเลือกบริษัท / สาขา']
  if (!payload.name?.trim()) errors.name = ['กรุณาระบุชื่อจุด Check-in']
  // สวิตช์ตรวจรายจุด (15 ธ.ค. 2569): ปิดข้อใด ช่องของข้อนั้นไม่บังคับ (ตรงกับ OfficeLocationRequest ของ Backend)
  const requireIp = payload.require_ip !== false
  const requireGps = payload.require_gps !== false
  if (!payload.wifi_ip?.trim()) {
    if (requireIp) errors.wifi_ip = ['กรุณาระบุ IP สาธารณะหรือชื่อโดเมนของ Wi-Fi บริษัท (หรือปิดการตรวจ IP ของจุดนี้)']
  } else if (!isValidIpOrHost(payload.wifi_ip)) {
    errors.wifi_ip = ['รูปแบบ IP หรือชื่อโดเมนไม่ถูกต้อง (เช่น 203.0.113.10 หรือ office.example.com)']
  }
  const lat = Number(payload.latitude)
  const lng = Number(payload.longitude)
  if (payload.latitude == null ? requireGps : Number.isNaN(lat) || lat < -90 || lat > 90) {
    errors.latitude = ['กรุณาระบุค่า Latitude ให้ถูกต้อง (-90 ถึง 90)']
  }
  if (payload.longitude == null ? requireGps : Number.isNaN(lng) || lng < -180 || lng > 180) {
    errors.longitude = ['กรุณาระบุค่า Longitude ให้ถูกต้อง (-180 ถึง 180)']
  }
  const radius = Number(payload.radius_m)
  if (!Number.isInteger(radius) || radius < 10 || radius > 5000) {
    errors.radius_m = ['กรุณาระบุรัศมีเป็นจำนวนเต็มระหว่าง 10 ถึง 5,000 เมตร']
  }
  return errors
}

// ================= Teams & Team Lead (TEAM) =================

export async function listTeams() {
  if (isDevMockEnabled) {
    await delay()
    return { data: mockTeams.map(hydrateTeam) }
  }
  return api.get('/v1/teams')
}

export async function listLeadCandidates(companyId) {
  if (isDevMockEnabled) {
    await delay(80)
    const list = companyId
      ? MOCK_LEAD_CANDIDATES.filter((c) => c.company_id === Number(companyId))
      : MOCK_LEAD_CANDIDATES
    return { data: list.map((c) => ({ ...c })) }
  }
  const query = companyId ? `?company_id=${companyId}` : ''
  return api.get(`/v1/organization/lead-candidates${query}`)
}

export async function createTeam(payload) {
  if (isDevMockEnabled) {
    await delay()
    const errors = {}
    if (!payload.company_id) errors.company_id = ['กรุณาเลือกบริษัท']
    if (!payload.name?.trim()) errors.name = ['กรุณาระบุชื่อทีม']
    if (Object.keys(errors).length > 0) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'กรุณากรอกข้อมูลทีมให้ครบถ้วน',
        errors,
      })
    }
    const created = {
      id: nextTeamId++,
      company_id: Number(payload.company_id),
      name: payload.name.trim(),
      lead_employee_id: payload.lead_employee_id ? Number(payload.lead_employee_id) : null,
      members_count: 0,
    }
    mockTeams = [...mockTeams, created]
    return { data: hydrateTeam(created), message: 'เพิ่มทีมใหม่เรียบร้อยแล้ว' }
  }
  return api.post('/v1/teams', payload)
}

export async function updateTeam(id, payload) {
  if (isDevMockEnabled) {
    await delay()
    const target = mockTeams.find((t) => t.id === Number(id))
    if (!target) {
      throw new ApiError({ status: 404, code: 'TEAM_NOT_FOUND', message: 'ไม่พบข้อมูลทีมที่ต้องการแก้ไข' })
    }
    const updated = {
      ...target,
      name: payload.name !== undefined ? payload.name.trim() : target.name,
      lead_employee_id:
        payload.lead_employee_id !== undefined
          ? payload.lead_employee_id
            ? Number(payload.lead_employee_id)
            : null
          : target.lead_employee_id,
    }
    mockTeams = mockTeams.map((t) => (t.id === Number(id) ? updated : t))
    return { data: hydrateTeam(updated), message: 'อัปเดตข้อมูลทีมและหัวหน้าทีมเรียบร้อยแล้ว' }
  }
  return api.put(`/v1/teams/${id}`, payload)
}

export async function deleteTeam(id) {
  if (isDevMockEnabled) {
    await delay()
    const target = mockTeams.find((t) => t.id === Number(id))
    if (!target) {
      throw new ApiError({ status: 404, code: 'TEAM_NOT_FOUND', message: 'ไม่พบข้อมูลทีม' })
    }
    if (target.members_count > 0) {
      throw new ApiError({
        status: 409,
        code: 'TEAM_IN_USE',
        message: 'ไม่สามารถลบทีมนี้ได้ เนื่องจากยังมีสมาชิกสังกัดอยู่',
      })
    }
    mockTeams = mockTeams.filter((t) => t.id !== Number(id))
    return { message: 'ลบทีมเรียบร้อยแล้ว' }
  }
  return api.delete(`/v1/teams/${id}`)
}

// ================= Positions (POSITION) =================

export async function listPositions() {
  if (isDevMockEnabled) {
    await delay()
    return {
      data: mockPositions.map((pos) => ({
        ...pos,
        company_label: getCompanyLabel(pos.company_id),
      })),
    }
  }
  return api.get('/v1/positions')
}

export async function createPosition(payload) {
  if (isDevMockEnabled) {
    await delay()
    const errors = {}
    if (!payload.company_id) errors.company_id = ['กรุณาเลือกบริษัท']
    if (!payload.name?.trim()) errors.name = ['กรุณาระบุชื่อตำแหน่งงาน']
    const duplicate = mockPositions.some(
      (p) =>
        p.company_id === Number(payload.company_id) &&
        p.name.toLowerCase() === (payload.name || '').trim().toLowerCase(),
    )
    if (duplicate) {
      errors.name = ['ชื่อตำแหน่งงานนี้มีอยู่แล้วในบริษัทเดียวกัน']
    }
    if (Object.keys(errors).length > 0) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'ไม่สามารถบันทึกตำแหน่งงานได้ กรุณาตรวจสอบข้อมูล',
        errors,
      })
    }
    const created = {
      id: nextPositionId++,
      company_id: Number(payload.company_id),
      name: payload.name.trim(),
      employees_count: 0,
    }
    mockPositions = [...mockPositions, created]
    return {
      data: { ...created, company_label: getCompanyLabel(created.company_id) },
      message: 'เพิ่มตำแหน่งงานเรียบร้อยแล้ว',
    }
  }
  return api.post('/v1/positions', payload)
}

export async function updatePosition(id, payload) {
  if (isDevMockEnabled) {
    await delay()
    const target = mockPositions.find((p) => p.id === Number(id))
    if (!target) {
      throw new ApiError({ status: 404, code: 'POSITION_NOT_FOUND', message: 'ไม่พบตำแหน่งงานที่ต้องการแก้ไข' })
    }
    const errors = {}
    if (!payload.name?.trim()) errors.name = ['กรุณาระบุชื่อตำแหน่งงาน']
    const nextCompanyId = payload.company_id ? Number(payload.company_id) : target.company_id
    const duplicate = mockPositions.some(
      (p) =>
        p.id !== Number(id) &&
        p.company_id === nextCompanyId &&
        p.name.toLowerCase() === (payload.name || '').trim().toLowerCase(),
    )
    if (duplicate) {
      errors.name = ['ชื่อตำแหน่งงานนี้มีอยู่แล้วในบริษัทเดียวกัน']
    }
    if (Object.keys(errors).length > 0) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'ไม่สามารถแก้ไขตำแหน่งงานได้ กรุณาตรวจสอบข้อมูล',
        errors,
      })
    }
    const updated = { ...target, company_id: nextCompanyId, name: payload.name.trim() }
    mockPositions = mockPositions.map((p) => (p.id === Number(id) ? updated : p))
    return {
      data: { ...updated, company_label: getCompanyLabel(updated.company_id) },
      message: 'แก้ไขตำแหน่งงานเรียบร้อยแล้ว',
    }
  }
  return api.put(`/v1/positions/${id}`, payload)
}

export async function deletePosition(id) {
  if (isDevMockEnabled) {
    await delay()
    const target = mockPositions.find((p) => p.id === Number(id))
    if (!target) {
      throw new ApiError({ status: 404, code: 'POSITION_NOT_FOUND', message: 'ไม่พบตำแหน่งงาน' })
    }
    if (target.employees_count > 0) {
      throw new ApiError({
        status: 409,
        code: 'POSITION_IN_USE',
        message: 'ไม่สามารถลบตำแหน่งงานนี้ได้ เนื่องจากยังมีพนักงานใช้งานอยู่',
      })
    }
    mockPositions = mockPositions.filter((p) => p.id !== Number(id))
    return { message: 'ลบตำแหน่งงานเรียบร้อยแล้ว' }
  }
  return api.delete(`/v1/positions/${id}`)
}
