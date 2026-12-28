import { isDevMockEnabled } from './auth.js'
import { getMyCalendarEvents } from './calendar.js'
import { api, ApiError } from './client.js'

// ================= Error Code Mapping (ADR-0004: ตรวจจาก error.code เท่านั้น) =================

const LEAVE_ERROR_MESSAGES = {
  LEAVE_QUOTA_EXCEEDED: 'วันลาคงเหลือไม่เพียงพอสำหรับช่วงวันที่ที่ท่านเลือก',
  LEAVE_TEAM_OVERLAP: 'มีเพื่อนร่วมทีมลาในช่วงวันที่ดังกล่าวแล้ว และประเภทการลานี้ไม่อนุญาตให้ลาซ้อนในทีม',
  MEDICAL_CERT_REQUIRED: 'ประเภทการลาและจำนวนวันที่เลือกจำเป็นต้องแนบไฟล์ใบรับรองแพทย์',
  LEAVE_REASON_EDIT_LIMIT_EXCEEDED: 'ท่านใช้สิทธิ์แก้ไขเหตุผลการลาครบตามจำนวนครั้งที่บริษัทกำหนดแล้ว',
  LEAVE_DATE_INVALID: 'ช่วงวันที่ลาไม่ถูกต้อง กรุณาตรวจสอบวันที่เริ่มลาและวันที่สิ้นสุด',
  LEAVE_CANNOT_CANCEL: 'ไม่สามารถยกเลิกใบลารายการนี้ได้ในสถานะปัจจุบัน',
  LEAVE_CANNOT_ATTACH: 'ไม่สามารถแนบไฟล์เพิ่มได้ในสถานะปัจจุบัน',
  REQUEST_NOT_EDITABLE: 'คำขอนี้ผ่านการพิจารณาแล้ว จึงแก้ไขไม่ได้',
  LEAVE_NOT_FOUND: 'ไม่พบข้อมูลใบลาที่ต้องการดำเนินการ',
  LEAVE_NOT_EDITABLE: 'แก้เหตุผลได้เฉพาะใบลาที่ผู้อนุมัติขอเหตุผลเพิ่ม',
  LEAVE_REPLACE_INVALID: 'ยื่นเต็มวันแทนใบลาครึ่งวันเดิมไม่ได้ กรุณาตรวจสอบว่าวันที่ครอบคลุมวันของใบเดิม',
  EMPLOYEE_NOT_FOUND: 'ไม่พบข้อมูลพนักงานของบัญชีนี้ กรุณาติดต่อฝ่ายบุคคล',
  VALIDATION_ERROR: 'กรุณาตรวจสอบข้อมูลในแบบฟอร์มให้ครบถ้วนและถูกต้อง',
  VALIDATION_FAILED: 'กรุณาตรวจสอบข้อมูลในแบบฟอร์มให้ครบถ้วนและถูกต้อง',
  FORBIDDEN: 'ท่านไม่มีสิทธิ์ดำเนินการกับใบลารายการนี้',
  FORBIDDEN_ROLE: 'บทบาทของท่านไม่มีสิทธิ์เข้าถึงส่วนนี้',
  UNAUTHENTICATED: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
  CSRF_TOKEN_MISMATCH: 'หน้าเว็บหมดอายุ กรุณารีเฟรชหน้าจอแล้วลองใหม่อีกครั้ง',
  TOO_MANY_REQUESTS: 'มีการทำรายการถี่เกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง',
  BACKEND_UNAVAILABLE: 'ระบบหลังบ้านไม่สามารถติดต่อได้ชั่วคราว กรุณาลองใหม่อีกครั้ง',
  NETWORK_ERROR: 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบอินเทอร์เน็ตและลองใหม่อีกครั้ง',
}

/** ยกเลิกใบลาและสถานะ cancelled เปิดใช้แล้ว (er-diagram.md A3 · ทีมตกลง 10 ธ.ค. 2569) */
export const LEAVE_CANCEL_ENABLED = true

/** สถานะของใบลาครึ่งวันที่ยื่นเต็มวันแทนได้ (ตรงกับ LeaveRequest::REPLACEABLE_STATUSES ของ Backend) */
export const REPLACEABLE_STATUSES = ['pending', 'need_reason', 'approved']

export function mapLeaveError(error) {
  const code =
    typeof error === 'object' && error !== null ? error.code || 'UNKNOWN_ERROR' : 'UNKNOWN_ERROR'
  const status = typeof error === 'object' && error !== null ? (error.status ?? 0) : 0
  const errors = typeof error === 'object' && error !== null && error.errors ? error.errors : {}
  const message =
    LEAVE_ERROR_MESSAGES[code] || 'ระบบไม่สามารถดำเนินการได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง'
  return { code, status, message, errors }
}

// ================= Pure Date Helpers (คำนวณแบบ integer math ตาม GEMINI.md) =================

const THAI_SHORT_MONTHS = [
  '',
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
]

const THAI_FULL_MONTHS = [
  '',
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
]

export function isLeapYear(year) {
  const y = Number(year)
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
}

export function getDaysInMonth(year, month) {
  const m = Number(month)
  if (m === 2) return isLeapYear(year) ? 29 : 28
  if ([4, 6, 9, 11].includes(m)) return 30
  return 31
}

/** Tomohiko Sakamoto's algorithm: คืนค่า 0 = อาทิตย์ .. 6 = เสาร์ (pure integer math) */
export function getWeekdayOfDate(year, month, day) {
  const t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4]
  let y = Number(year)
  const m = Number(month)
  const d = Number(day)
  if (m < 3) y -= 1
  return (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + t[m - 1] + d) % 7
}

export function parseIsoDate(isoStr) {
  if (!isoStr) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoStr).trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > getDaysInMonth(year, month)) return null
  return { year, month, day }
}

export function formatIsoDate(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** แปลงวันที่เป็น Julian Day Number เพื่อคำนวณช่วงวันแบบ pure integer math */
export function dateToJdn(year, month, day) {
  const a = Math.floor((14 - month) / 12)
  const y = year + 4800 - a
  const m = month + 12 * a - 3
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  )
}

export function jdnToDate(jdn) {
  const a = jdn + 32044
  const b = Math.floor((4 * a + 3) / 146097)
  const c = a - Math.floor((146097 * b) / 4)
  const d = Math.floor((4 * c + 3) / 1461)
  const e = c - Math.floor((1461 * d) / 4)
  const m = Math.floor((5 * e + 2) / 153)
  const day = e - Math.floor((153 * m + 2) / 5) + 1
  const month = m + 3 - 12 * Math.floor(m / 10)
  const year = 100 * b + d - 4800 + Math.floor(m / 10)
  return { year, month, day }
}

export function expandDateRange(startIso, endIso) {
  const start = parseIsoDate(startIso)
  const end = parseIsoDate(endIso)
  if (!start || !end) return []
  const startJdn = dateToJdn(start.year, start.month, start.day)
  const endJdn = dateToJdn(end.year, end.month, end.day)
  if (endJdn < startJdn) return []
  const limit = Math.min(endJdn - startJdn + 1, 180)
  const result = []
  for (let i = 0; i < limit; i += 1) {
    const dt = jdnToDate(startJdn + i)
    result.push(formatIsoDate(dt.year, dt.month, dt.day))
  }
  return result
}

export function formatThaiDateLabel(isoStr) {
  const dt = parseIsoDate(isoStr)
  if (!dt) return isoStr || '-'
  return `${dt.day} ${THAI_SHORT_MONTHS[dt.month]} ${dt.year + 543}`
}

export function formatThaiMonthYear(year, month) {
  const m = Number(month)
  const y = Number(year)
  return `${THAI_FULL_MONTHS[m] || m} ${y + 543}`
}

export function shiftYearMonth(year, month, delta) {
  const total = year * 12 + (month - 1) + delta
  const nextYear = Math.floor(total / 12)
  const nextMonth = (total % 12) + 1
  return { year: nextYear, month: nextMonth }
}

/** Normalize leave type rules ให้รองรับทั้ง field name ฝั่ง settings.js และ Backend spec */
export function normalizeLeaveTypeRule(lt) {
  if (!lt) return null
  return {
    id: Number(lt.id),
    name: lt.name || '-',
    max_days_per_year: lt.max_days_per_year ?? lt.default_days ?? 0,
    // วันลาที่ได้รับค่าจ้างต่อปี และวันลาสูงสุดรวมไม่รับค่าจ้าง (null = ไม่จำกัด · ไม่ส่งมา = เท่าวันรับค่าจ้าง)
    paid_days: Number(lt.default_days ?? lt.max_days_per_year ?? 0),
    max_days: 'max_days' in lt ? (lt.max_days === null ? null : Number(lt.max_days)) : Number(lt.default_days ?? 0),
    allow_team_overlap: Boolean(lt.allow_team_overlap ?? lt.team_overlap_ok ?? false),
    require_medical_cert_days: Number(lt.require_medical_cert_days ?? lt.cert_required_days ?? 0),
    allow_during_probation: Boolean(lt.allow_during_probation ?? lt.probation_exempt ?? false),
    count_holidays: Boolean(lt.count_holidays ?? lt.counts_holidays ?? false),
  }
}

// ================= Dev Mock Store (Synthetic Non-PII ในหน่วยความจำเท่านั้น) =================

const MOCK_SERVER_DATE = '2026-04-17'
const MOCK_SERVER_YEAR = 2026
const MOCK_REASON_EDIT_LIMIT = 1

let mockLeaveSeq = 505

let mockMyLeaves = [
  {
    id: 501,
    leave_type_id: 1,
    leave_type_name: 'ลาพักร้อน',
    period: 'full',
    start_date: '2026-04-23',
    end_date: '2026-04-24',
    total_days: 2,
    reason: 'เดินทางไปเยี่ยมครอบครัวที่ต่างจังหวัด',
    status: 'pending',
    ceo_comment: null,
    edit_count: 0,
    medical_cert_name: null,
    created_at: '2026-04-16T10:15:00+07:00',
  },
  {
    id: 502,
    leave_type_id: 2,
    leave_type_name: 'ลากิจ',
    period: 'am',
    start_date: '2026-04-21',
    end_date: '2026-04-21',
    total_days: 0.5,
    reason: 'ติดต่อธุระส่วนตัว',
    status: 'need_reason',
    ceo_comment: 'กรุณาระบุรายละเอียดธุระและเวลาที่คาดว่าจะกลับมาปฏิบัติงานให้ชัดเจนขึ้น',
    edit_count: 0,
    medical_cert_name: null,
    created_at: '2026-04-15T14:20:00+07:00',
  },
  {
    id: 503,
    leave_type_id: 3,
    leave_type_name: 'ลาป่วย',
    period: 'full',
    start_date: '2026-04-08',
    end_date: '2026-04-09',
    total_days: 2,
    reason: 'มีไข้และปวดศีรษะ แพทย์แนะนำให้พักผ่อน',
    status: 'approved',
    ceo_comment: null,
    edit_count: 0,
    medical_cert_name: null,
    created_at: '2026-04-08T08:40:00+07:00',
  },
  {
    id: 504,
    leave_type_id: 1,
    leave_type_name: 'ลาพักร้อน',
    period: 'pm',
    start_date: '2026-03-19',
    end_date: '2026-03-19',
    total_days: 0.5,
    reason: 'ทำธุระส่วนตัวช่วงบ่าย',
    status: 'rejected',
    ceo_comment: 'ตรงกับกำหนดส่งมอบงานประจำรอบ กรุณาเลือกวันอื่น',
    edit_count: 1,
    medical_cert_name: null,
    created_at: '2026-03-17T09:10:00+07:00',
  },
]

const mockTeamLeaves = [
  {
    id: 901,
    employee_label: 'เพื่อนร่วมทีม ก. (ตัวอย่าง)',
    leave_type_name: 'ลาพักร้อน',
    start_date: '2026-04-20',
    end_date: '2026-04-20',
    status: 'approved',
  },
  {
    id: 902,
    employee_label: 'เพื่อนร่วมทีม ข. (ตัวอย่าง)',
    leave_type_name: 'ลาพักร้อน',
    start_date: '2026-04-27',
    end_date: '2026-04-28',
    status: 'approved',
  },
  {
    id: 903,
    employee_label: 'เพื่อนร่วมทีม ค. (ตัวอย่าง)',
    leave_type_name: 'ลากิจ',
    start_date: '2026-05-07',
    end_date: '2026-05-08',
    status: 'pending',
  },
]

const mockCompanyHolidays = [
  { id: 1, date: '2026-04-06', name: 'วันจักรี' },
  { id: 2, date: '2026-04-13', name: 'วันสงกรานต์' },
  { id: 3, date: '2026-04-14', name: 'วันสงกรานต์' },
  { id: 4, date: '2026-04-15', name: 'วันสงกรานต์' },
  { id: 5, date: '2026-05-01', name: 'วันแรงงานแห่งชาติ' },
  { id: 6, date: '2026-05-04', name: 'วันฉัตรมงคล' },
  { id: 7, date: '2026-06-03', name: 'วันเฉลิมพระชนมพรรษาพระราชินี' },
  { id: 8, date: '2026-07-28', name: 'วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระเจ้าอยู่หัว' },
]

function delay(ms = 140) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

const MOCK_EDITED_AT = `${MOCK_SERVER_DATE}T11:00:00+07:00`

/** ฟิลด์ที่ Backend คำนวณให้ใบลา (can_edit, can_attach, attachments) ใช้กับข้อมูลจำลองเท่านั้น (25 ธ.ค. 2569) */
function withMockFlags(item) {
  const attachments = Array.isArray(item.attachments) ? item.attachments : []
  const isOpen = item.status === 'pending' || item.status === 'need_reason'
  const isSick = item.leave_type_name === 'ลาป่วย'
  return {
    ...item,
    attachments,
    has_attachment: attachments.length > 0,
    edited_at: item.edited_at ?? null,
    can_edit: item.status === 'pending',
    can_attach: attachments.length === 0 && (isOpen || (isSick && item.status === 'approved')),
  }
}

let mockAttachmentSeq = 700

function mockAttachments(files) {
  return files.filter((file) => file?.name).map((file) => ({ id: ++mockAttachmentSeq, name: file.name }))
}

// ================= API Functions =================

export async function listMyLeaves({ year = '', status = '' } = {}) {
  if (isDevMockEnabled) {
    await delay()
    let rows = mockMyLeaves.map(withMockFlags)
    if (year) {
      const prefix = `${Number(year)}-`
      rows = rows.filter((item) => String(item.start_date || '').startsWith(prefix))
    }
    if (status) {
      rows = rows.filter((item) => item.status === status)
    }
    return {
      data: rows,
      meta: {
        reason_edit_limit: MOCK_REASON_EDIT_LIMIT,
        server_date: MOCK_SERVER_DATE,
        current_year: MOCK_SERVER_YEAR,
        available_years: [2026, 2025],
      },
    }
  }

  const params = new URLSearchParams()
  if (year) params.set('year', String(year))
  if (status) params.set('status', String(status))
  const qs = params.toString()
  return api.get(`/v1/me/leaves${qs ? `?${qs}` : ''}`)
}

export async function createLeaveRequest(payload) {
  if (isDevMockEnabled) {
    await delay()
    const isForm = payload instanceof FormData
    const leaveTypeId = Number(isForm ? payload.get('leave_type_id') : payload.leave_type_id)
    const leaveTypeName = String(
      (isForm ? payload.get('leave_type_name') : payload.leave_type_name) || 'ลาพักร้อน',
    )
    const period = String((isForm ? payload.get('period') : payload.period) || 'full')
    const startDate = String((isForm ? payload.get('start_date') : payload.start_date) || '')
    const endDate = String((isForm ? payload.get('end_date') : payload.end_date) || startDate)
    const reason = String((isForm ? payload.get('reason') : payload.reason) || '').trim()
    const totalDays = Number((isForm ? payload.get('total_days') : payload.total_days) || 0)
    const medicalFiles = isForm ? payload.getAll('medical_certs[]') : []

    if (!leaveTypeId || !startDate || !endDate || endDate < startDate || !reason) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: LEAVE_ERROR_MESSAGES.VALIDATION_ERROR,
      })
    }

    const created = {
      id: ++mockLeaveSeq,
      leave_type_id: leaveTypeId,
      leave_type_name: leaveTypeName,
      period,
      start_date: startDate,
      end_date: endDate,
      total_days: totalDays > 0 ? totalDays : period === 'full' ? 1 : 0.5,
      reason,
      status: 'pending',
      ceo_comment: null,
      edit_count: 0,
      medical_cert_name: medicalFiles[0]?.name ?? null,
      attachments: mockAttachments(medicalFiles),
      created_at: `${MOCK_SERVER_DATE}T10:30:00+07:00`,
    }

    mockMyLeaves = [created, ...mockMyLeaves]
    return {
      data: withMockFlags(created),
      message: 'ยื่นคำขอใบลาเรียบร้อยแล้ว รอผู้มีอำนาจพิจารณาอนุมัติ',
    }
  }

  return api.post('/v1/leaves', payload)
}

export async function editLeaveReason(leaveId, { reason }) {
  if (isDevMockEnabled) {
    await delay()
    const numId = Number(leaveId)
    const trimmed = String(reason || '').trim()
    if (!trimmed) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: LEAVE_ERROR_MESSAGES.VALIDATION_ERROR,
        errors: { reason: ['กรุณาระบุเหตุผลการลาเพิ่มเติม'] },
      })
    }

    const idx = mockMyLeaves.findIndex((item) => item.id === numId)
    if (idx === -1) {
      throw new ApiError({
        status: 404,
        code: 'LEAVE_NOT_FOUND',
        message: LEAVE_ERROR_MESSAGES.LEAVE_NOT_FOUND,
      })
    }

    const target = mockMyLeaves[idx]
    if (target.edit_count >= MOCK_REASON_EDIT_LIMIT) {
      throw new ApiError({
        status: 422,
        code: 'LEAVE_REASON_EDIT_LIMIT_EXCEEDED',
        message: LEAVE_ERROR_MESSAGES.LEAVE_REASON_EDIT_LIMIT_EXCEEDED,
      })
    }

    const updated = {
      ...target,
      reason: trimmed,
      status: 'pending',
      edit_count: target.edit_count + 1,
      edited_at: MOCK_EDITED_AT,
    }
    mockMyLeaves = mockMyLeaves.map((item) => (item.id === numId ? updated : item))
    return {
      data: withMockFlags(updated),
      message: 'ส่งเหตุผลการลาเพิ่มเติมเรียบร้อยแล้ว สถานะเปลี่ยนเป็นรออนุมัติ',
    }
  }

  return api.patch(`/v1/leaves/${Number(leaveId)}/reason`, {
    reason: String(reason || '').trim(),
  })
}

/**
 * แก้เหตุผลและไฟล์ของใบลาก่อนอนุมัติขั้นแรก (POST /v1/leaves/{id}/edit · 25 ธ.ค. 2569)
 * file: ไม่ส่ง = คงไฟล์เดิม · ส่ง = เพิ่มหรือแทนไฟล์เดิม
 */
export async function editLeaveRequest(leaveId, { reason, file = null, files = null }) {
  const fileList = Array.isArray(files) ? files.filter(Boolean) : file ? [file] : []
  const primaryFile = fileList[0] || null
  const trimmed = String(reason || '').trim()
  if (isDevMockEnabled) {
    await delay()
    const numId = Number(leaveId)
    const target = mockMyLeaves.find((item) => item.id === numId)
    if (!target) {
      throw new ApiError({
        status: 404,
        code: 'LEAVE_NOT_FOUND',
        message: LEAVE_ERROR_MESSAGES.LEAVE_NOT_FOUND,
      })
    }
    if (!withMockFlags(target).can_edit) {
      throw new ApiError({
        status: 409,
        code: 'REQUEST_NOT_EDITABLE',
        message: LEAVE_ERROR_MESSAGES.REQUEST_NOT_EDITABLE,
      })
    }
    const updated = {
      ...target,
      reason: trimmed,
      edited_at: MOCK_EDITED_AT,
      ...(fileList.length > 0
        ? {
            attachments: fileList.map((f, i) => ({ id: Date.now() + i, name: f.name })),
            medical_cert_name: primaryFile.name,
          }
        : {}),
    }
    mockMyLeaves = mockMyLeaves.map((item) => (item.id === numId ? updated : item))
    return {
      data: withMockFlags(updated),
      message: 'บันทึกการแก้ไขคำขอเรียบร้อยแล้ว',
    }
  }

  const formData = new FormData()
  formData.append('reason', trimmed)
  for (const f of fileList) formData.append('medical_certs[]', f)
  return api.post(`/v1/leaves/${Number(leaveId)}/edit`, formData)
}

export async function cancelLeaveRequest(leaveId) {
  if (isDevMockEnabled) {
    await delay()
    const numId = Number(leaveId)
    const target = mockMyLeaves.find((item) => item.id === numId)
    if (!target) {
      throw new ApiError({
        status: 404,
        code: 'LEAVE_NOT_FOUND',
        message: LEAVE_ERROR_MESSAGES.LEAVE_NOT_FOUND,
      })
    }
    if (!['pending', 'need_reason'].includes(target.status)) {
      throw new ApiError({
        status: 422,
        code: 'LEAVE_CANNOT_CANCEL',
        message: LEAVE_ERROR_MESSAGES.LEAVE_CANNOT_CANCEL,
      })
    }
    const updated = { ...target, status: 'cancelled' }
    mockMyLeaves = mockMyLeaves.map((item) => (item.id === numId ? updated : item))
    return {
      data: updated,
      message: 'ยกเลิกคำขอใบลาเรียบร้อยแล้ว',
    }
  }

  return api.post(`/v1/leaves/${Number(leaveId)}/cancel`)
}

export async function uploadLeaveMedicalCert(leaveId, fileOrFiles) {
  const fileList = Array.isArray(fileOrFiles) ? fileOrFiles.filter(Boolean) : fileOrFiles ? [fileOrFiles] : []
  const primaryFile = fileList[0] || null
  if (isDevMockEnabled) {
    await delay()
    const numId = Number(leaveId)
    const target = mockMyLeaves.find((item) => item.id === numId)
    if (!target) {
      throw new ApiError({
        status: 404,
        code: 'LEAVE_NOT_FOUND',
        message: LEAVE_ERROR_MESSAGES.LEAVE_NOT_FOUND,
      })
    }
    if (!withMockFlags(target).can_attach) {
      throw new ApiError({
        status: 409,
        code: 'LEAVE_CANNOT_ATTACH',
        message: LEAVE_ERROR_MESSAGES.LEAVE_CANNOT_ATTACH,
      })
    }
    const updated = {
      ...target,
      attachments: fileList.map((f, i) => ({ id: Date.now() + i, name: f.name })),
      medical_cert_name: primaryFile?.name ?? null,
      edited_at: MOCK_EDITED_AT,
    }
    mockMyLeaves = mockMyLeaves.map((item) => (item.id === numId ? updated : item))
    // ไม่ส่ง message เพื่อให้หน้าจอใช้ข้อความตามประเภทลา (ใบรับรองแพทย์ หรือไฟล์แนบ)
    return { data: withMockFlags(updated) }
  }

  const formData = new FormData()
  for (const f of fileList) formData.append('medical_certs[]', f)
  return api.post(`/v1/leaves/${Number(leaveId)}/attachments`, formData)
}

export async function listTeamLeaves({ year, month } = {}) {
  if (isDevMockEnabled) {
    await delay(100)
    return {
      data: mockTeamLeaves.map((item) => ({ ...item })),
      meta: { server_date: MOCK_SERVER_DATE },
    }
  }

  const params = new URLSearchParams()
  if (year) params.set('year', String(year))
  if (month) params.set('month', String(month))
  const qs = params.toString()
  return api.get(`/v1/team/leaves${qs ? `?${qs}` : ''}`)
}

/** วันหยุดทั้งปีตามปฏิทินของพนักงานเอง แหล่งเดียวกับหน้าลงเวลาและการนับวันลาที่ Backend (ไม่ระบุปี = ปีปัจจุบันของเซิร์ฟเวอร์) */
export async function listCompanyHolidays({ year } = {}) {
  if (isDevMockEnabled) {
    await delay(100)
    const targetYear = year ? String(year) : String(MOCK_SERVER_YEAR)
    return {
      data: mockCompanyHolidays.filter((h) => h.date.startsWith(targetYear)),
    }
  }

  try {
    const res = await getMyCalendarEvents({ year, scope: 'year' })
    const events = Array.isArray(res?.data) ? res.data : []
    // team_holiday เป็นวันหยุดของสมาชิกทีม ไม่ใช่ของตนเอง
    return { data: events.filter((e) => e.type === 'holiday').map((e) => ({ date: e.date, name: e.name })) }
  } catch {
    return { data: [] }
  }
}

/** วันหยุดปีนี้และปีหน้า เพราะยื่นใบลาของปีหน้าได้ (A12) จำนวนวันที่ฟอร์มแสดงจึงตรงกับที่ Backend นับ */
export async function listLeaveFormHolidays() {
  const thisYear = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric' }).format(new Date()))
  const [current, next] = await Promise.all([listCompanyHolidays(), listCompanyHolidays({ year: thisYear + 1 })])
  return { data: [...current.data, ...next.data] }
}
