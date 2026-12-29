import { isDevMockEnabled } from './auth.js'
import { api, ApiError } from './client.js'

// ================= Error Code Mapping (ADR-0004: ตรวจจาก error.code เท่านั้น) =================

const SETTINGS_ERROR_MESSAGES = {
  FORBIDDEN: 'บัญชีของท่านไม่มีสิทธิ์เข้าถึงส่วนนี้ (สงวนสิทธิ์เฉพาะ Super admin)',
  FORBIDDEN_ROLE: 'บัญชีของท่านไม่มีสิทธิ์เข้าถึงส่วนนี้ (สงวนสิทธิ์เฉพาะ Super admin)',
  UNAUTHENTICATED: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
  ACCOUNT_DISABLED: 'บัญชีนี้ถูกปิดการใช้งาน กรุณาติดต่อฝ่ายบุคคล',
  VALIDATION_FAILED: 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบช่องที่มีข้อความแจ้งเตือน',
  VALIDATION_ERROR: 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบช่องที่มีข้อความแจ้งเตือน',
  LEAVE_TYPE_DUPLICATE: 'มีชื่อประเภทการลานี้อยู่ในระบบแล้ว กรุณาระบุชื่ออื่น',
  LEAVE_TYPE_IN_USE: 'ไม่สามารถลบประเภทการลานี้ได้ เนื่องจากมีใบลาที่อ้างอิงใช้งานอยู่ในระบบ',
  NOT_FOUND: 'ไม่พบข้อมูลที่ต้องการ กรุณารีเฟรชหน้าจอแล้วลองใหม่อีกครั้ง',
  CSRF_TOKEN_MISMATCH: 'หน้าเว็บหมดอายุ กรุณารีเฟรชหน้าจอแล้วลองใหม่อีกครั้ง',
  TOO_MANY_REQUESTS: 'มีการเรียกใช้งานถี่เกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง',
  BACKEND_UNAVAILABLE: 'ระบบหลังบ้านไม่สามารถติดต่อได้ชั่วคราว กรุณาลองใหม่อีกครั้ง',
  NETWORK_ERROR: 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง',
}

export function getSettingsErrorMessage(error) {
  const code = typeof error === 'object' && error !== null ? error.code : null
  if (code && SETTINGS_ERROR_MESSAGES[code]) {
    return SETTINGS_ERROR_MESSAGES[code]
  }
  return 'ระบบไม่สามารถดำเนินการได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง'
}

export function normalizeSettingsError(error) {
  const code = typeof error === 'object' && error !== null ? error.code || 'UNKNOWN_ERROR' : 'UNKNOWN_ERROR'
  const status = typeof error === 'object' && error !== null ? error.status ?? 0 : 0
  const errors = typeof error === 'object' && error !== null && error.errors ? error.errors : {}
  return {
    code,
    status,
    message: getSettingsErrorMessage({ code }),
    errors,
  }
}

// ================= Dev Mock Store (เฉพาะ DEV && VITE_USE_DEV_MOCK=true ในหน่วยความจำเท่านั้น) =================

const MOCK_TARGET_TABLES = [
  'USER_ACCOUNT',
  'ROLE_PERMISSION',
  'EMPLOYEE',
  'ATTENDANCE',
  'LEAVE_QUOTA',
  'LEAVE_TYPE',
  'PROBATION',
  'ASSET',
  'OFFICE_LOCATION',
  'SYSTEM_SETTING',
  'REPORT_ISSUE',
]

const MOCK_COMPANY_NAMES = {
  1: 'บริษัท ตัวอย่าง 1 จำกัด — สำนักงานใหญ่ (สุขุมวิท)',
  2: 'บริษัท ตัวอย่าง 1 จำกัด — สาขารัชดา',
  3: 'บริษัท ตัวอย่าง 2 จำกัด — สำนักงานใหญ่ (อโศก)',
}

let mockAuditSeq = 1030
let mockAuditMinuteTick = 20

function nextMockTimestamp() {
  mockAuditMinuteTick += 1
  const hour = 10 + Math.floor(mockAuditMinuteTick / 60)
  const minute = mockAuditMinuteTick % 60
  const hh = String(hour).padStart(2, '0')
  const mm = String(minute).padStart(2, '0')
  return `2026-04-17T${hh}:${mm}:00+07:00`
}

let mockSystemSettingsByCompany = {
  1: {
    company_id: 1,
    work_start: '09:30',
    work_end: '18:30',
    checkin_open_time: '08:00',
    half_day_split: '13:00',
    late_threshold: '09:40',
    late_count_limit: 3,
    reminder_minutes: 15,
    approval_deadline_days: 3,
    carry_over_until: '03-31',
    updated_at: '2026-04-17T09:00:00+07:00',
  },
  2: {
    company_id: 2,
    work_start: '09:30',
    work_end: '18:30',
    checkin_open_time: '08:00',
    half_day_split: '13:00',
    late_threshold: '09:40',
    late_count_limit: 3,
    reminder_minutes: 15,
    approval_deadline_days: 3,
    carry_over_until: '03-31',
    updated_at: '2026-04-15T14:30:00+07:00',
  },
  3: {
    company_id: 3,
    work_start: '09:00',
    work_end: '18:00',
    checkin_open_time: '07:30',
    half_day_split: '12:30',
    late_threshold: '09:15',
    late_count_limit: 3,
    reminder_minutes: 10,
    approval_deadline_days: 5,
    carry_over_until: '',
    updated_at: '2026-04-16T11:20:00+07:00',
  },
}

let nextLeaveTypeId = 5

let mockLeaveTypes = [
  {
    id: 1,
    name: 'ลาพักร้อน',
    default_days: 6,
    team_overlap_ok: false,
    cert_required_days: 0,
    probation_exempt: false,
    counts_holidays: false,
    in_use: true,
  },
  {
    id: 2,
    name: 'ลากิจ',
    default_days: 3,
    team_overlap_ok: true,
    cert_required_days: 0,
    probation_exempt: false,
    counts_holidays: false,
    in_use: true,
  },
  {
    id: 3,
    name: 'ลาป่วย',
    default_days: 30,
    team_overlap_ok: true,
    cert_required_days: 3,
    probation_exempt: true,
    counts_holidays: false,
    in_use: true,
  },
  {
    id: 4,
    name: 'ลาคลอด',
    default_days: 120,
    team_overlap_ok: true,
    cert_required_days: 1,
    probation_exempt: true,
    counts_holidays: true,
    in_use: false,
  },
]

let mockAuditLogs = [
  {
    id: 1029,
    acted_at: '2026-04-17T10:15:30+07:00',
    actor: { id: 1, email: 'sa.demo@example.com' },
    company: { id: 1, name: 'บริษัท ตัวอย่าง 1 จำกัด' },
    action: 'update',
    target_table: 'SYSTEM_SETTING',
    target_id: 1,
    summary: 'late_threshold: 09:35 → 09:40',
    reason: 'ปรับเกณฑ์เวลาสายตามมติผู้บริหารประจำไตรมาส',
    old_values: { late_threshold: '09:35', late_count_limit: 3 },
    new_values: { late_threshold: '09:40', late_count_limit: 3 },
  },
  {
    id: 1028,
    acted_at: '2026-04-17T09:05:12+07:00',
    actor: { id: 3, email: 'hr.demo@example.com' },
    company: { id: 1, name: 'บริษัท ตัวอย่าง 1 จำกัด' },
    action: 'create',
    target_table: 'EMPLOYEE',
    target_id: 42,
    summary: 'เพิ่มข้อมูลพนักงานใหม่รหัส YES042',
    reason: 'รับพนักงานใหม่เข้าทีมพัฒนา',
    old_values: null,
    new_values: { employee_code: 'YES042', department: 'ทีม Dev', status: 'probation' },
  },
  {
    id: 1027,
    acted_at: '2026-04-16T16:40:00+07:00',
    actor: { id: 1, email: 'sa.demo@example.com' },
    company: { id: 3, name: 'บริษัท ตัวอย่าง 2 จำกัด' },
    action: 'update',
    target_table: 'OFFICE_LOCATION',
    target_id: 3,
    summary: 'radius_m: 100 → 120',
    reason: 'ขยายรัศมีจุดลงเวลาอาคารอโศก',
    old_values: { radius_m: 100, wifi_ip: '203.0.113.20' },
    new_values: { radius_m: 120, wifi_ip: '203.0.113.20' },
  },
  {
    id: 1026,
    acted_at: '2026-04-16T11:22:18+07:00',
    actor: { id: 2, email: 'admin.demo@example.com' },
    company: { id: 1, name: 'บริษัท ตัวอย่าง 1 จำกัด' },
    action: 'delete',
    target_table: 'USER_ACCOUNT',
    target_id: 7,
    summary: 'is_active: true → false',
    reason: 'ปิดบัญชีผู้ใช้งานเนื่องจากพนักงานลาออก',
    old_values: { is_active: true, email: 'resigned.demo@example.com' },
    new_values: null,
  },
  {
    id: 1025,
    acted_at: '2026-04-15T15:10:45+07:00',
    actor: { id: 1, email: 'sa.demo@example.com' },
    company: null,
    action: 'create',
    target_table: 'LEAVE_TYPE',
    target_id: 4,
    summary: 'เพิ่มประเภทการลา: ลาคลอด (120 วัน)',
    reason: 'ปรับปรุงประเภทการลาให้สอดคล้องกฎหมายแรงงาน',
    old_values: null,
    new_values: {
      name: 'ลาคลอด',
      default_days: 120,
      team_overlap_ok: true,
      cert_required_days: 1,
      probation_exempt: true,
      counts_holidays: true,
    },
  },
  {
    id: 1024,
    acted_at: '2026-04-15T10:00:05+07:00',
    actor: null,
    company: { id: 1, name: 'บริษัท ตัวอย่าง 1 จำกัด' },
    action: 'update',
    target_table: 'LEAVE_QUOTA',
    target_id: 18,
    summary: 'carry_over_days: 2 → 0',
    reason: 'ระบบตัดยอดวันพักร้อนยกมาอัตโนมัติตามกำหนด',
    old_values: { carry_over_days: 2, remaining_days: 8 },
    new_values: { carry_over_days: 0, remaining_days: 6 },
  },
  {
    id: 1023,
    acted_at: '2026-04-14T14:25:00+07:00',
    actor: { id: 1, email: 'sa.demo@example.com' },
    company: { id: 1, name: 'บริษัท ตัวอย่าง 1 จำกัด' },
    action: 'update',
    target_table: 'ROLE_PERMISSION',
    target_id: 4,
    summary: 'role: EMP → LEAD',
    reason: 'เลื่อนตำแหน่งเป็นหัวหน้าทีมพัฒนา',
    old_values: { role_code: 'EMP' },
    new_values: { role_code: 'LEAD' },
  },
  {
    id: 1022,
    acted_at: '2026-04-13T09:50:12+07:00',
    actor: { id: 3, email: 'hr.demo@example.com' },
    company: { id: 3, name: 'บริษัท ตัวอย่าง 2 จำกัด' },
    action: 'create',
    target_table: 'ASSET',
    target_id: 51,
    summary: 'ขึ้นทะเบียนอุปกรณ์โน้ตบุ๊ก NB-2026-051',
    reason: 'จัดซื้ออุปกรณ์สำหรับพนักงานใหม่',
    old_values: null,
    new_values: { asset_code: 'NB-2026-051', category: 'Laptop', status: 'available' },
  },
  {
    id: 1021,
    acted_at: '2026-04-12T17:05:00+07:00',
    actor: { id: 3, email: 'hr.demo@example.com' },
    company: { id: 1, name: 'บริษัท ตัวอย่าง 1 จำกัด' },
    action: 'update',
    target_table: 'PROBATION',
    target_id: 9,
    summary: 'result: pending → passed',
    reason: 'ผ่านการประเมินทดลองงานครบกำหนด',
    old_values: { status: 'pending' },
    new_values: { status: 'passed' },
  },
  {
    id: 1020,
    acted_at: '2026-04-11T13:30:00+07:00',
    actor: { id: 1, email: 'sa.demo@example.com' },
    company: { id: 1, name: 'บริษัท ตัวอย่าง 1 จำกัด' },
    action: 'delete',
    target_table: 'ASSET',
    target_id: 12,
    summary: 'ปลดระวางอุปกรณ์ชำรุด MON-2021-012',
    reason: 'อุปกรณ์ชำรุดไม่สามารถซ่อมแซมได้',
    old_values: { asset_code: 'MON-2021-012', status: 'maintenance' },
    new_values: null,
  },
]

function delay(ms = 140) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function appendMockAuditLog({ companyId = null, action, targetTable, targetId, summary, reason, oldValues, newValues }) {
  mockAuditSeq += 1
  const entry = {
    id: mockAuditSeq,
    acted_at: nextMockTimestamp(),
    actor: { id: 1, email: 'sa.demo@example.com' },
    company: companyId ? { id: Number(companyId), name: MOCK_COMPANY_NAMES[Number(companyId)] || `บริษัท #${companyId}` } : null,
    action,
    target_table: targetTable,
    target_id: targetId,
    summary,
    reason,
    old_values: oldValues,
    new_values: newValues,
  }
  mockAuditLogs = [entry, ...mockAuditLogs]
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/
const CARRY_OVER_PATTERN = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

function validateSystemSettingsPayload(payload) {
  const errors = {}
  if (!payload.company_id) errors.company_id = ['กรุณาเลือกบริษัท']

  const timeFields = [
    ['work_start', 'กรุณาระบุเวลาเข้างานรูปแบบ HH:mm'],
    ['late_threshold', 'กรุณาระบุเกณฑ์เวลาขาดครึ่งเช้ารูปแบบ HH:mm'],
    ['half_day_split', 'กรุณาระบุเวลาแบ่งครึ่งวันรูปแบบ HH:mm'],
    ['work_end', 'กรุณาระบุเวลาออกงานรูปแบบ HH:mm'],
  ]

  for (const [key, msg] of timeFields) {
    if (!TIME_PATTERN.test(String(payload[key] || ''))) {
      errors[key] = [msg]
    }
  }

  if (Object.keys(errors).length === 0) {
    if (payload.late_threshold < payload.work_start) {
      errors.late_threshold = ['เกณฑ์ขาดครึ่งเช้าต้องไม่ก่อนเวลาเข้างาน']
    }
    if (payload.late_threshold >= payload.half_day_split) {
      errors.half_day_split = ['เวลาแบ่งครึ่งวันต้องช้ากว่าเกณฑ์ขาดครึ่งเช้า']
    }
    if (payload.half_day_split >= payload.work_end) {
      errors.work_end = ['เวลาออกงานต้องช้ากว่าเวลาแบ่งครึ่งวัน']
    }
  }

  const lateCount = Number(payload.late_count_limit)
  if (!Number.isInteger(lateCount) || lateCount < 1) {
    errors.late_count_limit = ['กรุณาระบุจำนวนครั้งสายสะสมเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป']
  }

  const reminderMin = Number(payload.reminder_minutes)
  if (!Number.isInteger(reminderMin) || reminderMin < 0) {
    errors.reminder_minutes = ['กรุณาระบุนาทีแจ้งเตือนเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป']
  }

  const deadlineDays = Number(payload.approval_deadline_days)
  if (!Number.isInteger(deadlineDays) || deadlineDays < 1) {
    errors.approval_deadline_days = ['กรุณาระบุจำนวนวันกำหนดอนุมัติเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป']
  }

  const carryOver = String(payload.carry_over_until || '').trim()
  if (carryOver && !CARRY_OVER_PATTERN.test(carryOver)) {
    errors.carry_over_until = ['รูปแบบวันสิ้นสุดการยกยอดต้องเป็น MM-DD (เช่น 03-31)']
  }

  return errors
}

function validateLeaveTypePayload(payload, excludeId = null) {
  const errors = {}
  const trimmedName = String(payload.name || '').trim()
  if (!trimmedName) {
    errors.name = ['กรุณาระบุชื่อประเภทการลา']
  }

  if (payload.default_days !== null && payload.default_days !== undefined && payload.default_days !== '') {
    const defaultDays = Number(payload.default_days)
    if (!Number.isFinite(defaultDays) || defaultDays < 0 || defaultDays > 9999.5) {
      errors.default_days = ['กรุณาระบุวันลาที่ได้รับค่าจ้างตั้งแต่ 0 ขึ้นไป (ไม่เกิน 9,999.5 วัน) หรือเว้นว่างหากไม่จำกัด']
    }
  }

  const certDays = Number(payload.cert_required_days)
  if (!Number.isInteger(certDays) || certDays < 0) {
    errors.cert_required_days = ['กรุณาระบุจำนวนวันบังคับใบรับรองแพทย์เป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป']
  }

  if (Object.keys(errors).length > 0) {
    throw new ApiError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: SETTINGS_ERROR_MESSAGES.VALIDATION_FAILED,
      errors,
    })
  }

  const duplicate = mockLeaveTypes.some(
    (item) => item.id !== excludeId && item.name.toLowerCase() === trimmedName.toLowerCase(),
  )
  if (duplicate) {
    throw new ApiError({
      status: 409,
      code: 'LEAVE_TYPE_DUPLICATE',
      message: SETTINGS_ERROR_MESSAGES.LEAVE_TYPE_DUPLICATE,
      errors: { name: [SETTINGS_ERROR_MESSAGES.LEAVE_TYPE_DUPLICATE] },
    })
  }
}

function stripInternalLeaveTypeFields(item) {
  return {
    id: item.id,
    name: item.name,
    name_en: item.name_en ?? null,
    is_paid: item.is_paid ?? Number(item.default_days ?? 0) > 0,
    default_days: item.default_days,
    max_days: item.max_days === undefined ? item.default_days : item.max_days,
    team_overlap_ok: Boolean(item.team_overlap_ok),
    cert_required_days: item.cert_required_days,
    probation_exempt: Boolean(item.probation_exempt),
    counts_holidays: Boolean(item.counts_holidays),
    intern_only: Boolean(item.intern_only),
  }
}

// ================= API Functions: System Settings (SYSTEM_SETTING) =================

export async function getSystemSettings(companyId) {
  if (isDevMockEnabled) {
    await delay()
    const id = Number(companyId)
    const found = mockSystemSettingsByCompany[id] || {
      ...mockSystemSettingsByCompany[1],
      company_id: id,
    }
    return { data: { ...found } }
  }
  // Backend ส่งกติกาของทุกบริษัทในครั้งเดียว (GET /v1/system-settings) จึงเลือกบริษัทที่ต้องการที่นี่
  // บริษัทที่ยังไม่ตั้งค่ามี configured = false และค่าเป็น null · template = กติกาเริ่มต้นให้หน้าตั้งค่าเติมในช่องที่ว่าง
  // แยก template ออกจาก data เพราะหน้าพนักงานใช้ data เป็นค่าจริงของบริษัท
  const response = await api.get('/v1/system-settings')
  const found = (response?.data || []).find((item) => item.company_id === Number(companyId))
  if (!found) {
    throw new ApiError({ status: 404, code: 'NOT_FOUND', message: 'ไม่พบบริษัทที่เลือก' })
  }
  return { data: found, template: response?.meta?.template ?? {} }
}

export async function updateSystemSettings(payload) {
  if (isDevMockEnabled) {
    await delay()
    const errors = validateSystemSettingsPayload(payload)
    if (Object.keys(errors).length > 0) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_FAILED',
        message: SETTINGS_ERROR_MESSAGES.VALIDATION_FAILED,
        errors,
      })
    }

    const companyId = Number(payload.company_id)
    const previous = mockSystemSettingsByCompany[companyId] || null
    const updated = {
      company_id: companyId,
      work_start: payload.work_start,
      work_end: payload.work_end,
      checkin_open_time: payload.checkin_open_time,
      half_day_split: payload.half_day_split,
      late_threshold: payload.late_threshold,
      late_grace_seconds: payload.late_grace_seconds === '' || payload.late_grace_seconds == null ? previous?.late_grace_seconds ?? null : Number(payload.late_grace_seconds),
      late_count_limit: Number(payload.late_count_limit),
      reminder_minutes: Number(payload.reminder_minutes),
      wifi_alert_from: payload.wifi_alert_from,
      approval_deadline_days: Number(payload.approval_deadline_days),
      leave_hours_per_day: Number(payload.leave_hours_per_day || 8),
      upcoming_alert_days: Number(payload.upcoming_alert_days),
      internship_days: Number(payload.internship_days),
      internship_alert_days: Number(payload.internship_alert_days),
      performance_weight_on_time: Number(payload.performance_weight_on_time),
      performance_weight_presence: Number(payload.performance_weight_presence),
      performance_weight_punch: Number(payload.performance_weight_punch),
      performance_level_excellent: Number(payload.performance_level_excellent),
      performance_level_good: Number(payload.performance_level_good),
      carry_over_until: String(payload.carry_over_until || '').trim() || null,
      updated_at: nextMockTimestamp(),
    }
    mockSystemSettingsByCompany = {
      ...mockSystemSettingsByCompany,
      [companyId]: updated,
    }

    appendMockAuditLog({
      companyId,
      action: 'update',
      targetTable: 'SYSTEM_SETTING',
      targetId: companyId,
      summary: `อัปเดตกติกาบริษัท (เข้างาน ${updated.work_start}, สาย ${updated.late_threshold})`,
      reason: 'ปรับปรุงกติกาบริษัทผ่านหน้าตั้งค่าระบบ',
      oldValues: previous,
      newValues: updated,
    })

    return {
      data: { ...updated },
      message: 'บันทึกกติกาบริษัทเรียบร้อยแล้ว การเปลี่ยนแปลงมีผลกับการคำนวณครั้งถัดไปทันที',
    }
  }

  // PUT /v1/system-settings/{company_id} · ไม่ส่ง carry_over_until เพราะ Backend ยังไม่มีคอลัมน์นี้ (er-diagram.md หัวข้อ ก. รอทีมตัดสินใจ)
  return api.put(`/v1/system-settings/${Number(payload.company_id)}`, {
    work_start: payload.work_start,
    work_end: payload.work_end,
    checkin_open_time: payload.checkin_open_time,
    half_day_split: payload.half_day_split,
    late_threshold: payload.late_threshold,
    // ช่วงผ่อนผันก่อนนับสาย (22 ธ.ค. 2569) · ไม่ส่งเมื่อว่าง เพื่อให้ Backend คงค่าเดิม
    ...(payload.late_grace_seconds === '' || payload.late_grace_seconds == null ? {} : { late_grace_seconds: Number(payload.late_grace_seconds) }),
    late_count_limit: Number(payload.late_count_limit),
    reminder_minutes: Number(payload.reminder_minutes),
    // เวลาเริ่มแจ้งเตือน Wi-Fi ในหน้าลงเวลา (24 ธ.ค. 2569)
    wifi_alert_from: payload.wifi_alert_from,
    approval_deadline_days: Number(payload.approval_deadline_days),
    // Feature 5 · ชั่วโมงทำงานต่อวันสำหรับลารายชั่วโมง
    leave_hours_per_day: Number(payload.leave_hours_per_day),
    // Feature 8 · Backend บังคับส่งครบทุกค่า (SystemSettingRequest) ถ้าขาดจะได้ 422 ทั้งฟอร์ม
    pre_probation_days: Number(payload.pre_probation_days),
    pre_probation_alert_days: Number(payload.pre_probation_alert_days),
    probation_days: Number(payload.probation_days),
    probation_alert_days: Number(payload.probation_alert_days),
    // นักศึกษาฝึกงาน (21 ธ.ค. 2569) นับเป็นจำนวนวันแบบทดลองงาน · ไม่ส่งเมื่อว่าง เพื่อให้ Backend คงค่าเดิม
    ...(payload.internship_days
      ? { internship_days: Number(payload.internship_days), internship_alert_days: Number(payload.internship_alert_days) }
      : {}),
    // Feature 9 · แจ้งเตือนวันหยุดและวันเกิดที่ใกล้ถึงบนหน้าที่มีปฏิทิน (วัน)
    upcoming_alert_days: Number(payload.upcoming_alert_days),
    // Feature 13 · น้ำหนักและระดับคะแนน Performance ส่งเป็นตัวเลขครบทั้ง 5 ค่า
    performance_weight_on_time: Number(payload.performance_weight_on_time),
    performance_weight_presence: Number(payload.performance_weight_presence),
    performance_weight_punch: Number(payload.performance_weight_punch),
    performance_level_excellent: Number(payload.performance_level_excellent),
    performance_level_good: Number(payload.performance_level_good),
  })
}

// ================= API Functions: Approval Flows (APPROVAL_FLOW · ADR-0009) =================

const MOCK_APPROVAL_FLOW_DEFAULTS = {
  leave: [['SA']],
  intern_leave: [['LEAD'], ['HR', 'ADMIN', 'SA']],
  time_correction: [['LEAD'], ['HR', 'ADMIN'], ['SA']],
  early_leave: [['HR', 'ADMIN', 'SA']],
  asset: [['HR', 'ADMIN', 'SA']],
  resignation: [['SA']],
}

let mockApprovalFlows = { ...MOCK_APPROVAL_FLOW_DEFAULTS }

/** ลำดับขั้นอนุมัติของคำขอทุกประเภท { type: [[role, ...], ...] } ใช้ชุดเดียวกันทุกบริษัท (เฉพาะ Super admin) */
export async function getApprovalFlows() {
  if (isDevMockEnabled) {
    await delay()
    return { data: { ...mockApprovalFlows } }
  }
  return api.get('/v1/approval-flows')
}

/** ส่งเฉพาะประเภทที่แก้ · มีผลกับคำขอที่รออยู่ทันที */
export async function updateApprovalFlows(flows) {
  if (isDevMockEnabled) {
    await delay()
    mockApprovalFlows = { ...mockApprovalFlows, ...flows }
    return { data: { ...mockApprovalFlows }, message: 'บันทึกลำดับขั้นอนุมัติเรียบร้อยแล้ว' }
  }
  return api.put('/v1/approval-flows', { flows })
}

/** คืนค่าเริ่มต้นทุกประเภท (ค่าเริ่มต้นอยู่ที่ Backend) · มีผลกับคำขอที่รออยู่ทันที */
export async function resetApprovalFlows() {
  if (isDevMockEnabled) {
    await delay()
    mockApprovalFlows = { ...MOCK_APPROVAL_FLOW_DEFAULTS }
    return { data: { ...mockApprovalFlows }, message: 'คืนค่าเริ่มต้นลำดับขั้นอนุมัติเรียบร้อยแล้ว' }
  }
  return api.post('/v1/approval-flows/reset')
}

// ================= API Functions: Leave Types (LEAVE_TYPE — โครงสร้าง ER ล่าสุด) =================

// scope 'all' (HR ขึ้นไป) ได้ทุกประเภท · ค่าเริ่มต้นได้เฉพาะประเภทที่ใช้กับผู้ใช้ได้ (ลาคลอดเฉพาะพนักงานหญิง)
export async function listLeaveTypes({ scope } = {}) {
  if (isDevMockEnabled) {
    await delay()
    return { data: mockLeaveTypes.map(stripInternalLeaveTypeFields) }
  }
  // Backend ใช้ null แทน 0 สำหรับ "ไม่ต้องแนบใบรับรองแพทย์" แปลงเป็น 0 ตามที่หน้าจอใช้
  const response = await api.get(scope ? `/v1/leave-types?scope=${encodeURIComponent(scope)}` : '/v1/leave-types')
  return {
    ...response,
    data: (response?.data || []).map((row) => ({ ...row, cert_required_days: row.cert_required_days ?? 0 })),
  }
}

export async function createLeaveType(payload) {
  if (isDevMockEnabled) {
    await delay()
    validateLeaveTypePayload(payload)
    const created = {
      id: nextLeaveTypeId++,
      name: payload.name.trim(),
      name_en: payload.name_en ? String(payload.name_en).trim() : null,
      is_paid: payload.is_paid ?? (payload.default_days === null || Number(payload.default_days) > 0),
      default_days:
        payload.default_days === null || payload.default_days === undefined || payload.default_days === ''
          ? null
          : Number(payload.default_days),
      max_days: payload.max_days === null || payload.max_days === undefined ? null : Number(payload.max_days),
      team_overlap_ok: Boolean(payload.team_overlap_ok),
      cert_required_days: Number(payload.cert_required_days || 0),
      probation_exempt: Boolean(payload.probation_exempt),
      counts_holidays: Boolean(payload.counts_holidays),
      intern_only: Boolean(payload.intern_only),
      in_use: false,
    }
    mockLeaveTypes = [...mockLeaveTypes, created]
    const clean = stripInternalLeaveTypeFields(created)

    appendMockAuditLog({
      companyId: null,
      action: 'create',
      targetTable: 'LEAVE_TYPE',
      targetId: clean.id,
      summary: `เพิ่มประเภทการลา: ${clean.name} (${clean.default_days} วัน/ปี)`,
      reason: 'เพิ่มประเภทการลาใหม่ในหน้าตั้งค่าระบบ',
      oldValues: null,
      newValues: clean,
    })

    return { data: clean, message: 'บันทึกข้อมูลประเภทการลาเรียบร้อยแล้ว' }
  }

  return api.post('/v1/leave-types', {
    name: payload.name.trim(),
    ...(payload.name_en ? { name_en: String(payload.name_en).trim() } : { name_en: null }),
    is_paid: payload.is_paid ?? (payload.default_days === null || Number(payload.default_days) > 0),
    default_days:
      payload.default_days === null || payload.default_days === undefined || payload.default_days === ''
        ? null
        : Number(payload.default_days),
    // วันลาสูงสุดรวมไม่รับค่าจ้าง · null = ไม่จำกัด
    max_days: payload.max_days === null || payload.max_days === undefined ? null : Number(payload.max_days),
    team_overlap_ok: Boolean(payload.team_overlap_ok),
    cert_required_days: Number(payload.cert_required_days) > 0 ? Number(payload.cert_required_days) : null,
    probation_exempt: Boolean(payload.probation_exempt),
    counts_holidays: Boolean(payload.counts_holidays),
    // เฉพาะนักศึกษาฝึกงาน (22 ธ.ค. 2569): Intern ยื่นได้เฉพาะประเภทนี้ และพนักงานอื่นยื่นไม่ได้
    intern_only: Boolean(payload.intern_only),
  })
}

export async function updateLeaveType(id, payload) {
  if (isDevMockEnabled) {
    await delay()
    const numId = Number(id)
    const target = mockLeaveTypes.find((item) => item.id === numId)
    if (!target) {
      throw new ApiError({
        status: 404,
        code: 'NOT_FOUND',
        message: SETTINGS_ERROR_MESSAGES.NOT_FOUND,
      })
    }
    validateLeaveTypePayload(payload, numId)
    const previous = stripInternalLeaveTypeFields(target)
    const updated = {
      ...target,
      name: payload.name.trim(),
      name_en: payload.name_en ? String(payload.name_en).trim() : null,
      is_paid: payload.is_paid ?? (payload.default_days === null || Number(payload.default_days) > 0),
      default_days:
        payload.default_days === null || payload.default_days === undefined || payload.default_days === ''
          ? null
          : Number(payload.default_days),
      max_days: payload.max_days === null || payload.max_days === undefined ? null : Number(payload.max_days),
      team_overlap_ok: Boolean(payload.team_overlap_ok),
      cert_required_days: Number(payload.cert_required_days || 0),
      probation_exempt: Boolean(payload.probation_exempt),
      counts_holidays: Boolean(payload.counts_holidays),
      intern_only: Boolean(payload.intern_only),
    }
    mockLeaveTypes = mockLeaveTypes.map((item) => (item.id === numId ? updated : item))
    const clean = stripInternalLeaveTypeFields(updated)

    appendMockAuditLog({
      companyId: null,
      action: 'update',
      targetTable: 'LEAVE_TYPE',
      targetId: clean.id,
      summary: `แก้ไขประเภทการลา: ${clean.name}`,
      reason: 'ปรับปรุงกติกาประเภทการลาในหน้าตั้งค่าระบบ',
      oldValues: previous,
      newValues: clean,
    })

    return { data: clean, message: 'บันทึกข้อมูลประเภทการลาเรียบร้อยแล้ว' }
  }

  return api.put(`/v1/leave-types/${id}`, {
    name: payload.name.trim(),
    ...(payload.name_en ? { name_en: String(payload.name_en).trim() } : { name_en: null }),
    is_paid: payload.is_paid ?? (payload.default_days === null || Number(payload.default_days) > 0),
    default_days:
      payload.default_days === null || payload.default_days === undefined || payload.default_days === ''
        ? null
        : Number(payload.default_days),
    // วันลาสูงสุดรวมไม่รับค่าจ้าง · null = ไม่จำกัด
    max_days: payload.max_days === null || payload.max_days === undefined ? null : Number(payload.max_days),
    team_overlap_ok: Boolean(payload.team_overlap_ok),
    cert_required_days: Number(payload.cert_required_days) > 0 ? Number(payload.cert_required_days) : null,
    probation_exempt: Boolean(payload.probation_exempt),
    counts_holidays: Boolean(payload.counts_holidays),
    // เฉพาะนักศึกษาฝึกงาน (22 ธ.ค. 2569): Intern ยื่นได้เฉพาะประเภทนี้ และพนักงานอื่นยื่นไม่ได้
    intern_only: Boolean(payload.intern_only),
  })
}

export async function deleteLeaveType(id) {
  if (isDevMockEnabled) {
    await delay()
    const numId = Number(id)
    const target = mockLeaveTypes.find((item) => item.id === numId)
    if (!target) {
      throw new ApiError({
        status: 404,
        code: 'NOT_FOUND',
        message: SETTINGS_ERROR_MESSAGES.NOT_FOUND,
      })
    }
    if (target.in_use) {
      throw new ApiError({
        status: 409,
        code: 'LEAVE_TYPE_IN_USE',
        message: SETTINGS_ERROR_MESSAGES.LEAVE_TYPE_IN_USE,
      })
    }
    const previous = stripInternalLeaveTypeFields(target)
    mockLeaveTypes = mockLeaveTypes.filter((item) => item.id !== numId)

    appendMockAuditLog({
      companyId: null,
      action: 'delete',
      targetTable: 'LEAVE_TYPE',
      targetId: numId,
      summary: `ลบประเภทการลา: ${previous.name}`,
      reason: 'ลบประเภทการลาที่ไม่ได้ใช้งานออกจากระบบ',
      oldValues: previous,
      newValues: null,
    })

    return { message: 'ลบประเภทการลาเรียบร้อยแล้ว' }
  }

  // ลบได้เฉพาะประเภทที่ยังไม่มีใบลาอ้างถึง · มีใบลาแล้ว Backend ตอบ 409 LEAVE_TYPE_IN_USE
  return api.delete(`/v1/leave-types/${id}`)
}

// ================= API Functions: Audit Logs (Verified Backend: GET /api/v1/audit-logs) =================

export async function listAuditLogs({
  from = '',
  to = '',
  target_table = '',
  action = '',
  search = '',
  page = 1,
} = {}) {
  if (isDevMockEnabled) {
    await delay()
    if (from && to && to < from) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_FAILED',
        message: SETTINGS_ERROR_MESSAGES.VALIDATION_FAILED,
        errors: { to: ['วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น'] },
      })
    }

    let filtered = [...mockAuditLogs]

    if (from) {
      filtered = filtered.filter((item) => String(item.acted_at || '').slice(0, 10) >= from)
    }
    if (to) {
      filtered = filtered.filter((item) => String(item.acted_at || '').slice(0, 10) <= to)
    }
    if (target_table) {
      filtered = filtered.filter((item) => item.target_table === target_table)
    }
    if (action) {
      filtered = filtered.filter((item) => item.action === action)
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      filtered = filtered.filter((item) => {
        const hay = [
          item.actor?.email || 'ระบบอัตโนมัติ',
          item.company?.name || 'ทั้งระบบ',
          item.target_table || '',
          String(item.target_id ?? ''),
          item.summary || '',
          item.reason || '',
        ]
          .join(' ')
          .toLowerCase()
        return hay.includes(q)
      })
    }

    const perPage = 50
    const total = filtered.length
    const lastPage = Math.max(1, Math.ceil(total / perPage))
    const currentPage = Math.min(Math.max(1, Number(page) || 1), lastPage)
    const startIndex = (currentPage - 1) * perPage
    const pageData = filtered.slice(startIndex, startIndex + perPage)

    return {
      data: pageData,
      meta: {
        current_page: currentPage,
        from: total > 0 ? startIndex + 1 : null,
        last_page: lastPage,
        per_page: perPage,
        to: total > 0 ? startIndex + pageData.length : null,
        total,
      },
      filters: {
        target_tables: [...MOCK_TARGET_TABLES],
      },
    }
  }

  const params = new URLSearchParams()
  if (from) params.set('from', from)
  if (to) params.set('to', to)
  if (target_table) params.set('target_table', target_table)
  if (action) params.set('action', action)
  if (search.trim()) params.set('search', search.trim())
  if (page && Number(page) > 1) params.set('page', String(page))
  const qs = params.toString()
  return api.get(`/v1/audit-logs${qs ? `?${qs}` : ''}`)
}
