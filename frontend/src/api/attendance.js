import { isDevMockEnabled } from './auth.js'
import { activeLang, translate } from '../i18n/index.js'
import { apiRequest, ApiError } from './client.js'
import { testClockHeaders, testClockIso, testClockNow } from './testClock.js'

// ใช้เวลาจริงของเซิร์ฟเวอร์ ยกเว้นผู้มีสิทธิ์เครื่องมือทดสอบเวลา (16 ธ.ค. 2569 · ดู testClock.js) ที่ส่ง X-Dev-Now ไปด้วย
// ล้างเวลาทดสอบที่อาจค้างใน sessionStorage จากเวอร์ชันก่อน 14 ธ.ค. 2569 (ใช้ key ใหม่ yes.testClock แล้ว)
if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem('yes.devNow')

// ส่ง header เวลาทดสอบเฉพาะคำขอของหน้าลงเวลา (Backend ละเลย header นี้เมื่อผู้ใช้ไม่มีสิทธิ์)
const api = {
  get: (path) => apiRequest(path, { headers: testClockHeaders() }),
  post: (path, body) => apiRequest(path, { method: 'POST', body, headers: testClockHeaders() }),
  patch: (path, body) => apiRequest(path, { method: 'PATCH', body, headers: testClockHeaders() }),
  delete: (path) => apiRequest(path, { method: 'DELETE', headers: testClockHeaders() }),
}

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

    // check in ใช้เกณฑ์ที่หยุดรอเร็วกว่าค่าเริ่มต้น (แก้ความหน่วง 18 ธ.ค. 2569): ในอาคารแทบไม่ได้ค่าคลาดไม่เกิน 10 เมตร
    // จึงรอครบ 20 วินาทีทุกครั้ง · คลาดไม่เกิน 30 เมตรพอสำหรับรัศมี (ค่าเริ่มต้น 100 เมตร) · หน้าตั้งจุด check in ยังใช้ค่าเริ่มต้นที่แม่นกว่า
    watchBestPosition({ targetAccuracyM: 30, stableSamples: 2, maxWaitMs: 10000 })
      .then((best) => {
        resolve({
          latitude: best.latitude,
          longitude: best.longitude,
          accuracy_m: Math.round(best.accuracy || 0),
        })
      })
      .catch((geoError) => {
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
      })
  })
}

// อ่านพิกัดให้แม่นยำที่สุด: getCurrentPosition คืนค่าแรกที่หาได้ ซึ่งมักมาจาก Wi-Fi/เสาสัญญาณ (คลาดเคลื่อนหลายร้อยเมตร)
// ก่อนชิป GPS ล็อกดาวเทียมได้ จึงใช้ watchPosition เก็บพิกัดต่อเนื่อง (ทิ้งค่าเก่าจาก cache)
// หยุดเมื่อได้ค่าที่คลาดไม่เกิน targetAccuracyM ครบ stableSamples ค่า (ค่าแรกที่ล็อกได้มักยังกระโดด) หรือครบ maxWaitMs
// ผลลัพธ์คือค่าเฉลี่ยถ่วงน้ำหนัก 1/accuracy² ของค่าที่หยาบไม่เกิน 1.5 เท่าของค่าดีที่สุด เพื่อลดการกระโดดของพิกัด
// reject ด้วย { code } ตาม GeolocationPositionError (1 ไม่ได้รับสิทธิ์, 2 หาตำแหน่งไม่ได้, 3 หมดเวลา)
export function watchBestPosition({ targetAccuracyM = 10, stableSamples = 3, maxWaitMs = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject({ code: 2 })
      return
    }

    const startedAt = Date.now()
    const samples = []
    let lastError = null
    let watchId = null
    let timerId = null
    let done = false

    const combine = () => {
      const bestAccuracy = Math.min(...samples.map((s) => s.accuracy))
      const good = samples.filter((s) => s.accuracy <= Math.max(bestAccuracy * 1.5, targetAccuracyM))
      let sumW = 0
      let sumLat = 0
      let sumLng = 0
      for (const s of good) {
        const w = 1 / Math.max(s.accuracy, 1) ** 2
        sumW += w
        sumLat += s.latitude * w
        sumLng += s.longitude * w
      }
      // รายงาน accuracy ตามค่าที่ดีที่สุดที่อุปกรณ์วัดได้ (ไม่อ้างว่าแม่นกว่าที่อุปกรณ์รายงาน)
      return { latitude: sumLat / sumW, longitude: sumLng / sumW, accuracy: bestAccuracy }
    }

    const finish = () => {
      if (done) return
      done = true
      if (watchId !== null) navigator.geolocation.clearWatch(watchId)
      clearTimeout(timerId)
      if (samples.length) resolve(combine())
      else reject(lastError || { code: 3 })
    }

    watchId = navigator.geolocation.watchPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords
        // ทิ้งค่าที่วัดก่อนเริ่มอ่าน (เบราว์เซอร์บางตัวคืนค่า cache แม้ตั้ง maximumAge: 0) · เผื่อนาฬิกาคลาด 1 วินาที
        if (position.timestamp && position.timestamp < startedAt - 1000) return
        if (!Number.isFinite(accuracy)) return
        samples.push({ latitude, longitude, accuracy })
        if (samples.filter((s) => s.accuracy <= targetAccuracyM).length >= stableSamples) finish()
      },
      (geoError) => {
        lastError = { code: geoError?.code ?? 2 }
        // ไม่ได้รับสิทธิ์ รอต่อไปก็ไม่ได้ค่า จึงหยุดทันที · กรณีอื่นรอค่าถัดไปจนครบเวลา
        if (geoError?.code === 1) finish()
      },
      { enableHighAccuracy: true, timeout: maxWaitMs, maximumAge: 0 },
    )

    timerId = setTimeout(finish, maxWaitMs)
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
  ALREADY_CHECKED_IN: 'ท่านได้บันทึกเวลาเข้างานของวันนี้เรียบร้อยแล้ว',
  ATTENDANCE_NOT_REQUIRED: 'ท่านได้รับการยกเว้นการลงเวลาเข้า-ออกงาน จึงไม่ต้อง check in',
  LEAVE_NO_ATTENDANCE: 'วันนี้ท่านมีใบลาเต็มวันที่อนุมัติแล้ว จึงไม่ต้อง check in',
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
  // รหัสจาก Backend (Feature 4) ที่ไม่มีคู่ในรายการด้านบน
  LOCATION_REQUIRED:
    'ระบบต้องใช้ตำแหน่ง GPS เพื่อ check in กรุณาอนุญาตให้เบราว์เซอร์เข้าถึงตำแหน่งแล้วลองใหม่',
  ALREADY_CHECKED_OUT: 'ท่านได้บันทึกเวลาออกงานของวันนี้เรียบร้อยแล้ว',
  NO_CHECKIN_LOCATION: 'ยังไม่มีจุด check in ของท่าน กรุณาติดต่อผู้ดูแลระบบ',
  ATTENDANCE_RULES_MISSING: 'บริษัทของท่านยังไม่ได้ตั้งกติกาเวลางาน กรุณาติดต่อผู้ดูแลระบบ',
  WORK_HOURS_MISSING: 'ยังไม่มีเวลาเข้างานของท่านในข้อมูลการจ้างงาน กรุณาติดต่อฝ่ายบุคคล',
  NO_EMPLOYEE_RECORD: 'บัญชีนี้ยังไม่ผูกกับข้อมูลพนักงาน กรุณาติดต่อฝ่ายบุคคล',
  CORRECTION_ALREADY_DECIDED: 'คำขอนี้ได้รับการพิจารณาแล้ว จึงยกเลิกไม่ได้',
  CORRECTION_NOT_EDITABLE: 'แก้เหตุผลได้เฉพาะคำขอที่ผู้อนุมัติขอเหตุผลเพิ่ม',
  CANNOT_DECIDE_SELF: 'ไม่สามารถยกเว้นการสายของตนเองได้',
  NOT_LATE: 'รายการนี้ไม่ได้สายหรือขาดครึ่งเช้า จึงไม่ต้องยกเว้น',
  ALREADY_EXEMPT: 'รายการนี้ได้รับการยกเว้นแล้ว',
}

/** รหัสของ Backend ที่ความหมายเดียวกับรหัสที่หน้าจอใช้อยู่แล้ว */
const BACKEND_CODE_ALIASES = {
  OUTSIDE_RADIUS: 'OUTSIDE_GEOFENCE',
  OUTSIDE_NETWORK: 'INVALID_OFFICE_IP',
  CORRECTION_PENDING: 'TIME_CORRECTION_DUPLICATE',
  VALIDATION_FAILED: 'VALIDATION_ERROR',
}

export function mapAttendanceError(err) {
  const raw = typeof err === 'string' ? err : err?.code
  const code = BACKEND_CODE_ALIASES[raw] || raw
  // ข้อความตามภาษาที่เลือก (i18n attendanceErrors.<code>) · ATTENDANCE_ERROR_MAP เป็นค่าสำรองภาษาไทย
  if (code && ATTENDANCE_ERROR_MAP[code]) {
    const key = `attendanceErrors.${code}`
    const text = translate(activeLang(), key)
    return text !== key ? text : ATTENDANCE_ERROR_MAP[code]
  }
  // รหัสที่ไม่รู้จัก ใช้ข้อความภาษาไทยจาก Backend (ADR-0004) ก่อนข้อความกลาง
  if (typeof err === 'object' && err?.message) return err.message
  return translate(activeLang(), 'attendanceErrors._fallback')
}

export function toMappedError(err) {
  const raw = err?.code || 'UNKNOWN_ERROR'
  return {
    code: BACKEND_CODE_ALIASES[raw] || raw,
    message: mapAttendanceError(err || { code: raw }),
    errors: err?.errors || {},
  }
}

// ================= Dev Mock Store (In-Memory เท่านั้น, Non-PII, 2 บริษัท) =================

const MOCK_SERVER_ISO = '2026-12-09T09:28:55+07:00'

const MOCK_RULES = {
  work_in_time: '09:30',
  work_out_time: '18:30',
  checkin_open_time: '08:30',
  wifi_alert_from: '07:00',
  late_cutoff_time: '09:40',
  late_threshold_count: 3,
  late_cycle: 'calendar_year',
  radius_m: 100,
  work_place: 'office',
  require_attendance: true,
  // dev mock (VITE_USE_DEV_MOCK) ไม่มี Backend ตัดสินสิทธิ์ จึงเปิดเครื่องมือทดสอบเวลาไว้ · เวลาเซิร์ฟเวอร์ และเวลา check in / out ใช้เวลาของวันจากเวลาทดสอบ
  // (17 ธ.ค. 2569 · ดู mockNowHm) ส่วนวันที่และสถานะสายของ mock ไม่เปลี่ยนตามเวลา
  test_tools: true,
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
  late_count: 4,
  absent_half_morning_count: 1,
  exempted_count: 1,
  converted_absences: 1,
  late_remainder: 1,
  total_half_morning_absences: 2,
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
    absent_half: rows.filter((r) => r.status === 'absent_half_morning').length,
    absent: rows.filter((r) => r.status === 'absent').length,
    leave_or_exempted: rows.filter((r) => ['exempted', 'on_leave', 'leave_half_morning'].includes(r.status)).length,
    not_required: rows.filter((r) => r.status === 'not_required').length,
  }
}

// ================= Backend Adapters (แปลงข้อมูลจริงของ Backend Feature 4 ให้ตรงกับรูปแบบที่หน้าจอใช้) =================
// สัญญา API ของ Backend: docs/postman โฟลเดอร์ F04 · เวลาใน Backend เป็น ISO 8601 (Asia/Bangkok) หน้าจอใช้ "HH:MM"

const BACKEND_STATUSES = ['on_time', 'late', 'absent_half_morning']

const CORRECTION_CATEGORY_LABELS = {
  forgot_checkin: 'ลืมบันทึก Check-in / Check-out',
  wrong_time: 'เวลาในระบบไม่ถูกต้อง',
  wifi_gps_issue: 'ระบบ Wi-Fi หรือ GPS ขัดข้อง',
  offsite_work: 'ออกปฏิบัติงานนอกสถานที่',
  other: 'อื่น ๆ',
}

/** "2027-03-01T09:35:12+07:00" → "09:35" (อ่านจากข้อความ ไม่แปลงเขตเวลาของเครื่อง) */
function hhmm(iso) {
  const parsed = parseServerIsoTime(iso)
  return parsed ? `${String(parsed.hours).padStart(2, '0')}:${String(parsed.minutes).padStart(2, '0')}` : null
}

/** สถานะของหน้าจอ: ยกเว้นแล้ว = exempted · แถวว่างจากคำขอแก้เวลา (ยังไม่ check in) = not_checked_in */
function viewStatus(row) {
  if (!row?.status) return 'not_checked_in'
  if (row.is_exempt) return 'exempted'
  return row.status
}

function mapRecord(row) {
  return {
    id: row.id,
    work_date: row.work_date,
    check_in_at: hhmm(row.check_in),
    check_out_at: hhmm(row.check_out),
    // ออกก่อนเวลาเลิกงานของบริษัท (15 ธ.ค. 2569) ไม่มีผลต่อสถานะสายหรือขาด
    is_early_leave: Boolean(row.is_early_leave),
    // มีคำขอออกก่อนเวลาของวันนั้นที่อนุมัติแล้ว (16 ธ.ค. 2569)
    early_leave_approved: Boolean(row.early_leave_approved),
    early_leave_reason: row.early_leave_reason ?? null,
    status: viewStatus(row),
    is_late_exempted: Boolean(row.is_exempt),
    late_exemption_reason: row.is_exempt ? row.exception_note : null,
    location_label: row.location?.name || null,
    office_location_name: row.location?.name || null,
    wifi_ip_masked: row.ip_address || null,
    // check in ผ่านการตรวจ IP ของสำนักงานแล้วจึงบันทึกได้
    wifi_verified: Boolean(row.check_in),
    // Backend ยังไม่เก็บระยะห่าง GPS (er-diagram.md จ.1 ข้อ A1)
    gps_distance_m: null,
    employee_id: row.employee?.id ?? null,
    employee_code: row.employee?.employee_code ?? null,
    full_name: row.employee?.name ?? null,
    team_name: row.employee?.team ?? null,
    // แสดงคำว่า "นักศึกษาฝึกงาน" กำกับชื่อในหน้าลงเวลาพนักงาน (ผู้ใช้สั่ง 22 ธ.ค. 2569)
    is_intern: row.employee?.is_intern === true,
    is_after_cutoff: row.status === 'absent_half_morning',
  }
}

/**
 * แถวลารายวันจาก meta.leaves ของ GET /attendances (ใบลาที่อนุมัติแล้ว ไม่อยู่ในตาราง ATTENDANCE · ผู้ใช้สั่ง 22 ธ.ค. 2569)
 * ใช้รูปแบบเดียวกับ mapRecord ให้ตารางหน้าลงเวลาพนักงานแสดงร่วมกันได้ · status = on_leave
 */
function mapLeaveRow(row) {
  return {
    ...mapRecord({ employee: row.employee }),
    id: row.id,
    work_date: row.work_date,
    status: 'on_leave',
    is_leave_row: true,
    leave_request_id: row.leave_request_id ?? null,
    leave_type: row.leave_type ?? null,
    leave_type_en: row.leave_type_en ?? null,
    leave_period: row.period ?? null,
    leave_start_time: row.start_time ?? null,
    leave_end_time: row.end_time ?? null,
    wifi_verified: false,
  }
}

/**
 * แถวขาดงานรายวันจาก meta.absences ของ GET /attendances (วันทำงานที่ไม่มีการลงเวลาเลย · ผู้ใช้กำหนด 22 ธ.ค. 2569)
 * แยกจากขาดครึ่งเช้า (check in หลังเกณฑ์) · status = absent
 */
function mapAbsentRow(row) {
  return {
    ...mapRecord({ employee: row.employee }),
    id: row.id,
    work_date: row.work_date,
    status: 'absent',
    is_absent_row: true,
    wifi_verified: false,
  }
}

/** แถวรายวันของคนที่ไม่ต้องลงเวลาจาก meta.not_required ของ GET /attendances (ผู้ใช้สั่ง 23 ธ.ค. 2569) · status = not_required */
function mapNotRequiredRow(row) {
  return {
    ...mapRecord({ employee: row.employee }),
    id: row.id,
    work_date: row.work_date,
    status: 'not_required',
    is_not_required_row: true,
    wifi_verified: false,
  }
}

/** ลำดับในวันเดียวกัน: แถวการลงเวลา → ขาดงาน → ลา → ไม่ต้องลงเวลา */
const rowOrder = (r) => (r.is_not_required_row ? 3 : r.is_leave_row ? 2 : r.is_absent_row ? 1 : 0)

/** รวมแถวการลงเวลากับแถวลา แถวขาดงาน และแถวไม่ต้องลงเวลา เรียงวันที่ล่าสุดก่อน */
function mergeLeaveRows(records, extra) {
  return [...records, ...extra].sort((a, b) => {
    if (a.work_date !== b.work_date) return a.work_date < b.work_date ? 1 : -1
    return rowOrder(a) - rowOrder(b)
  })
}

function emptyToday(workDate) {
  return { ...mapRecord({}), id: null, work_date: workDate, status: 'not_checked_in' }
}

/**
 * สถานะของวันนี้ตามที่ระบุไว้เมื่อยังไม่ check in (24 ธ.ค. 2569 · test-plan ML2, RA7) ให้ปุ่มและปฏิทินหน้าลงเวลาขึ้นตรงกัน
 * ลำดับเดียวกับปุ่ม: วันหยุด (หน้าจออ่านจาก rules) → ไม่ต้องลงเวลา → ลาเต็มวันที่อนุมัติแล้ว
 */
function withDesignatedStatus(record, meta) {
  if (record.check_in_at || meta.is_holiday) return record
  if (meta.require_attendance === false) return { ...record, status: 'not_required' }
  if (meta.full_day_leave) return { ...record, status: 'on_leave', leave_type: meta.full_day_leave.leave_type ?? null }
  return record
}

/** นับสรุปรายปีจากประวัติจริง (ตรงตามกติกา: นับเฉพาะรายการที่ไม่ยกเว้น) */
function computeSummary(records) {
  return {
    on_time_count: records.filter((r) => r.status === 'on_time').length,
    late_count: records.filter((r) => r.status === 'late').length,
    absent_half_morning_count: records.filter((r) => r.status === 'absent_half_morning').length,
    exempted_count: records.filter((r) => r.status === 'exempted').length,
  }
}

/**
 * รวมยอดจาก meta.year_summary ของ Backend: late_count = ยอดสายสะสมทั้งปี (ไม่จำกัด)
 * converted_absences = ขาดครึ่งเช้าที่แปลงจากสาย (ทุก late_count_limit ครั้ง = 1) · remainder = สายในรอบที่ยังไม่ครบ
 */
function withYearSummary(summary, yearSummary) {
  if (!yearSummary) return summary
  return {
    ...summary,
    late_count: yearSummary.late_count ?? summary.late_count,
    converted_absences: yearSummary.converted_absences ?? 0,
    late_remainder: yearSummary.remainder ?? 0,
    total_half_morning_absences: yearSummary.total_half_morning_absences ?? summary.absent_half_morning_count,
  }
}

/** กติกาจาก GET /attendances/today (อ่านจาก SYSTEM_SETTING ทุกครั้ง) */
function rulesFromMeta(meta) {
  return {
    work_in_time: meta?.work_in_time ?? null,
    work_out_time: meta?.work_out_time ?? null,
    checkin_open_time: meta?.checkin_open_time ?? null,
    // เวลาแรกที่นับขาดครึ่งเช้าจริงหลังรวมช่วงผ่อนผัน (22 ธ.ค. 2569) · Backend รุ่นเก่าไม่มีค่านี้ใช้ late_threshold
    late_cutoff_time: meta?.half_day_from ?? meta?.late_threshold ?? null,
    late_threshold_count: meta?.year_summary?.late_count_limit ?? null,
    late_cycle: 'calendar_year',
    reminder_at: meta?.reminder_at ?? null,
    // เริ่มแจ้งเตือน Wi-Fi ล่วงหน้าตั้งแต่เวลานี้ถึง work_in_time (24 ธ.ค. 2569) · null = ไม่เตือนล่วงหน้า
    wifi_alert_from: meta?.wifi_alert_from ?? null,
    // วันหยุดตามปฏิทินของพนักงาน: Backend ปิด check in และ check out (HOLIDAY_NO_ATTENDANCE)
    is_holiday: Boolean(meta?.is_holiday),
    holiday_name: meta?.holiday_name ?? null,
    // office = check in ต้องผ่าน Wi-Fi + GPS ของจุดลงเวลา · wfh = Work From Home
    work_place: meta?.work_place ?? 'office',
    // false = Work From Home หรือยกเว้นการลงเวลา: ไม่มีปุ่ม check in และ Backend ปิด check in (17 ธ.ค. 2569)
    require_attendance: meta?.require_attendance !== false,
    // จุด check in ของพนักงาน (ชื่อ พิกัด รัศมี สวิตช์ require_ip / require_gps) · รัศมีแสดงเป็นตัวเลขเมื่อมีจุดเดียว
    checkin_locations: meta?.checkin_locations ?? [],
    radius_m: meta?.checkin_locations?.length === 1 ? meta.checkin_locations[0].radius_m : null,
    // เครื่องมือทดสอบเวลา (กำหนดเวลาเอง + รีเซต): เฉพาะ Super admin ทุก environment (Backend ตัดสิน · 22 ธ.ค. 2569)
    test_tools: Boolean(meta?.test_tools),
  }
}

async function fetchMyYear(year, { withLeaves = false } = {}) {
  const res = await api.get(`/v1/attendances/me?year=${Number(year)}`)
  const rows = (res?.data || []).map(mapRecord)
  return withLeaves ? { rows, leaveDays: Array.isArray(res?.meta?.leave_days) ? res.meta.leave_days : [] } : rows
}

/**
 * วันลาที่อนุมัติแล้ว (meta.leave_days · test-plan ML1) เป็นแถว status on_leave ให้ปฏิทินหน้าลงเวลา
 * วันที่มีแถวการลงเวลาอยู่แล้ว (เช่น ลาครึ่งวันแล้วมาทำงาน) ใช้แถวการลงเวลาเดิมและแนบข้อมูลการลาไว้
 */
function mergeLeaveDays(rows, leaveDays) {
  const byDate = new Map(rows.map((r) => [String(r.work_date).slice(0, 10), r]))
  const merged = [...rows]
  for (const day of leaveDays) {
    const leave = { leave_type: day.leave_type ?? null, leave_period: day.period ?? null, leave_start_time: day.start_time ?? null, leave_end_time: day.end_time ?? null }
    const existing = byDate.get(day.date)
    if (existing) {
      Object.assign(existing, leave)
      continue
    }
    const row = { id: null, work_date: day.date, check_in_at: null, check_out_at: null, status: 'on_leave', ...leave }
    byDate.set(day.date, row)
    merged.push(row)
  }
  return merged.sort((a, b) => String(b.work_date).localeCompare(String(a.work_date)))
}

function paginate(rows, page, perPage) {
  const total = rows.length
  const lastPage = Math.max(1, Math.ceil(total / perPage))
  const safePage = Math.min(Math.max(1, page), lastPage)
  const start = (safePage - 1) * perPage
  return { data: rows.slice(start, start + perPage), meta: { current_page: safePage, last_page: lastPage, per_page: perPage, total } }
}

function mapCorrection(row) {
  // เหตุผลเก็บเป็นข้อความเดียว "[หมวด] รายละเอียด" (TIME_CORRECTION.reason) แยกกลับเพื่อแสดง
  const match = String(row.reason || '').match(/^\[(.+?)\]\s*(.*)$/s)
  const category = match ? Object.keys(CORRECTION_CATEGORY_LABELS).find((k) => CORRECTION_CATEGORY_LABELS[k] === match[1]) : null
  return {
    id: row.id,
    attendance_id: row.attendance_id,
    work_date: row.work_date,
    original_in_time: hhmm(row.current_check_in),
    original_out_time: hhmm(row.current_check_out),
    requested_in_time: hhmm(row.new_check_in),
    requested_out_time: hhmm(row.new_check_out),
    reason_category: category || 'other',
    // หมวดที่ไม่รู้จักคงข้อความเดิมไว้ทั้งหมด ไม่ให้หายเมื่อแก้แล้วบันทึก (25 ธ.ค. 2569)
    reason_detail: category ? match[2] : row.reason,
    status: row.status,
    // ขั้นอนุมัติตามหน้าตั้งค่าระบบ (25 ธ.ค. 2569) · can_cancel = ยังไม่มีผู้พิจารณา (Backend ตัดสิน)
    approval: row.approval ?? null,
    can_cancel: Boolean(row.can_cancel),
    // แก้คำขอเองได้ก่อนอนุมัติขั้นแรก (Backend ตัดสิน · 25 ธ.ค. 2569)
    can_edit: Boolean(row.can_edit),
    created_at: row.created_at ?? null,
    edited_at: row.edited_at ?? null,
    approver_comment: row.approver_comment ?? null,
    // รูปหลักฐาน [{ id, name }] · ผู้ยื่นเปิดรูปของตนเองได้ที่ GET /me/attachments/{id} (25 ธ.ค. 2569)
    attachments: row.attachments ?? [],
  }
}

// ================= รูปหลักฐานของคำขอแก้เวลาและคำขอออกก่อนเวลา (JPG/PNG ไม่เกิน 5 MB) =================

const EVIDENCE_TYPES = ['image/jpeg', 'image/png']
const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024

/** ตรวจไฟล์รูปก่อนส่ง · คืน key ของข้อความ i18n เมื่อไม่ผ่าน หรือ null เมื่อใช้ได้ (ไม่ได้เลือกไฟล์ถือว่าผ่าน) */
export function evidenceErrorKey(file) {
  if (!file) return null
  if (!EVIDENCE_TYPES.includes(file.type)) return 'timeCorrection.errAttachmentType'
  if (file.size > MAX_EVIDENCE_BYTES) return 'timeCorrection.errAttachmentSize'
  return null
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

/**
 * ตรวจใหม่ว่า IP ปัจจุบันอยู่บน Wi-Fi บริษัทหรือไม่ (ปุ่ม "ตรวจอีกครั้ง" ในแถบเตือนของการ์ด check in · 22 ธ.ค. 2569)
 * คืนจุด check in พร้อม ip_match โดยไม่ดึงประวัติทั้งปีแบบ getTodayAttendance
 */
export async function getCheckinNetworkStatus() {
  if (isDevMockEnabled) {
    await delay(120)
    return MOCK_RULES.checkin_locations ?? []
  }
  const res = await api.get('/v1/attendances/today')
  return res?.meta?.checkin_locations ?? []
}

export async function getTodayAttendance() {
  if (isDevMockEnabled) {
    await delay(120)
    return {
      data: { ...mockToday },
      meta: {
        // ใช้เวลาทดสอบเป็นเวลาเซิร์ฟเวอร์เหมือน Backend (X-Dev-Now) การ์ดจึงสร้างใหม่และนับชั่วโมงทำงานตามเวลาทดสอบ
        server_time: testClockIso() || MOCK_SERVER_ISO,
        calendar_year: 2026,
        summary: { ...mockMySummary },
        rules: { ...MOCK_RULES },
      },
    }
  }
  const res = await api.get('/v1/attendances/today')
  const meta = res?.meta || {}
  const year = Number(String(meta.date || '').slice(0, 4)) || null
  // สรุปรายปีนับจากประวัติจริงของปีนั้น (ตรงยอดกับหน้าประวัติ)
  const records = year ? await fetchMyYear(year) : []
  return {
    data: withDesignatedStatus(res?.data ? mapRecord(res.data) : emptyToday(meta.date || null), meta),
    meta: {
      server_time: meta.server_time,
      calendar_year: year,
      summary: withYearSummary(computeSummary(records), meta.year_summary),
      rules: rulesFromMeta(meta),
      year_summary: meta.year_summary ?? null,
    },
  }
}

/**
 * Dev Mock: เวลา 'HH:MM' ที่ใช้บันทึก check in / out · ใช้เวลาทดสอบเมื่อเปิดอยู่ (17 ธ.ค. 2569) ไม่เปิดใช้ค่าคงที่เดิม
 * mock ใช้เฉพาะเวลาของวัน ไม่เปลี่ยนวันที่และไม่คำนวณสถานะสายใหม่
 */
function mockNowHm(fallback) {
  const now = testClockNow()
  return now ? now.slice(11, 16) : fallback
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
      check_in_at: mockNowHm('09:29'),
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
  // เวลาบันทึกตามเซิร์ฟเวอร์เท่านั้น ส่งเฉพาะพิกัด (accuracy_m ไม่ได้ใช้ใน Backend)
  void accuracy_m
  const res = await api.post('/v1/attendances/check-in', { latitude, longitude })
  const today = await getTodayAttendance()
  return { data: mapRecord(res.data), meta: today.meta, message: res.message }
}

/**
 * check out กดได้ทุกเวลาหลัง check in และไม่บังคับเหตุผล (16 ธ.ค. 2569) · ก่อนเวลาเลิกงานของบริษัท Backend บันทึก is_early_leave เอง
 * reason ส่งได้แต่ไม่บังคับ (หน้าจอไม่ถาม) · ไม่ตรวจตำแหน่ง (ยืนยัน 10 ธ.ค. 2569)
 */
export async function checkOut({ reason } = {}) {
  if (isDevMockEnabled) {
    await delay(160)
    if (!mockToday.check_in_at) {
      throw new ApiError({
        status: 409,
        code: 'NOT_CHECKED_IN',
        message: mapAttendanceError({ code: 'NOT_CHECKED_IN' }),
      })
    }
    const outHm = mockNowHm('18:32')
    // เหมือน Backend (L20): เวลาออกต้องไม่ก่อนเวลาเข้า
    if (outHm < mockToday.check_in_at) {
      throw new ApiError({
        status: 422,
        code: 'CHECK_OUT_BEFORE_CHECK_IN',
        message: `เวลาออกงานต้องไม่ก่อนเวลาเข้างาน (เข้างาน ${mockToday.check_in_at} น.) หากใช้เครื่องมือทดสอบเวลา กรุณาตั้งเวลาทดสอบให้หลังเวลาเข้างาน`,
      })
    }
    mockToday = {
      ...mockToday,
      check_out_at: outHm,
    }
    mockMyHistory = mockMyHistory.map((item) =>
      item.id === mockToday.id ? { ...item, check_out_at: mockToday.check_out_at } : item,
    )
    return {
      data: { ...mockToday },
      message: 'บันทึกเวลาออกงานเรียบร้อยแล้ว',
    }
  }
  const trimmed = String(reason ?? '').trim()
  const res = await api.post('/v1/attendances/check-out', trimmed ? { reason: trimmed } : {})
  return { data: mapRecord(res.data), message: res.message }
}

/**
 * เครื่องมือทดสอบ check in / check out แบบไม่บันทึกข้อมูล (SA, Admin, HR · 15 ธ.ค. 2569)
 * Backend ใช้ IP จริงที่เห็นและพิกัดที่ส่งไป ตรวจด้วยตรรกะเดียวกับการลงเวลาจริง
 * company_id ใช้ได้เฉพาะ Super admin (Admin และ HR ทดสอบได้เฉพาะบริษัทตน)
 */
export async function testCheckinPoint({ latitude = null, longitude = null, company_id = null } = {}) {
  const body = { latitude, longitude }
  if (company_id) body.company_id = Number(company_id)
  const res = await api.post('/v1/attendances/test', body)
  return res?.data ?? null
}

/**
 * เครื่องมือทดสอบเวลา: ลบการลงเวลาของวันที่ทดสอบ (ตามเวลาจำลองถ้าตั้งไว้) ของผู้ใช้เอง (16 ธ.ค. 2569)
 * ใช้ได้เมื่อ rules.test_tools = true · ผู้ไม่มีสิทธิ์ได้ 404 · Backend บันทึก AUDIT_LOG ทุกครั้งที่ลบ
 */
export async function resetTestAttendance() {
  if (isDevMockEnabled) {
    await delay(120)
    const deleted = mockToday.check_in_at ? 1 : 0
    mockToday = { ...mockToday, id: null, check_in_at: null, check_out_at: null, status: 'not_checked_in' }
    return { message: deleted ? 'ล้างการลงเวลาแล้ว' : 'ยังไม่มีการลงเวลา', data: { deleted } }
  }
  return api.post('/v1/dev/attendances/reset-today')
}

/**
 * ติดตามตำแหน่งต่อเนื่องก่อน check in (สถานะ GPS ในหน้าต่างเงื่อนไข และตำแหน่งล่าสุดให้ปุ่ม check in) · คืนฟังก์ชันหยุดติดตาม
 * onUpdate ได้ { latitude, longitude, accuracy_m, at } ทุกครั้งที่อุปกรณ์ส่งค่าใหม่ (ไม่ทิ้งค่าหยาบ ให้หน้าจอแสดงความแม่นยำเอง)
 * onError ได้ ApiError รหัส GPS_* แบบเดียวกับ getCurrentGpsPosition
 */
export function watchLivePosition(onUpdate, onError) {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    onError?.(new ApiError({ status: 0, code: 'GPS_UNAVAILABLE', message: mapAttendanceError({ code: 'GPS_UNAVAILABLE' }) }))
    return () => {}
  }
  const id = navigator.geolocation.watchPosition(
    (position) => {
      onUpdate({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy_m: Math.round(position.coords.accuracy || 0),
        at: Date.now(),
      })
    },
    (geoError) => {
      const code = geoError?.code === 1 ? 'GPS_PERMISSION_DENIED' : geoError?.code === 3 ? 'GPS_TIMEOUT' : 'GPS_UNAVAILABLE'
      onError?.(new ApiError({ status: 0, code, message: mapAttendanceError({ code }) }))
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 },
  )
  return () => navigator.geolocation.clearWatch(id)
}

// include_leaves: เติมวันลาที่อนุมัติแล้วเป็นแถว on_leave (ใช้กับปฏิทินหน้าลงเวลา · ตารางประวัติและยอดสรุปไม่รวม)
export async function listMyAttendance({ month = '', status = '', page = 1, per_page = 10, include_leaves = false } = {}) {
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

  // Backend ส่งประวัติทั้งปี (GET /attendances/me?year=) จึงกรองเดือน สถานะ และแบ่งหน้าที่นี่
  let year = Number(String(month || '').slice(0, 4))
  if (!year) {
    const today = await api.get('/v1/attendances/today')
    year = Number(String(today?.meta?.date || '').slice(0, 4))
  }
  const { rows, leaveDays } = await fetchMyYear(year, { withLeaves: true })
  const all = rows.filter((r) => r.status !== 'not_checked_in')
  const listed = include_leaves ? mergeLeaveDays(all, leaveDays) : all
  let filtered = month ? listed.filter((r) => String(r.work_date).startsWith(month)) : listed
  if (status) filtered = filtered.filter((r) => r.status === status)
  const pageResult = paginate(filtered, page, per_page)
  return { data: pageResult.data, meta: { ...pageResult.meta, summary: computeSummary(all) } }
}

export async function listMyTimeCorrections({ status = '', page = 1, per_page = 10 } = {}) {
  if (isDevMockEnabled) {
    await delay(110)
    let filtered = mockMyCorrections.map((c) => ({
      ...c,
      can_cancel: c.status === 'pending',
      can_edit: c.status === 'pending',
      edited_at: c.edited_at ?? null,
      attachments: c.attachments ?? [],
    }))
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

  // GET /time-corrections คืนเฉพาะคำขอของตนเอง เรียงล่าสุดก่อน
  const res = await api.get('/v1/time-corrections?per_page=100')
  const all = (res?.data || []).map(mapCorrection)
  const filtered = status ? all.filter((c) => c.status === status) : all
  const pageResult = paginate(filtered, page, per_page)
  return {
    data: pageResult.data,
    // คำขอที่ผู้อนุมัติขอเหตุผลเพิ่มยังไม่จบ จึงนับเป็นคำขอค้างด้วย (เกณฑ์เดียวกับหน้าใบลา)
    meta: { ...pageResult.meta, pending_count: all.filter((c) => c.status === 'pending' || c.status === 'need_reason').length },
  }
}

/** ชี้แจงเหตุผลเพิ่มเมื่อผู้อนุมัติขอ (PATCH /time-corrections/{id}/reason · 24 ธ.ค. 2569) · คงหมวดเหตุผลเดิมไว้หน้าข้อความ */
export async function editTimeCorrectionReason(correction, reasonDetail) {
  const detail = String(reasonDetail || '').trim()
  if (isDevMockEnabled) {
    await delay(140)
    mockMyCorrections = mockMyCorrections.map((c) =>
      c.id === correction.id ? { ...c, reason_detail: detail, status: 'pending', edited_at: MOCK_SERVER_ISO } : c,
    )
    return { data: mockMyCorrections.find((c) => c.id === correction.id), message: 'ส่งเหตุผลเพิ่มเติมแล้ว รอการอนุมัติ' }
  }
  const res = await api.patch(`/v1/time-corrections/${Number(correction.id)}/reason`, {
    reason: correctionReasonText(correction.reason_category, detail),
  })
  return { data: mapCorrection(res.data), message: res.message }
}

/** Backend เก็บเหตุผลเป็นข้อความเดียว จึงรวมหมวดกับรายละเอียดเป็น "[หมวด] รายละเอียด" */
function correctionReasonText(category, detail) {
  const label = CORRECTION_CATEGORY_LABELS[category] || CORRECTION_CATEGORY_LABELS.other
  return `[${label}] ${String(detail || '').trim()}`
}

/** ชื่อช่องของ Backend → ชื่อช่องในฟอร์มขอแก้เวลา */
function toCorrectionFormError(err) {
  const e = err?.errors || {}
  return new ApiError({
    status: err?.status,
    code: err?.code,
    message: err?.message,
    errors: {
      ...(e.work_date ? { work_date: e.work_date } : {}),
      ...(e.new_check_in ? { requested_in_time: e.new_check_in } : {}),
      ...(e.new_check_out ? { requested_out_time: e.new_check_out } : {}),
      ...(e.reason ? { reason_detail: e.reason } : {}),
      ...(e.evidence ? { attachment: e.evidence } : {}),
    },
  })
}

/**
 * แก้คำขอแก้เวลาของตนเองก่อนอนุมัติขั้นแรก (POST /time-corrections/{id}/edit · 25 ธ.ค. 2569) · แก้วันที่ไม่ได้
 * ช่องเวลาที่ว่างไม่ถูกส่ง = ไม่ขอแก้ฝั่งนั้น · ไม่ส่งรูป = ใช้รูปเดิม
 */
export async function editTimeCorrection(id, form) {
  if (isDevMockEnabled) {
    await delay(160)
    const target = mockMyCorrections.find((c) => c.id === Number(id))
    if (target?.status !== 'pending') {
      throw new ApiError({ status: 409, code: 'REQUEST_NOT_EDITABLE', message: 'คำขอนี้ได้รับการพิจารณาแล้ว จึงแก้ไขไม่ได้' })
    }
    const updated = {
      ...target,
      requested_in_time: form.requested_in_time || null,
      requested_out_time: form.requested_out_time || null,
      reason_category: form.reason_category,
      reason_detail: form.reason_detail,
      attachments: form.attachment ? [{ id: Date.now(), name: form.attachment.name }] : (target.attachments ?? []),
      edited_at: MOCK_SERVER_ISO,
    }
    mockMyCorrections = mockMyCorrections.map((c) => (c.id === updated.id ? updated : c))
    return { data: updated, message: 'บันทึกการแก้ไขคำขอแล้ว' }
  }
  const fileList = Array.isArray(form.attachments)
    ? form.attachments.filter(Boolean)
    : form.attachment
      ? [form.attachment]
      : []
  const primaryFile = fileList[0] || null
  const body = new FormData()
  if (form.requested_in_time) body.append('new_check_in', form.requested_in_time)
  if (form.requested_out_time) body.append('new_check_out', form.requested_out_time)
  body.append('reason', correctionReasonText(form.reason_category, form.reason_detail))
  if (primaryFile) body.append('evidence', primaryFile)
  if (fileList.length > 1) {
    for (const f of fileList) body.append('evidences[]', f)
  }
  try {
    const res = await api.post(`/v1/time-corrections/${Number(id)}/edit`, body)
    return { data: mapCorrection(res.data), message: res.message }
  } catch (err) {
    throw toCorrectionFormError(err)
  }
}

export async function createTimeCorrection(payload) {
  const fileList = Array.isArray(payload.attachments)
    ? payload.attachments.filter(Boolean)
    : payload.attachment
      ? [payload.attachment]
      : []
  const primaryFile = fileList[0] || null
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
      attachments: fileList.map((f, i) => ({ id: Date.now() + i, name: f.name })),
    }
    mockMyCorrections = [created, ...mockMyCorrections]
    return {
      data: created,
      message: 'ส่งคำขอแก้ไขเวลาเรียบร้อยแล้ว',
    }
  }
  try {
    const reasonText = correctionReasonText(payload.reason_category, payload.reason_detail)
    let body
    if (primaryFile) {
      body = new FormData()
      body.append('work_date', payload.work_date)
      if (payload.requested_in_time) body.append('new_check_in', payload.requested_in_time)
      if (payload.requested_out_time) body.append('new_check_out', payload.requested_out_time)
      body.append('reason', reasonText)
      body.append('evidence', primaryFile)
      if (fileList.length > 1) {
        for (const f of fileList) body.append('evidences[]', f)
      }
    } else {
      body = {
        work_date: payload.work_date,
        new_check_in: payload.requested_in_time || null,
        new_check_out: payload.requested_out_time || null,
        reason: reasonText,
      }
    }
    const res = await api.post('/v1/time-corrections', body)
    return { data: mapCorrection(res.data), message: res.message }
  } catch (err) {
    throw toCorrectionFormError(err)
  }
}

/** ถอนคำขอที่ยังรออนุมัติ (DELETE /time-corrections/{id}) */
export async function cancelTimeCorrection(id) {
  if (isDevMockEnabled) {
    await delay(120)
    mockMyCorrections = mockMyCorrections.filter((c) => c.id !== Number(id))
    return { message: 'ยกเลิกคำขอแก้เวลาแล้ว' }
  }
  return api.delete(`/v1/time-corrections/${Number(id)}`)
}

export async function listAdminAttendance({
  q = '',
  // employee_id: เฉพาะพนักงานคนเดียว (หน้าต่างประวัติการเช็คอินของอันดับใน Dashboard)
  employee_id = '',
  company_id = '',
  team_id = '',
  status = '',
  date_from = '',
  date_to = '',
  page = 1,
  per_page = 20,
  // all: ดึงทุกแถวในช่วงวันที่ ไม่แบ่งหน้า (หน้าลงเวลาพนักงาน · ผู้ใช้สั่ง 22 ธ.ค. 2569)
  all = false,
  actorRole = '',
  actorCompanyId = null,
} = {}) {
  if (isDevMockEnabled) {
    await delay(140)
    if (all) {
      page = 1
      per_page = Number.MAX_SAFE_INTEGER
    }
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
    if (employee_id) {
      filtered = filtered.filter((r) => Number(r.employee_id) === Number(employee_id))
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

  // ขอบเขตบริษัทตาม role ตรวจที่ Backend (ADR-0006) จึงไม่ใช้ actorRole / actorCompanyId
  void actorRole
  void actorCompanyId
  const base = new URLSearchParams()
  if (q) base.set('q', q)
  if (employee_id) base.set('employee_id', String(employee_id))
  if (company_id) base.set('company_id', String(company_id))
  if (team_id) base.set('team_id', String(team_id))
  if (date_from) base.set('date_from', date_from)
  if (date_to) base.set('date_to', date_to)

  const listParams = new URLSearchParams(base)
  if (status === 'exempted') {
    listParams.set('exempt', '1')
  } else if (BACKEND_STATUSES.includes(status)) {
    listParams.set('status', status)
    listParams.set('exempt', '0')
  } else if (status === 'on_leave') {
    // ลาครึ่งเช้าแล้วมาทำงานช่วงบ่ายเป็นแถวการลงเวลา แสดงรวมกับตัวกรอง "ลา" (24 ธ.ค. 2569 · test-plan ML3)
    listParams.set('status', 'leave_half_morning')
    listParams.set('exempt', '0')
  }
  if (all) {
    listParams.set('all', '1')
  } else {
    listParams.set('page', String(page))
    listParams.set('per_page', String(per_page))
  }
  // ลา (ผู้ใช้สั่ง 22 ธ.ค. 2569): ใช้ meta.leaves ของคำขอ KPI (ไม่กรองสถานะ) จึงไม่ต้องเรียกรายการแยก
  // ขาดงานทั้งวันไม่อยู่ใน ATTENDANCE (er-diagram.md จ.1 ข้อ A1) ใช้ meta.absences ของคำขอ KPI เช่นเดียวกับลา
  const leaveOnly = status === 'on_leave'
  const unsupported = Boolean(status) && status !== 'exempted' && !leaveOnly && !BACKEND_STATUSES.includes(status)

  const kpiParams = new URLSearchParams(base)
  // KPI นับจากทุกแถวในช่วงวันที่ (เดิมนับได้แค่ 100 แถวแรก)
  kpiParams.set('all', '1')
  const [listRes, kpiRes] = await Promise.all([
    unsupported ? Promise.resolve({ data: [], meta: { current_page: 1, last_page: 1, total: 0 } }) : api.get(`/v1/attendances?${listParams}`),
    api.get(`/v1/attendances?${kpiParams}`),
  ])
  const leaveRows = (kpiRes?.meta?.leaves || []).map(mapLeaveRow)
  // แถวลาแสดงเมื่อไม่กรองสถานะ หรือกรองสถานะ "ลา" · กรองสถานะอื่นไม่แสดง
  const listedLeaves = !status || leaveOnly ? leaveRows : []
  // ขาดงานทั้งวัน (22 ธ.ค. 2569): แสดงเมื่อไม่กรองสถานะ หรือกรองสถานะ "ขาดงาน"
  const absentRows = (kpiRes?.meta?.absences || []).map(mapAbsentRow)
  const listedAbsences = !status || status === 'absent' ? absentRows : []
  // ไม่ต้องลงเวลา (23 ธ.ค. 2569): แสดงเมื่อไม่กรองสถานะ หรือกรองสถานะ "ไม่ต้องลงเวลา"
  const notRequiredRows = (kpiRes?.meta?.not_required || []).map(mapNotRequiredRow)
  const listedNotRequired = !status || status === 'not_required' ? notRequiredRows : []

  const lateCounts = { ...(kpiRes?.meta?.late_count_ytd || {}), ...(listRes?.meta?.late_count_ytd || {}) }
  // ขาดครึ่งเช้าจากการเข้าตั้งแต่ late_threshold ของปี (ไม่รวมที่ยกเว้น) แยกจากยอดสาย
  const absentCounts = {
    ...(kpiRes?.meta?.absent_half_morning_ytd || {}),
    ...(listRes?.meta?.absent_half_morning_ytd || {}),
  }
  const withYearCounts = (row) => ({
    ...row,
    late_count_ytd: lateCounts[row.employee_id] ?? 0,
    absent_half_morning_ytd: absentCounts[row.employee_id] ?? 0,
  })
  const records = (listRes?.data || []).map((row) => withYearCounts(mapRecord(row)))
  const data = mergeLeaveRows(records, [...listedLeaves, ...listedAbsences, ...listedNotRequired].map(withYearCounts))
  const kpiRows = (kpiRes?.data || []).map(mapRecord)

  return {
    data,
    meta: {
      current_page: listRes?.meta?.current_page || 1,
      last_page: listRes?.meta?.last_page || 1,
      per_page,
      total: (listRes?.meta?.total || 0) + listedLeaves.length + listedAbsences.length + listedNotRequired.length,
      kpi: {
        on_time: kpiRows.filter((r) => r.status === 'on_time').length,
        late: kpiRows.filter((r) => r.status === 'late').length,
        absent_half: kpiRows.filter((r) => r.status === 'absent_half_morning').length,
        absent: absentRows.length,
        // ลา (วันลาที่อนุมัติแล้วและไม่ได้ลงเวลา + ลาครึ่งเช้าที่มาทำงานช่วงบ่าย) + ได้รับยกเว้นสาย
        leave_or_exempted: kpiRows.filter((r) => r.status === 'exempted' || r.status === 'leave_half_morning').length + leaveRows.length,
        not_required: notRequiredRows.length,
      },
      rules: {
        late_threshold_count: kpiRes?.meta?.late_count_limit ?? null,
        late_cycle: 'calendar_year',
      },
    },
  }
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
  try {
    const res = await api.post(`/v1/attendances/${Number(attendanceId)}/exempt`, { reason: String(reason || '').trim() || null })
    return { data: mapRecord(res.data), message: res.message }
  } catch (err) {
    // หลังเวลาตัดขาดครึ่งเช้า Backend บังคับเหตุผล (422 ที่ช่อง reason) → รหัสที่หน้าต่างยกเว้นสายใช้
    if (err?.status === 422 && err?.errors?.reason) {
      throw new ApiError({ status: 422, code: 'EXEMPTION_REASON_REQUIRED', message: err.message, errors: err.errors })
    }
    throw err
  }
}

/**
 * ล้างข้อมูลการลงเวลา (Super admin เท่านั้น · 17 ธ.ค. 2569 · ตรวจสิทธิ์ที่ Backend)
 * ตัวกรอง (22 ธ.ค. 2569 · test-plan AP5–AP7): all_dates = ทุกช่วงเวลา · statuses · employee_ids · types (ว่าง = ทั้งหมด)
 * dry_run = true นับจำนวนที่จะถูกลบโดยไม่ลบ · การลบจริงส่ง confirm = true
 * คืน { data: { all_dates, date_from, date_to, company_id, company_name, employee_ids, statuses, types, absence_range, attendances, time_corrections, early_leave_requests }, message }
 * absence_range = { from, to } ช่วงที่จะไม่นับขาดงานหลังล้าง (22 ธ.ค. 2569 · test-plan AP8–AP10) หรือ null
 * statuses เพิ่ม absent (ขาดงาน) และ leave (ลา) · types เพิ่ม leave_requests และ data มี leave_requests (test-plan AP11)
 */
export async function purgeAttendance({
  date_from,
  date_to,
  company_id = '',
  all_dates = false,
  statuses = [],
  employee_ids = [],
  types = [],
  dry_run = false,
}) {
  if (isDevMockEnabled) {
    await delay(160)
    if (!all_dates && (!date_from || !date_to || date_to < date_from)) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_FAILED',
        message: 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
        errors: !date_from || !date_to ? { date_from: ['กรุณาเลือกวันที่เริ่ม'] } : { date_to: ['วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม'] },
      })
    }
    const removesAttendance = types.length === 0 || types.includes('attendances')
    const inScope = (r) =>
      removesAttendance &&
      (all_dates || (r.work_date >= date_from && r.work_date <= date_to)) &&
      (!company_id || Number(r.company_id) === Number(company_id)) &&
      (statuses.length === 0 || statuses.includes(r.status)) &&
      (employee_ids.length === 0 || employee_ids.map(Number).includes(Number(r.employee_id)))
    const count = mockAdminRecords.filter(inScope).length
    if (!dry_run) {
      mockAdminRecords = mockAdminRecords.filter((r) => !inScope(r))
      // การลงเวลาวันนี้ของผู้ใช้จำลอง (บริษัท 1) อยู่ในช่วงที่ล้าง: การ์ด check in กลับเป็นยังไม่ check in เหมือน Backend จริงที่ลบแถวแล้ว
      if (inScope({ work_date: mockToday.work_date, company_id: 1, status: mockToday.status, employee_id: mockToday.employee_id })) {
        mockToday = { ...mockToday, id: null, check_in_at: null, check_out_at: null, status: 'not_checked_in' }
      }
    }
    const data = {
      all_dates,
      date_from: all_dates ? null : date_from,
      date_to: all_dates ? null : date_to,
      company_id: company_id ? Number(company_id) : null,
      company_name: null,
      employee_ids,
      statuses,
      types,
      absence_range: null,
      attendances: count,
      time_corrections: 0,
      early_leave_requests: 0,
      leave_requests: 0,
    }
    return dry_run ? { data } : { data, message: `ล้างข้อมูลการลงเวลาแล้ว ${count} รายการ` }
  }

  const body = all_dates ? { all_dates: true } : { date_from, date_to }
  if (company_id) body.company_id = Number(company_id)
  if (statuses.length) body.statuses = statuses
  if (employee_ids.length) body.employee_ids = employee_ids.map(Number)
  if (types.length) body.types = types
  if (dry_run) body.dry_run = true
  else body.confirm = true
  return api.post('/v1/attendances/purge', body)
}
