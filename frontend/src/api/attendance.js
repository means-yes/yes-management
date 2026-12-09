import { isDevMockEnabled } from './auth.js'
import { api, ApiError } from './client.js'

// ================= Server Clock Helpers (Pure Integer Arithmetic — Server Time Only) =================

const ISO_TIME_REGEX = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/

const THAI_MONTHS_SHORT = [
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

export function parseServerIsoTime(isoString) {
  const match = String(isoString || '').match(ISO_TIME_REGEX)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hours = Number(match[4])
  const minutes = Number(match[5])
  const seconds = Number(match[6])
  return {
    year,
    month,
    day,
    hours,
    minutes,
    seconds,
    dateIso: `${match[1]}-${match[2]}-${match[3]}`,
  }
}

export function tickServerTime(clock) {
  if (!clock) return null
  const rawSec = clock.seconds + 1
  const nextSec = rawSec % 60
  const carryMin = rawSec >= 60 ? 1 : 0
  const rawMin = clock.minutes + carryMin
  const nextMin = rawMin % 60
  const carryHr = rawMin >= 60 ? 1 : 0
  const nextHr = (clock.hours + carryHr) % 24
  return {
    ...clock,
    hours: nextHr,
    minutes: nextMin,
    seconds: nextSec,
  }
}

export function formatServerClock(clock) {
  if (!clock) return '--:--:--'
  const hh = String(clock.hours).padStart(2, '0')
  const mm = String(clock.minutes).padStart(2, '0')
  const ss = String(clock.seconds).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

export function formatThaiDate(dateIso) {
  const match = String(dateIso || '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!match) return dateIso || '-'
  const yearBe = Number(match[1]) + 543
  const monthIdx = Number(match[2]) - 1
  const day = Number(match[3])
  const monthLabel = THAI_MONTHS_SHORT[monthIdx] || match[2]
  return `${day} ${monthLabel} ${yearBe}`
}

// ================= GPS Geolocation Helper =================

export function getCurrentGpsPosition() {
  if (isDevMockEnabled) {
    return new Promise((resolve) => {
      setTimeout(() => {
        resolve({
          latitude: 13.736717,
          longitude: 100.561248,
          accuracy_m: 18,
        })
      }, 160)
    })
  }

  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(
        new ApiError({
          status: 0,
          code: 'GPS_UNAVAILABLE',
          message: mapAttendanceError({ code: 'GPS_UNAVAILABLE' }),
        }),
      )
      return
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy_m: Math.round(position.coords.accuracy || 0),
        })
      },
      (geoError) => {
        let code = 'GPS_UNAVAILABLE'
        if (geoError?.code === 1) code = 'GPS_PERMISSION_DENIED'
        else if (geoError?.code === 2) code = 'GPS_UNAVAILABLE'
        else if (geoError?.code === 3) code = 'GPS_TIMEOUT'

        reject(
          new ApiError({
            status: 0,
            code,
            message: mapAttendanceError({ code }),
          }),
        )
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    )
  })
}

// ================= Error Mapping (error.code UPPER_SNAKE_CASE เท่านั้น) =================

const ATTENDANCE_ERROR_MAP = {
  GPS_PERMISSION_DENIED:
    'ไม่ได้รับอนุญาตให้เข้าถึงตำแหน่ง GPS กรุณาเปิดสิทธิ์ตำแหน่งในเบราว์เซอร์แล้วลองใหม่อีกครั้ง',
  GPS_UNAVAILABLE:
    'ไม่สามารถระบุตำแหน่ง GPS ได้ในขณะนี้ กรุณาตรวจสอบสัญญาณตำแหน่งของอุปกรณ์',
  GPS_TIMEOUT: 'หมดเวลาในการค้นหาตำแหน่ง GPS กรุณาลองตรวจสอบสัญญาณอีกครั้ง',
  OUTSIDE_GEOFENCE:
    'ตำแหน่งปัจจุบันอยู่นอกรัศมีสำนักงานที่กำหนด กรุณาเข้าพื้นที่สำนักงานหรือยื่นคำขอแก้ไขเวลา',
  INVALID_OFFICE_IP:
    'ไม่ได้เชื่อมต่อผ่านเครือข่าย Wi-Fi ของสำนักงาน กรุณาปิดอินเทอร์เน็ตมือถือและเชื่อมต่อ Wi-Fi บริษัท',
  CHECKIN_BEFORE_OPEN_TIME: 'ยังไม่ถึงเวลาเปิดรับการลงเวลาเข้างานตามที่บริษัทกำหนด',
  ALREADY_CHECKED_IN: 'ท่านได้บันทึกเวลาเข้างานของวันนี้เรียบร้อยแล้ว',
  NOT_CHECKED_IN: 'ไม่พบข้อมูลการลงเวลาเข้างานของวันนี้ จึงไม่สามารถบันทึกเวลาออกงานได้',
  TIME_CORRECTION_DUPLICATE: 'มีคำขอแก้ไขเวลาที่อยู่ระหว่างรออนุมัติสำหรับวันที่นี้แล้ว',
  EXEMPTION_REASON_REQUIRED: 'กรุณาระบุเหตุผลเหตุสุดวิสัยสำหรับการยกเว้นการสายรายการนี้',
  VALIDATION_ERROR: 'กรุณาตรวจสอบข้อมูลที่กรอกให้ครบถ้วนและถูกต้อง',
  FORBIDDEN: 'ท่านไม่มีสิทธิ์ดำเนินการในส่วนนี้',
  FORBIDDEN_ROLE: 'ท่านไม่มีสิทธิ์ดำเนินการในส่วนนี้',
  BACKEND_UNAVAILABLE:
    'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้ง',
  NETWORK_ERROR:
    'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้ง',
}

export function mapAttendanceError(err) {
  const code = typeof err === 'string' ? err : err?.code
  if (code && ATTENDANCE_ERROR_MAP[code]) {
    return ATTENDANCE_ERROR_MAP[code]
  }
  return 'เกิดข้อผิดพลาดในการทำรายการ กรุณาลองใหม่อีกครั้งหรือติดต่อผู้ดูแลระบบ'
}

export function toMappedError(err) {
  const code = err?.code || 'UNKNOWN_ERROR'
  return {
    code,
    message: mapAttendanceError({ code }),
    errors: err?.errors || {},
  }
}

// ================= Dev Mock Store (In-Memory เท่านั้น, Non-PII, 2 บริษัท) =================

const MOCK_SERVER_ISO = '2026-12-09T09:28:55+07:00'

const MOCK_RULES = {
  work_in_time: '09:30',
  work_out_time: '18:30',
  checkin_open_time: '08:30',
  late_cutoff_time: '09:40',
  late_threshold_count: 3,
  late_cycle: 'calendar_year',
  radius_m: 100,
}

let mockToday = {
  id: null,
  work_date: '2026-12-09',
  check_in_at: null,
  check_out_at: null,
  status: 'not_checked_in',
  is_late_exempted: false,
  late_exemption_reason: null,
  office_location_name: 'สำนักงานใหญ่ บริษัท ตัวอย่าง 1 (สุขุมวิท)',
  wifi_verified: true,
  wifi_ip_masked: '203.0.113.10',
  gps_distance_m: 18,
}

let mockMySummary = {
  on_time_count: 142,
  late_count: 2,
  absent_half_morning_count: 1,
  exempted_count: 1,
}

let nextAttendanceId = 300
let nextCorrectionId = 500

let mockMyHistory = [
  {
    id: 101,
    work_date: '2026-12-08',
    check_in_at: '09:24',
    check_out_at: '18:38',
    location_label: 'สำนักงานใหญ่ (สุขุมวิท)',
    wifi_ip_masked: '203.0.113.10',
    status: 'on_time',
    is_late_exempted: false,
    late_exemption_reason: null,
  },
  {
    id: 102,
    work_date: '2026-12-07',
    check_in_at: '09:36',
    check_out_at: '18:32',
    location_label: 'สำนักงานใหญ่ (สุขุมวิท)',
    wifi_ip_masked: '203.0.113.10',
    status: 'late',
    is_late_exempted: false,
    late_exemption_reason: null,
  },
  {
    id: 103,
    work_date: '2026-12-04',
    check_in_at: '09:45',
    check_out_at: '18:40',
    location_label: 'สำนักงานใหญ่ (สุขุมวิท)',
    wifi_ip_masked: '203.0.113.10',
    status: 'absent_half_morning',
    is_late_exempted: false,
    late_exemption_reason: null,
  },
  {
    id: 104,
    work_date: '2026-12-03',
    check_in_at: '09:35',
    check_out_at: '18:30',
    location_label: 'สำนักงานใหญ่ (สุขุมวิท)',
    wifi_ip_masked: '203.0.113.10',
    status: 'exempted',
    is_late_exempted: true,
    late_exemption_reason: 'เหตุสุดวิสัยระบบขนส่งสาธารณะขัดข้อง',
  },
  {
    id: 105,
    work_date: '2026-12-02',
    check_in_at: '09:21',
    check_out_at: '18:35',
    location_label: 'สำนักงานใหญ่ (สุขุมวิท)',
    wifi_ip_masked: '203.0.113.10',
    status: 'on_time',
    is_late_exempted: false,
    late_exemption_reason: null,
  },
]

let mockMyCorrections = [
  {
    id: 401,
    attendance_id: 102,
    work_date: '2026-12-07',
    original_in_time: '09:36',
    original_out_time: '18:32',
    requested_in_time: '09:25',
    requested_out_time: '18:32',
    reason_category: 'wifi_gps_issue',
    reason_detail: 'สัญญาณ Wi-Fi สำนักงานขัดข้องชั่วคราวขณะถึงอาคาร',
    status: 'pending',
    approver_comment: null,
  },
  {
    id: 402,
    attendance_id: 105,
    work_date: '2026-11-28',
    original_in_time: null,
    original_out_time: '18:30',
    requested_in_time: '09:20',
    requested_out_time: '18:30',
    reason_category: 'forgot_checkin',
    reason_detail: 'เข้าประชุมร่วมกับทีมทันทีเมื่อถึงสำนักงาน จึงลืมกดลงเวลา',
    status: 'approved',
    approver_comment: 'อนุมัติตามหลักฐานการเข้าประชุม',
  },
]

let mockAdminRecords = [
  {
    id: 201,
    employee_id: 4,
    employee_code: 'YES004',
    full_name: 'กิตติ พัฒนา (ตัวอย่าง)',
    company_id: 1,
    company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
    team_id: 1,
    team_name: 'ทีม Dev',
    work_date: '2026-12-09',
    check_in_at: '09:36',
    check_out_at: null,
    status: 'late',
    is_after_cutoff: false,
    late_count_ytd: 2,
    is_late_exempted: false,
    late_exemption_reason: null,
  },
  {
    id: 202,
    employee_id: 3,
    employee_code: 'YES003',
    full_name: 'วิภา บุคคล (ตัวอย่าง)',
    company_id: 1,
    company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
    team_id: 4,
    team_name: 'ทีม HR & Admin',
    work_date: '2026-12-09',
    check_in_at: '09:18',
    check_out_at: null,
    status: 'on_time',
    is_after_cutoff: false,
    late_count_ytd: 0,
    is_late_exempted: false,
    late_exemption_reason: null,
  },
  {
    id: 203,
    employee_id: 6,
    employee_code: 'YES006',
    full_name: 'ธนากร ออกแบบ (ตัวอย่าง)',
    company_id: 1,
    company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
    team_id: 2,
    team_name: 'ทีม Design',
    work_date: '2026-12-09',
    check_in_at: '09:47',
    check_out_at: null,
    status: 'absent_half_morning',
    is_after_cutoff: true,
    late_count_ytd: 3,
    is_late_exempted: false,
    late_exemption_reason: null,
  },
  {
    id: 204,
    employee_id: 2,
    employee_code: 'YES002',
    full_name: 'สุดา อำนวยการ (ตัวอย่าง)',
    company_id: 1,
    company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
    team_id: 4,
    team_name: 'ทีม HR & Admin',
    work_date: '2026-12-09',
    check_in_at: '09:22',
    check_out_at: null,
    status: 'on_time',
    is_after_cutoff: false,
    late_count_ytd: 0,
    is_late_exempted: false,
    late_exemption_reason: null,
  },
  {
    id: 205,
    employee_id: 5,
    employee_code: 'YES005',
    full_name: 'นภา ทำงาน (ตัวอย่าง)',
    company_id: 2,
    company_name: 'บริษัท ตัวอย่าง 2 จำกัด',
    team_id: 5,
    team_name: 'ทีม Dev (บริษัท 2)',
    work_date: '2026-12-09',
    check_in_at: '09:25',
    check_out_at: null,
    status: 'on_time',
    is_after_cutoff: false,
    late_count_ytd: 1,
    is_late_exempted: false,
    late_exemption_reason: null,
  },
  {
    id: 206,
    employee_id: 8,
    employee_code: 'YES008',
    full_name: 'ปิยะ ระบบ (ตัวอย่าง)',
    company_id: 2,
    company_name: 'บริษัท ตัวอย่าง 2 จำกัด',
    team_id: 5,
    team_name: 'ทีม Dev (บริษัท 2)',
    work_date: '2026-12-09',
    check_in_at: '09:34',
    check_out_at: null,
    status: 'exempted',
    is_after_cutoff: false,
    late_count_ytd: 1,
    is_late_exempted: true,
    late_exemption_reason: 'ติดภารกิจพบลูกค้าช่วงเช้า',
  },
]

function delay(ms = 140) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function computeAdminKpi(rows) {
  return {
    on_time: rows.filter((r) => r.status === 'on_time').length,
    late: rows.filter((r) => r.status === 'late').length,
    absent_or_half: rows.filter((r) => r.status === 'absent_half_morning' || r.status === 'absent').length,
    leave_or_exempted: rows.filter((r) => r.status === 'exempted' || r.status === 'on_leave').length,
  }
}

// ================= API Functions =================

export async function getServerTime() {
  if (isDevMockEnabled) {
    await delay(80)
    return {
      status: 'ok',
      time: MOCK_SERVER_ISO,
      timezone: 'Asia/Bangkok',
    }
  }
  return api.get('/v1/health')
}

export async function getTodayAttendance() {
  if (isDevMockEnabled) {
    await delay(120)
    return {
      data: { ...mockToday },
      meta: {
        server_time: MOCK_SERVER_ISO,
        calendar_year: 2026,
        summary: { ...mockMySummary },
        rules: { ...MOCK_RULES },
      },
    }
  }
  return api.get('/v1/attendance/today')
}

export async function checkIn({ latitude, longitude, accuracy_m } = {}) {
  if (isDevMockEnabled) {
    await delay(180)
    if (mockToday.check_in_at) {
      throw new ApiError({
        status: 409,
        code: 'ALREADY_CHECKED_IN',
        message: mapAttendanceError({ code: 'ALREADY_CHECKED_IN' }),
      })
    }
    const newId = nextAttendanceId++
    mockToday = {
      ...mockToday,
      id: newId,
      check_in_at: '09:29',
      status: 'on_time',
      gps_distance_m: typeof accuracy_m === 'number' ? Math.min(accuracy_m, 45) : 18,
    }
    mockMySummary = {
      ...mockMySummary,
      on_time_count: mockMySummary.on_time_count + 1,
    }
    mockMyHistory = [
      {
        id: newId,
        work_date: mockToday.work_date,
        check_in_at: mockToday.check_in_at,
        check_out_at: null,
        location_label: 'สำนักงานใหญ่ (สุขุมวิท)',
        wifi_ip_masked: mockToday.wifi_ip_masked,
        status: 'on_time',
        is_late_exempted: false,
        late_exemption_reason: null,
      },
      ...mockMyHistory,
    ]
    return {
      data: { ...mockToday },
      meta: {
        summary: { ...mockMySummary },
        rules: { ...MOCK_RULES },
      },
      message: 'บันทึกเวลาเข้างานเรียบร้อยแล้ว',
    }
  }
  return api.post('/v1/attendance/check-in', { latitude, longitude, accuracy_m })
}

export async function checkOut({ latitude, longitude, accuracy_m } = {}) {
  if (isDevMockEnabled) {
    await delay(160)
    if (!mockToday.check_in_at) {
      throw new ApiError({
        status: 409,
        code: 'NOT_CHECKED_IN',
        message: mapAttendanceError({ code: 'NOT_CHECKED_IN' }),
      })
    }
    mockToday = {
      ...mockToday,
      check_out_at: '18:32',
    }
    mockMyHistory = mockMyHistory.map((item) =>
      item.id === mockToday.id ? { ...item, check_out_at: mockToday.check_out_at } : item,
    )
    return {
      data: { ...mockToday },
      message: 'บันทึกเวลาออกงานเรียบร้อยแล้ว',
    }
  }
  return api.post('/v1/attendance/check-out', { latitude, longitude, accuracy_m })
}

export async function listMyAttendance({ month = '', status = '', page = 1, per_page = 10 } = {}) {
  if (isDevMockEnabled) {
    await delay(120)
    let filtered = [...mockMyHistory]
    if (month) {
      filtered = filtered.filter((item) => String(item.work_date || '').startsWith(month))
    }
    if (status) {
      filtered = filtered.filter((item) => item.status === status)
    }
    const total = filtered.length
    const lastPage = Math.max(1, Math.ceil(total / per_page))
    const safePage = Math.min(Math.max(1, page), lastPage)
    const start = (safePage - 1) * per_page
    return {
      data: filtered.slice(start, start + per_page),
      meta: {
        current_page: safePage,
        last_page: lastPage,
        per_page,
        total,
        summary: { ...mockMySummary },
        rules: { ...MOCK_RULES },
      },
    }
  }

  const params = new URLSearchParams()
  if (month) params.set('month', month)
  if (status) params.set('status', status)
  params.set('page', String(page))
  params.set('per_page', String(per_page))
  return api.get(`/v1/attendance/my?${params.toString()}`)
}

export async function listMyTimeCorrections({ status = '', page = 1, per_page = 10 } = {}) {
  if (isDevMockEnabled) {
    await delay(110)
    let filtered = [...mockMyCorrections]
    if (status) {
      filtered = filtered.filter((item) => item.status === status)
    }
    const total = filtered.length
    const lastPage = Math.max(1, Math.ceil(total / per_page))
    const safePage = Math.min(Math.max(1, page), lastPage)
    const start = (safePage - 1) * per_page
    return {
      data: filtered.slice(start, start + per_page),
      meta: {
        current_page: safePage,
        last_page: lastPage,
        per_page,
        total,
        pending_count: mockMyCorrections.filter((c) => c.status === 'pending').length,
      },
    }
  }

  const params = new URLSearchParams()
  if (status) params.set('status', status)
  params.set('page', String(page))
  params.set('per_page', String(per_page))
  return api.get(`/v1/time-corrections/my?${params.toString()}`)
}

export async function createTimeCorrection(payload) {
  if (isDevMockEnabled) {
    await delay(180)
    const duplicate = mockMyCorrections.find(
      (c) => c.work_date === payload.work_date && c.status === 'pending',
    )
    if (duplicate) {
      throw new ApiError({
        status: 409,
        code: 'TIME_CORRECTION_DUPLICATE',
        message: mapAttendanceError({ code: 'TIME_CORRECTION_DUPLICATE' }),
      })
    }
    const original = mockMyHistory.find(
      (h) => h.id === payload.attendance_id || h.work_date === payload.work_date,
    )
    const created = {
      id: nextCorrectionId++,
      attendance_id: payload.attendance_id ?? original?.id ?? null,
      work_date: payload.work_date,
      original_in_time: original?.check_in_at ?? null,
      original_out_time: original?.check_out_at ?? null,
      requested_in_time: payload.requested_in_time,
      requested_out_time: payload.requested_out_time || null,
      reason_category: payload.reason_category,
      reason_detail: payload.reason_detail,
      status: 'pending',
      approver_comment: null,
    }
    mockMyCorrections = [created, ...mockMyCorrections]
    return {
      data: created,
      message: 'ส่งคำขอแก้ไขเวลาเรียบร้อยแล้ว',
    }
  }
  return api.post('/v1/time-corrections', payload)
}

export async function cancelTimeCorrection(id) {
  return apiClient.delete(`/v1/time-corrections/${id}`)
}

export async function listAdminAttendance({
  q = '',
  company_id = '',
  team_id = '',
  status = '',
  date_from = '',
  date_to = '',
  page = 1,
  per_page = 20,
  actorRole = '',
  actorCompanyId = null,
} = {}) {
  if (isDevMockEnabled) {
    await delay(140)
    let scoped = [...mockAdminRecords]
    if (actorRole && actorRole !== 'SA' && actorCompanyId) {
      scoped = scoped.filter((r) => Number(r.company_id) === Number(actorCompanyId))
    } else if (company_id) {
      scoped = scoped.filter((r) => Number(r.company_id) === Number(company_id))
    }

    const kpi = computeAdminKpi(scoped)

    let filtered = scoped
    if (q.trim()) {
      const lower = q.trim().toLowerCase()
      filtered = filtered.filter(
        (r) =>
          r.full_name.toLowerCase().includes(lower) ||
          r.employee_code.toLowerCase().includes(lower),
      )
    }
    if (team_id) {
      filtered = filtered.filter((r) => Number(r.team_id) === Number(team_id))
    }
    if (status) {
      filtered = filtered.filter((r) => r.status === status)
    }
    if (date_from) {
      filtered = filtered.filter((r) => r.work_date >= date_from)
    }
    if (date_to) {
      filtered = filtered.filter((r) => r.work_date <= date_to)
    }

    const total = filtered.length
    const lastPage = Math.max(1, Math.ceil(total / per_page))
    const safePage = Math.min(Math.max(1, page), lastPage)
    const start = (safePage - 1) * per_page

    return {
      data: filtered.slice(start, start + per_page),
      meta: {
        current_page: safePage,
        last_page: lastPage,
        per_page,
        total,
        kpi,
        rules: {
          late_threshold_count: MOCK_RULES.late_threshold_count,
          late_cycle: MOCK_RULES.late_cycle,
        },
      },
    }
  }

  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (company_id) params.set('company_id', String(company_id))
  if (team_id) params.set('team_id', String(team_id))
  if (status) params.set('status', status)
  if (date_from) params.set('date_from', date_from)
  if (date_to) params.set('date_to', date_to)
  params.set('page', String(page))
  params.set('per_page', String(per_page))
  return api.get(`/v1/attendance?${params.toString()}`)
}

export async function exemptLate(attendanceId, { reason = '' } = {}) {
  if (isDevMockEnabled) {
    await delay(160)
    const target = mockAdminRecords.find((r) => r.id === Number(attendanceId))
    if (!target) {
      throw new ApiError({
        status: 404,
        code: 'UNKNOWN_ERROR',
        message: mapAttendanceError({ code: 'UNKNOWN_ERROR' }),
      })
    }
    if (target.is_after_cutoff && !String(reason || '').trim()) {
      throw new ApiError({
        status: 422,
        code: 'EXEMPTION_REASON_REQUIRED',
        message: mapAttendanceError({ code: 'EXEMPTION_REASON_REQUIRED' }),
      })
    }
    mockAdminRecords = mockAdminRecords.map((r) =>
      r.id === Number(attendanceId)
        ? {
            ...r,
            status: 'exempted',
            is_late_exempted: true,
            late_exemption_reason: String(reason || '').trim() || 'ยกเว้นการสายโดยผู้ดูแลระบบ',
            late_count_ytd: Math.max(0, r.late_count_ytd - 1),
          }
        : r,
    )
    const updated = mockAdminRecords.find((r) => r.id === Number(attendanceId))
    return {
      data: updated,
      message: 'บันทึกการยกเว้นการสายเรียบร้อยแล้ว',
    }
  }
  return api.post(`/v1/attendance/${attendanceId}/exempt-late`, { reason })
}
