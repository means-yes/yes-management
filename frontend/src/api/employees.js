import { getMe, isDevMockEnabled } from './auth.js'
import { api, ApiError, apiRequest } from './client.js'
import {
  listCompanies,
  listOfficeLocations,
  listPositions,
  listTeams,
} from './organization.js'
import { getSystemSettings } from './settings.js'

// ================= ตัวเลือกของฟอร์มพนักงาน (Feature 3) =================
// รายการตัวเลือกมาจาก Backend ที่เดียว (GET /v1/employees/options · App\Support\Employees\EmployeeOptions)
// เพื่อให้ 2 ฝั่งใช้รายการชุดเดียวกัน ไม่ hard-code ในหน้าจอ · โหลดครั้งเดียวต่อการเปิดแอปแล้วเก็บไว้ในหน่วยความจำ
// หน้าจอใช้ชื่อภาษาไทย (label) เป็นค่าในฟอร์ม และแปลงเป็นรหัสตอนส่ง Backend ด้วยตารางที่สร้างจากรายการนี้

// ใช้เฉพาะโหมดข้อมูลจำลอง (VITE_USE_DEV_MOCK=true) ที่ไม่มี Backend · ค่าเท่ากับ EmployeeOptions ของ Backend
const MOCK_OPTIONS = {
  nationality_types: [
    { value: 'thai', label: 'คนไทย' },
    { value: 'foreign', label: 'ชาวต่างชาติ' },
  ],
  title_prefixes: ['นาย', 'นาง', 'นางสาว', 'Mr.', 'Ms.', 'Mrs.'].map((v) => ({ value: v, label: v })),
  genders: [
    { value: 'male', label: 'ชาย' },
    { value: 'female', label: 'หญิง' },
    { value: 'other', label: 'อื่น ๆ' },
  ],
  job_levels: [
    { value: 'ceo', label: 'ประธานเจ้าหน้าที่บริหาร / CEO' },
    { value: 'director', label: 'ผู้อำนวยการ / Director' },
    { value: 'manager', label: 'ผู้จัดการ / Manager' },
    { value: 'team_lead', label: 'หัวหน้าทีม / Team Lead' },
    { value: 'staff', label: 'พนักงาน' },
  ],
  employee_types: [
    { value: 'permanent', label: 'พนักงานประจำ' },
    { value: 'part_time', label: 'พนักงานพาร์ตไทม์' },
    { value: 'probationary', label: 'พนักงานทดลองงาน' },
    { value: 'intern', label: 'นักศึกษาฝึกงาน' },
    { value: 'contract', label: 'พนักงานสัญญาจ้าง' },
  ],
  employment_types: [
    { value: 'hourly', label: 'รายชั่วโมง' },
    { value: 'daily', label: 'รายวัน' },
    { value: 'monthly', label: 'รายเดือน' },
  ],
  manpower_types: [
    { value: 'new', label: 'ใหม่' },
    { value: 'replacement', label: 'ทดแทน' },
  ],
  end_reasons: [
    { value: 'resigned', label: 'ลาออก' },
    { value: 'contract_end', label: 'สิ้นสุดสัญญาจ้าง' },
    { value: 'probation_failed', label: 'ไม่ผ่านทดลองงาน' },
    { value: 'terminated', label: 'เลิกจ้าง' },
  ],
  work_places: [
    { value: 'office', label: 'บริษัทที่สังกัด' },
    { value: 'wfh', label: 'Work From Home' },
  ],
}

let optionsPromise = null

/** ตัวเลือกทุกชุดของฟอร์มพนักงาน { nationality_types, title_prefixes, genders, job_levels, employee_types, employment_types, manpower_types, end_reasons, work_places } แต่ละชุดเป็น [{ value, label }] */
export function loadEmployeeOptions() {
  if (isDevMockEnabled) {
    applyOptions(MOCK_OPTIONS)
    return Promise.resolve(MOCK_OPTIONS)
  }
  if (!optionsPromise) {
    optionsPromise = api
      .get('/v1/employees/options')
      .then((res) => {
        const options = res?.data || {}
        applyOptions(options)
        return options
      })
      .catch((err) => {
        // ให้ลองโหลดใหม่ได้ในครั้งถัดไป
        optionsPromise = null
        throw err
      })
  }
  return optionsPromise
}

// บทบาทเริ่มต้นตอนเพิ่มพนักงานหรือรับกลับเข้าทำงาน กำหนดได้เฉพาะ EMP และ LEAD (ADR-0006 · Backend ตรวจซ้ำ)
// Admin และ Super admin แต่งตั้งได้จากหน้าบัญชีผู้ใช้เท่านั้น
export const CREATE_ACCOUNT_ROLE_OPTIONS = [
  { value: 'EMP', label: 'Employee · พนักงานทั่วไป' },
  { value: 'LEAD', label: 'Lead · หัวหน้าทีม' },
]

/** ชื่อของรหัสในชุดตัวเลือก (ไม่พบคืนรหัสเดิม) */
export function optionLabel(list, value) {
  return (list || []).find((o) => o.value === value)?.label ?? value
}

// ================= Error Code Mapping (ADR-0004: ตรวจจาก error.code เท่านั้น) =================

const EMPLOYEE_ERROR_MESSAGES = {
  VALIDATION_ERROR: 'กรุณาตรวจสอบข้อมูลที่กรอกให้ครบถ้วนและถูกต้อง',
  VALIDATION_FAILED: 'กรุณาตรวจสอบข้อมูลที่กรอกให้ครบถ้วนและถูกต้อง',
  DUPLICATE_NATIONAL_ID: 'เลขประจำตัวประชาชนนี้มีอยู่ในระบบแล้ว กรุณาตรวจสอบอีกครั้ง',
  DUPLICATE_PASSPORT_NO: 'เลขหนังสือเดินทางนี้มีอยู่ในระบบแล้ว กรุณาตรวจสอบอีกครั้ง',
  DUPLICATE_EMAIL: 'อีเมลบริษัทนี้ถูกใช้งานแล้วในระบบ กรุณาใช้อีเมลอื่น',
  INVALID_ROLE_ASSIGNMENT: 'ขั้นตอนเพิ่มพนักงานกำหนดบทบาทเริ่มต้นได้เฉพาะ Employee หรือ Lead เท่านั้น',
  INVALID_WORK_TIME_RANGE: 'เวลาเข้างานรายบุคคลอยู่นอกช่วงเวลาที่บริษัทกำหนด กรุณาตรวจสอบอีกครั้ง',
  EMPLOYEE_CODE_EXHAUSTED: 'ไม่สามารถสร้างรหัสพนักงานใหม่ได้ในขณะนี้ กรุณาติดต่อผู้ดูแลระบบ',
  EMPLOYEE_NOT_FOUND: 'ไม่พบข้อมูลพนักงานที่ต้องการ กรุณารีเฟรชหน้าจอแล้วลองใหม่อีกครั้ง',
  NOT_FOUND: 'ไม่พบข้อมูลพนักงานที่ต้องการ กรุณารีเฟรชหน้าจอแล้วลองใหม่อีกครั้ง',
  PROFILE_NOT_FOUND: 'ไม่พบข้อมูลพนักงานที่ผูกกับบัญชีผู้ใช้ของท่าน กรุณาติดต่อฝ่าย HR',
  EMPLOYEE_ALREADY_RESIGNED: 'พนักงานรายนี้มีสถานะลาออกแล้ว ไม่สามารถดำเนินการซ้ำได้',
  ALREADY_RESIGNED: 'พนักงานรายนี้มีสถานะลาออกแล้ว ไม่สามารถดำเนินการซ้ำได้',
  CANNOT_RESIGN_SELF: 'ไม่สามารถบันทึกการลาออกให้กับบัญชีของตนเองได้',
  FORBIDDEN_ROLE: 'บัญชีของท่านไม่มีสิทธิ์ดำเนินการในส่วนนี้',
  FORBIDDEN: 'บัญชีของท่านไม่มีสิทธิ์ดำเนินการในส่วนนี้',
  FORBIDDEN_COMPANY_SCOPE: 'ท่านไม่มีสิทธิ์เข้าถึงหรือแก้ไขข้อมูลพนักงานนอกขอบเขตบริษัทของตน',
  UNAUTHENTICATED: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
  CSRF_TOKEN_MISMATCH: 'หน้าเว็บหมดอายุ กรุณารีเฟรชหน้าจอแล้วลองใหม่อีกครั้ง',
  INVALID_AVATAR_TYPE: 'รองรับเฉพาะไฟล์รูปภาพ .jpg, .jpeg, .png หรือ .webp เท่านั้น',
  AVATAR_TOO_LARGE: 'ขนาดไฟล์รูปภาพต้องไม่เกิน 2 MB',
  BACKEND_UNAVAILABLE: 'ไม่สามารถเชื่อมต่อกับระบบได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
  NETWORK_ERROR: 'ไม่สามารถเชื่อมต่อกับระบบได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
}

export function getEmployeeErrorMessage(error) {
  const code = typeof error === 'object' && error !== null ? error.code : null
  if (code && EMPLOYEE_ERROR_MESSAGES[code]) {
    return EMPLOYEE_ERROR_MESSAGES[code]
  }
  return 'ระบบไม่สามารถดำเนินการได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง'
}

export function normalizeEmployeeError(error) {
  const code =
    typeof error === 'object' && error !== null ? error.code || 'UNKNOWN_ERROR' : 'UNKNOWN_ERROR'
  const status = typeof error === 'object' && error !== null ? error.status ?? 0 : 0
  const errors = typeof error === 'object' && error !== null && error.errors ? error.errors : {}
  return {
    code,
    status,
    message: getEmployeeErrorMessage({ code }),
    errors,
  }
}

export function formatAddress(address) {
  if (!address) return 'ไม่ได้ระบุ'
  const parts = [
    address.address_line,
    address.subdistrict,
    address.district,
    address.province,
    address.postal_code,
    address.country && address.country !== 'Thailand' ? address.country : '',
  ]
    .map((p) => String(p || '').trim())
    .filter(Boolean)
  return parts.length > 0 ? parts.join(' ') : 'ไม่ได้ระบุ'
}

// ================= Helpers สำหรับ Masking & Validation =================

function maskNationalId(raw) {
  const digits = String(raw || '').replace(/\D/g, '')
  if (digits.length !== 13) return raw ? 'x-xxxx-xxxxx-xx-x' : null
  return `${digits[0]}-xxxx-xxxxx-${digits.slice(10, 12)}-${digits[12]}`
}

function formatNationalIdDisplay(raw) {
  const digits = String(raw || '').replace(/\D/g, '')
  if (digits.length !== 13) return raw || null
  return `${digits[0]}-${digits.slice(1, 5)}-${digits.slice(5, 10)}-${digits.slice(10, 12)}-${digits[12]}`
}

function maskPassportNo(raw) {
  const clean = String(raw || '').trim()
  if (!clean) return null
  if (clean.length <= 4) return 'xxxx'
  return `${clean.slice(0, 2)}xxxx${clean.slice(-3)}`
}

function maskLicenseNo(raw) {
  const clean = String(raw || '').trim()
  if (!clean) return null
  if (clean.length <= 4) return 'xxxx'
  return `xxxx${clean.slice(-4)}`
}

function normalizeTimeHHmm(value) {
  const s = String(value || '').trim()
  return s.length >= 5 ? s.slice(0, 5) : s
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

// ================= Dev Mock Store (เฉพาะ DEV && VITE_USE_DEV_MOCK=true ในหน่วยความจำเท่านั้น) =================

const MOCK_HOLIDAY_CALENDARS = [
  { id: 1, company_id: 1, name: 'ปฏิทินวันหยุดสำนักงานใหญ่ 2569', year: 2026, status: 'active' },
  { id: 2, company_id: 2, name: 'ปฏิทินวันหยุดสาขารัชดา 2569', year: 2026, status: 'active' },
  { id: 3, company_id: 3, name: 'ปฏิทินวันหยุดบริษัท ตัวอย่าง 2 (2569)', year: 2026, status: 'active' },
]

let nextMockEmployeeId = 9
let nextMockPeriodId = 20

// ข้อมูลสมมติ 100% (Non-PII) ครอบคลุม 2 บริษัท, 5 บทบาท, ไทย/ต่างชาติ, ปกติ/ทดลองงาน/ลาออก, และ held_assets
let mockEmployees = [
  {
    id: 1,
    user_id: 1,
    employee_code: 'YES001',
    status: 'active',
    profile: {
      nationality_type: 'thai',
      title_prefix: 'นาย',
      first_name_th: 'สมชาย',
      last_name_th: 'บริหาร',
      first_name_en: 'Somchai',
      last_name_en: 'Borihan',
      nickname_th: 'ชาย',
      nickname_en: 'Chai',
      birth_date: '1984-03-14',
      gender: 'male',
    },
    sensitive_raw: {
      national_id: '1100000000011',
      passport_no: null,
      license_no: '60001122',
    },
    contact: {
      work_phone: '02-000-1100',
      personal_email: 'sa.personal@example.com',
      personal_phone: '080-000-0001',
      line_id: 'somchai.demo',
    },
    addresses: {
      registered: {
        country: 'Thailand',
        address_line: '100/1 ซ.ตัวอย่าง 1',
        subdistrict: 'คลองเตยเหนือ',
        district: 'วัฒนา',
        province: 'กรุงเทพมหานคร',
        postal_code: '10110',
      },
      current: {
        country: 'Thailand',
        address_line: '100/1 ซ.ตัวอย่าง 1',
        subdistrict: 'คลองเตยเหนือ',
        district: 'วัฒนา',
        province: 'กรุงเทพมหานคร',
        postal_code: '10110',
      },
    },
    emergency_contact: {
      first_name: 'สมศรี',
      last_name: 'บริหาร',
      relationship: 'คู่สมรส',
      phone: '089-000-0001',
    },
    account: {
      id: 1,
      email: 'sa.demo@example.com',
      role: 'SA',
      email_verified: true,
      is_active: true,
    },
    org: {
      company_id: 1,
      company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
      branch: 'สำนักงานใหญ่ (สุขุมวิท)',
      work_address: '99 อาคารตัวอย่าง ชั้น 12 ถ.สุขุมวิท เขตวัฒนา กรุงเทพฯ 10110',
      team_id: 4,
      team_name: 'ทีม HR & Admin',
      position_id: 5,
      position_name: 'Chief Executive Officer',
      location_id: 1,
      location_name: 'สำนักงานใหญ่ บริษัท ตัวอย่าง 1 (สุขุมวิท)',
      job_level: 'ผู้บริหารระดับสูง / CEO',
      start_date: '2021-01-04',
      tenure_label: '5 ปี 3 เดือน',
    },
    employment: {
      supervisor_id: null,
      supervisor_name: 'ไม่มี (ผู้บริหารสูงสุด)',
      calendar_id: 1,
      calendar_name: 'ปฏิทินวันหยุดสำนักงานใหญ่ 2569',
      employee_type: 'พนักงานประจำ',
      employment_type: 'รายเดือน',
      manpower_type: 'ใหม่',
      contract_end_date: null,
      work_in_time: '09:30',
      work_out_time: '18:30',
    },
    probation: {
      is_in_probation: false,
      summary_label: 'ผ่านการทดลองงานแล้ว',
      stages: [],
    },
    employment_periods: [
      {
        period_id: 1,
        company_id: 1,
        company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
        start_date: '2021-01-04',
        end_date: null,
        end_reason: null,
        is_current: true,
      },
    ],
    held_assets: [
      { id: 501, asset_code: 'NB-2026-001', name: 'Laptop Executive 14 (ตัวอย่าง)', category: 'Laptop' },
    ],
  },
  {
    id: 2,
    user_id: 2,
    employee_code: 'YES002',
    status: 'active',
    profile: {
      nationality_type: 'thai',
      title_prefix: 'นางสาว',
      first_name_th: 'สุดา',
      last_name_th: 'อำนวยการ',
      first_name_en: 'Suda',
      last_name_en: 'Amnuaykarn',
      nickname_th: 'ดา',
      nickname_en: 'Da',
      birth_date: '1988-07-20',
      gender: 'female',
    },
    sensitive_raw: {
      national_id: '1100000000022',
      passport_no: null,
      license_no: '60002233',
    },
    contact: {
      work_phone: '02-000-1100',
      personal_email: 'admin.personal@example.com',
      personal_phone: '080-000-0002',
      line_id: 'suda.demo',
    },
    addresses: {
      registered: {
        country: 'Thailand',
        address_line: '22/5 ถ.สุขุมวิท',
        subdistrict: 'พระโขนง',
        district: 'คลองเตย',
        province: 'กรุงเทพมหานคร',
        postal_code: '10110',
      },
      current: {
        country: 'Thailand',
        address_line: '22/5 ถ.สุขุมวิท',
        subdistrict: 'พระโขนง',
        district: 'คลองเตย',
        province: 'กรุงเทพมหานคร',
        postal_code: '10110',
      },
    },
    emergency_contact: {
      first_name: 'สมศักดิ์',
      last_name: 'อำนวยการ',
      relationship: 'บิดา',
      phone: '089-000-0002',
    },
    account: {
      id: 2,
      email: 'admin.demo@example.com',
      role: 'ADMIN',
      email_verified: true,
      is_active: true,
    },
    org: {
      company_id: 1,
      company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
      branch: 'สำนักงานใหญ่ (สุขุมวิท)',
      work_address: '99 อาคารตัวอย่าง ชั้น 12 ถ.สุขุมวิท เขตวัฒนา กรุงเทพฯ 10110',
      team_id: 4,
      team_name: 'ทีม HR & Admin',
      position_id: 5,
      position_name: 'Director',
      location_id: 1,
      location_name: 'สำนักงานใหญ่ บริษัท ตัวอย่าง 1 (สุขุมวิท)',
      job_level: 'ผู้อำนวยการ / Director',
      start_date: '2022-05-02',
      tenure_label: '3 ปี 11 เดือน',
    },
    employment: {
      supervisor_id: 1,
      supervisor_name: 'นายสมชาย บริหาร',
      calendar_id: 1,
      calendar_name: 'ปฏิทินวันหยุดสำนักงานใหญ่ 2569',
      employee_type: 'พนักงานประจำ',
      employment_type: 'รายเดือน',
      manpower_type: 'ใหม่',
      contract_end_date: null,
      work_in_time: '09:30',
      work_out_time: '18:30',
    },
    probation: {
      is_in_probation: false,
      summary_label: 'ผ่านการทดลองงานแล้ว',
      stages: [],
    },
    employment_periods: [
      {
        period_id: 2,
        company_id: 1,
        company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
        start_date: '2022-05-02',
        end_date: null,
        end_reason: null,
        is_current: true,
      },
    ],
    held_assets: [],
  },
  {
    id: 3,
    user_id: 3,
    employee_code: 'YES003',
    status: 'active',
    profile: {
      nationality_type: 'thai',
      title_prefix: 'นางสาว',
      first_name_th: 'วิภา',
      last_name_th: 'บุคคล',
      first_name_en: 'Wipa',
      last_name_en: 'Bukkhon',
      nickname_th: 'ภา',
      nickname_en: 'Pha',
      birth_date: '1991-11-08',
      gender: 'female',
    },
    sensitive_raw: {
      national_id: '1100000000033',
      passport_no: null,
      license_no: '60003344',
    },
    contact: {
      work_phone: '02-000-1100',
      personal_email: 'hr.personal@example.com',
      personal_phone: '080-000-0003',
      line_id: 'wipa.hr',
    },
    addresses: {
      registered: {
        country: 'Thailand',
        address_line: '88/12 ถ.พระราม 9',
        subdistrict: 'ห้วยขวาง',
        district: 'ห้วยขวาง',
        province: 'กรุงเทพมหานคร',
        postal_code: '10310',
      },
      current: {
        country: 'Thailand',
        address_line: '88/12 ถ.พระราม 9',
        subdistrict: 'ห้วยขวาง',
        district: 'ห้วยขวาง',
        province: 'กรุงเทพมหานคร',
        postal_code: '10310',
      },
    },
    emergency_contact: {
      first_name: 'สุนีย์',
      last_name: 'บุคคล',
      relationship: 'มารดา',
      phone: '089-000-0003',
    },
    account: {
      id: 3,
      email: 'hr.demo@example.com',
      role: 'HR',
      email_verified: true,
      is_active: true,
    },
    org: {
      company_id: 1,
      company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
      branch: 'สำนักงานใหญ่ (สุขุมวิท)',
      work_address: '99 อาคารตัวอย่าง ชั้น 12 ถ.สุขุมวิท เขตวัฒนา กรุงเทพฯ 10110',
      team_id: 4,
      team_name: 'ทีม HR & Admin',
      position_id: 5,
      position_name: 'HR Manager',
      location_id: 1,
      location_name: 'สำนักงานใหญ่ บริษัท ตัวอย่าง 1 (สุขุมวิท)',
      job_level: 'ผู้จัดการ / Manager',
      start_date: '2023-02-01',
      tenure_label: '3 ปี 2 เดือน',
    },
    employment: {
      supervisor_id: 2,
      supervisor_name: 'นางสาวสุดา อำนวยการ',
      calendar_id: 1,
      calendar_name: 'ปฏิทินวันหยุดสำนักงานใหญ่ 2569',
      employee_type: 'พนักงานประจำ',
      employment_type: 'รายเดือน',
      manpower_type: 'ใหม่',
      contract_end_date: null,
      work_in_time: '09:30',
      work_out_time: '18:30',
    },
    probation: {
      is_in_probation: false,
      summary_label: 'ผ่านการทดลองงานแล้ว',
      stages: [],
    },
    employment_periods: [
      {
        period_id: 3,
        company_id: 1,
        company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
        start_date: '2023-02-01',
        end_date: null,
        end_reason: null,
        is_current: true,
      },
    ],
    held_assets: [
      { id: 502, asset_code: 'NB-2026-003', name: 'Laptop Office 13 (ตัวอย่าง)', category: 'Laptop' },
    ],
  },
  {
    id: 4,
    user_id: 4,
    employee_code: 'YES004',
    status: 'active',
    profile: {
      nationality_type: 'thai',
      title_prefix: 'นาย',
      first_name_th: 'กิตติ',
      last_name_th: 'พัฒนา',
      first_name_en: 'Kitti',
      last_name_en: 'Pattana',
      nickname_th: 'กิต',
      nickname_en: 'Kit',
      birth_date: '1994-06-15',
      gender: 'male',
    },
    sensitive_raw: {
      national_id: '1100000000044',
      passport_no: null,
      license_no: '60004455',
    },
    contact: {
      work_phone: '02-000-1100',
      personal_email: 'kitti.personal@example.com',
      personal_phone: '080-000-0004',
      line_id: 'kitti.dev',
    },
    addresses: {
      registered: {
        country: 'Thailand',
        address_line: '10/1 ซ.ตัวอย่าง 4',
        subdistrict: 'คลองเตยเหนือ',
        district: 'วัฒนา',
        province: 'กรุงเทพมหานคร',
        postal_code: '10110',
      },
      current: {
        country: 'Thailand',
        address_line: '10/1 ซ.ตัวอย่าง 4',
        subdistrict: 'คลองเตยเหนือ',
        district: 'วัฒนา',
        province: 'กรุงเทพมหานคร',
        postal_code: '10110',
      },
    },
    emergency_contact: {
      first_name: 'สมหญิง',
      last_name: 'พัฒนา',
      relationship: 'มารดา',
      phone: '089-000-0004',
    },
    account: {
      id: 4,
      email: 'lead.demo@example.com',
      role: 'LEAD',
      email_verified: true,
      is_active: true,
    },
    org: {
      company_id: 1,
      company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
      branch: 'สำนักงานใหญ่ (สุขุมวิท)',
      work_address: '99 อาคารตัวอย่าง ชั้น 12 ถ.สุขุมวิท เขตวัฒนา กรุงเทพฯ 10110',
      team_id: 1,
      team_name: 'ทีม Dev',
      position_id: 1,
      position_name: 'Tech Lead',
      location_id: 1,
      location_name: 'สำนักงานใหญ่ บริษัท ตัวอย่าง 1 (สุขุมวิท)',
      job_level: 'หัวหน้าทีม / Team Lead',
      start_date: '2024-03-01',
      tenure_label: '2 ปี 1 เดือน',
    },
    employment: {
      supervisor_id: 2,
      supervisor_name: 'นางสาวสุดา อำนวยการ',
      calendar_id: 1,
      calendar_name: 'ปฏิทินวันหยุดสำนักงานใหญ่ 2569',
      employee_type: 'พนักงานประจำ',
      employment_type: 'รายเดือน',
      manpower_type: 'ใหม่',
      contract_end_date: null,
      work_in_time: '09:30',
      work_out_time: '18:30',
    },
    probation: {
      is_in_probation: false,
      summary_label: 'ผ่านการทดลองงานแล้ว',
      stages: [],
    },
    employment_periods: [
      {
        period_id: 4,
        company_id: 1,
        company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
        start_date: '2024-03-01',
        end_date: null,
        end_reason: null,
        is_current: true,
      },
    ],
    held_assets: [
      { id: 503, asset_code: 'NB-2026-004', name: 'Laptop WorkStation 14 (ตัวอย่าง)', category: 'Laptop' },
      { id: 504, asset_code: 'MON-2026-011', name: 'Monitor 27 นิ้ว (ตัวอย่าง)', category: 'Monitor' },
    ],
  },
  {
    id: 5,
    user_id: 5,
    employee_code: 'YES005',
    status: 'active',
    profile: {
      nationality_type: 'thai',
      title_prefix: 'นางสาว',
      first_name_th: 'นภา',
      last_name_th: 'ทำงาน',
      first_name_en: 'Napa',
      last_name_en: 'Thamngan',
      nickname_th: 'ภา',
      nickname_en: 'Pa',
      birth_date: '1997-09-10',
      gender: 'female',
    },
    sensitive_raw: {
      national_id: '1100000000055',
      passport_no: null,
      license_no: null,
    },
    contact: {
      work_phone: '02-000-2200',
      personal_email: 'napa.personal@example.com',
      personal_phone: '080-000-0005',
      line_id: 'napa.qa',
    },
    addresses: {
      registered: {
        country: 'Thailand',
        address_line: '55/8 ถ.อโศกมนตรี',
        subdistrict: 'คลองเตยเหนือ',
        district: 'วัฒนา',
        province: 'กรุงเทพมหานคร',
        postal_code: '10110',
      },
      current: {
        country: 'Thailand',
        address_line: '55/8 ถ.อโศกมนตรี',
        subdistrict: 'คลองเตยเหนือ',
        district: 'วัฒนา',
        province: 'กรุงเทพมหานคร',
        postal_code: '10110',
      },
    },
    emergency_contact: {
      first_name: 'ประเสริฐ',
      last_name: 'ทำงาน',
      relationship: 'บิดา',
      phone: '089-000-0005',
    },
    account: {
      id: 5,
      email: 'emp.demo@example.com',
      role: 'EMP',
      email_verified: true,
      is_active: true,
    },
    org: {
      company_id: 3,
      company_name: 'บริษัท ตัวอย่าง 2 จำกัด',
      branch: 'สำนักงานใหญ่ (อโศก)',
      work_address: '88 อาคารอโศกตัวอย่าง ชั้น 8 เขตวัฒนา กรุงเทพฯ 10110',
      team_id: 5,
      team_name: 'ทีม Dev (บริษัท 2)',
      position_id: 8,
      position_name: 'QA Engineer',
      location_id: 3,
      location_name: 'สำนักงานใหญ่ บริษัท ตัวอย่าง 2 (อโศก)',
      job_level: 'พนักงาน',
      start_date: '2025-06-01',
      tenure_label: '10 เดือน',
    },
    employment: {
      supervisor_id: 1,
      supervisor_name: 'นายสมชาย บริหาร',
      calendar_id: 3,
      calendar_name: 'ปฏิทินวันหยุดบริษัท ตัวอย่าง 2 (2569)',
      employee_type: 'พนักงานประจำ',
      employment_type: 'รายเดือน',
      manpower_type: 'ใหม่',
      contract_end_date: null,
      work_in_time: '09:00',
      work_out_time: '18:00',
    },
    probation: {
      is_in_probation: false,
      summary_label: 'ผ่านการทดลองงานแล้ว',
      stages: [],
    },
    employment_periods: [
      {
        period_id: 5,
        company_id: 3,
        company_name: 'บริษัท ตัวอย่าง 2 จำกัด',
        start_date: '2025-06-01',
        end_date: null,
        end_reason: null,
        is_current: true,
      },
    ],
    held_assets: [
      { id: 505, asset_code: 'NB-2026-015', name: 'Laptop QA 14 (ตัวอย่าง)', category: 'Laptop' },
    ],
  },
  {
    id: 6,
    user_id: 6,
    employee_code: 'YES006',
    status: 'active',
    profile: {
      nationality_type: 'thai',
      title_prefix: 'นาย',
      first_name_th: 'ธนากร',
      last_name_th: 'รอยืนยัน',
      first_name_en: 'Thanakorn',
      last_name_en: 'Pending',
      nickname_th: 'กร',
      nickname_en: 'Korn',
      birth_date: '1999-02-22',
      gender: 'male',
    },
    sensitive_raw: {
      national_id: '1100000000066',
      passport_no: null,
      license_no: null,
    },
    contact: {
      work_phone: '02-000-1100',
      personal_email: 'thanakorn.personal@example.com',
      personal_phone: '080-000-0006',
      line_id: 'korn.dev',
    },
    addresses: {
      registered: {
        country: 'Thailand',
        address_line: '77/9 ซ.รัชดา 10',
        subdistrict: 'ห้วยขวาง',
        district: 'ห้วยขวาง',
        province: 'กรุงเทพมหานคร',
        postal_code: '10310',
      },
      current: {
        country: 'Thailand',
        address_line: '77/9 ซ.รัชดา 10',
        subdistrict: 'ห้วยขวาง',
        district: 'ห้วยขวาง',
        province: 'กรุงเทพมหานคร',
        postal_code: '10310',
      },
    },
    emergency_contact: {
      first_name: 'มาลี',
      last_name: 'รอยืนยัน',
      relationship: 'มารดา',
      phone: '089-000-0006',
    },
    account: {
      id: 6,
      email: 'new.demo@example.com',
      role: 'EMP',
      email_verified: false,
      is_active: true,
    },
    org: {
      company_id: 1,
      company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
      branch: 'สำนักงานใหญ่ (สุขุมวิท)',
      work_address: '99 อาคารตัวอย่าง ชั้น 12 ถ.สุขุมวิท เขตวัฒนา กรุงเทพฯ 10110',
      team_id: 1,
      team_name: 'ทีม Dev',
      position_id: 3,
      position_name: 'Frontend Developer',
      location_id: 1,
      location_name: 'สำนักงานใหญ่ บริษัท ตัวอย่าง 1 (สุขุมวิท)',
      job_level: 'พนักงาน',
      start_date: '2026-04-01',
      tenure_label: 'อยู่ระหว่างทดลองงาน',
    },
    employment: {
      supervisor_id: 4,
      supervisor_name: 'นายกิตติ พัฒนา',
      calendar_id: 1,
      calendar_name: 'ปฏิทินวันหยุดสำนักงานใหญ่ 2569',
      employee_type: 'พนักงานทดลองงาน',
      employment_type: 'รายเดือน',
      manpower_type: 'ใหม่',
      contract_end_date: null,
      work_in_time: '09:00',
      work_out_time: '18:00',
    },
    probation: {
      is_in_probation: true,
      summary_label: 'อยู่ระหว่างทดลองงาน (ครบกำหนด 2026-07-28)',
      stages: [
        {
          stage_code: 'probation',
          label: 'รอบทดลองงานหลัก',
          period_label: '2026-04-01 – 2026-07-28',
          status: 'active',
          status_label: 'กำลังประเมิน',
        },
      ],
    },
    employment_periods: [
      {
        period_id: 6,
        company_id: 1,
        company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
        start_date: '2026-04-01',
        end_date: null,
        end_reason: null,
        is_current: true,
      },
    ],
    held_assets: [
      { id: 506, asset_code: 'NB-2026-022', name: 'Laptop Dev 14 (ตัวอย่าง)', category: 'Laptop' },
    ],
  },
  {
    id: 7,
    user_id: 7,
    employee_code: 'YES007',
    status: 'resigned',
    profile: {
      nationality_type: 'thai',
      title_prefix: 'นางสาว',
      first_name_th: 'ปวีณา',
      last_name_th: 'ลาออก',
      first_name_en: 'Paweena',
      last_name_en: 'Resigned',
      nickname_th: 'วี',
      nickname_en: 'Wee',
      birth_date: '1995-08-03',
      gender: 'female',
    },
    sensitive_raw: {
      national_id: '1100000000077',
      passport_no: null,
      license_no: null,
    },
    contact: {
      work_phone: '02-000-1100',
      personal_email: 'paweena.personal@example.com',
      personal_phone: '080-000-0007',
      line_id: 'wee.design',
    },
    addresses: {
      registered: {
        country: 'Thailand',
        address_line: '44/2 ถ.ลาดพร้าว',
        subdistrict: 'จอมพล',
        district: 'จตุจักร',
        province: 'กรุงเทพมหานคร',
        postal_code: '10900',
      },
      current: {
        country: 'Thailand',
        address_line: '44/2 ถ.ลาดพร้าว',
        subdistrict: 'จอมพล',
        district: 'จตุจักร',
        province: 'กรุงเทพมหานคร',
        postal_code: '10900',
      },
    },
    emergency_contact: {
      first_name: 'สมหมาย',
      last_name: 'ลาออก',
      relationship: 'พี่สาว',
      phone: '089-000-0007',
    },
    account: {
      id: 7,
      email: 'resigned.demo@example.com',
      role: 'EMP',
      email_verified: true,
      is_active: false,
    },
    org: {
      company_id: 1,
      company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
      branch: 'สำนักงานใหญ่ (สุขุมวิท)',
      work_address: '99 อาคารตัวอย่าง ชั้น 12 ถ.สุขุมวิท เขตวัฒนา กรุงเทพฯ 10110',
      team_id: 2,
      team_name: 'ทีม Design',
      position_id: 4,
      position_name: 'UX/UI Designer',
      location_id: 1,
      location_name: 'สำนักงานใหญ่ บริษัท ตัวอย่าง 1 (สุขุมวิท)',
      job_level: 'พนักงาน',
      start_date: '2024-01-10',
      tenure_label: 'สิ้นสุดการจ้างแล้ว',
    },
    employment: {
      supervisor_id: 2,
      supervisor_name: 'นางสาวสุดา อำนวยการ',
      calendar_id: 1,
      calendar_name: 'ปฏิทินวันหยุดสำนักงานใหญ่ 2569',
      employee_type: 'พนักงานประจำ',
      employment_type: 'รายเดือน',
      manpower_type: 'ใหม่',
      contract_end_date: '2026-03-31',
      work_in_time: '09:30',
      work_out_time: '18:30',
    },
    probation: {
      is_in_probation: false,
      summary_label: 'สิ้นสุดการจ้างแล้ว',
      stages: [],
    },
    employment_periods: [
      {
        period_id: 7,
        company_id: 1,
        company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
        start_date: '2024-01-10',
        end_date: '2026-03-31',
        end_reason: 'resigned',
        is_current: false,
      },
    ],
    held_assets: [],
  },
  {
    id: 8,
    user_id: 8,
    employee_code: 'YES008',
    status: 'active',
    profile: {
      nationality_type: 'foreign',
      title_prefix: 'Mr.',
      first_name_th: 'อเล็กซ์',
      last_name_th: 'คิม',
      first_name_en: 'Alex',
      last_name_en: 'Kim',
      nickname_th: 'อเล็กซ์',
      nickname_en: 'Alex',
      birth_date: '1996-12-01',
      gender: 'male',
    },
    sensitive_raw: {
      national_id: null,
      passport_no: 'AA0000018',
      license_no: 'INT889900',
    },
    contact: {
      work_phone: '02-000-1100',
      personal_email: 'alex.personal@example.com',
      personal_phone: '080-000-0008',
      line_id: 'alex.dev',
    },
    addresses: {
      registered: {
        country: 'South Korea',
        address_line: '123 Sample Street',
        subdistrict: 'Gangnam',
        district: 'Seoul',
        province: 'Seoul',
        postal_code: '06000',
      },
      current: {
        country: 'Thailand',
        address_line: '33/4 คอนโดตัวอย่าง สุขุมวิท 24',
        subdistrict: 'คลองตัน',
        district: 'คลองเตย',
        province: 'กรุงเทพมหานคร',
        postal_code: '10110',
      },
    },
    emergency_contact: {
      first_name: 'Minji',
      last_name: 'Kim',
      relationship: 'พี่สาว',
      phone: '+82-10-0000-0008',
    },
    account: {
      id: 8,
      email: 'alex.demo@example.com',
      role: 'EMP',
      email_verified: true,
      is_active: true,
    },
    org: {
      company_id: 1,
      company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
      branch: 'สำนักงานใหญ่ (สุขุมวิท)',
      work_address: '99 อาคารตัวอย่าง ชั้น 12 ถ.สุขุมวิท เขตวัฒนา กรุงเทพฯ 10110',
      team_id: 1,
      team_name: 'ทีม Dev',
      position_id: 2,
      position_name: 'Full-Stack Developer',
      location_id: 1,
      location_name: 'สำนักงานใหญ่ บริษัท ตัวอย่าง 1 (สุขุมวิท)',
      job_level: 'พนักงาน',
      start_date: '2026-04-05',
      tenure_label: 'อยู่ระหว่างทดลองงาน',
    },
    employment: {
      supervisor_id: 4,
      supervisor_name: 'นายกิตติ พัฒนา',
      calendar_id: 1,
      calendar_name: 'ปฏิทินวันหยุดสำนักงานใหญ่ 2569',
      employee_type: 'พนักงานทดลองงาน',
      employment_type: 'รายเดือน',
      manpower_type: 'ใหม่',
      contract_end_date: null,
      work_in_time: '09:30',
      work_out_time: '18:30',
    },
    probation: {
      is_in_probation: true,
      summary_label: 'อยู่ระหว่างทดลองงานช่วงที่ 1 (พนักงานต่างชาติ)',
      stages: [
        {
          stage_code: 'pre_probation',
          label: 'ช่วงที่ 1: ประเมินเบื้องต้น',
          period_label: '2026-04-05 – 2026-04-19',
          status: 'active',
          status_label: 'กำลังประเมิน',
        },
        {
          stage_code: 'probation',
          label: 'ช่วงที่ 2: ทดลองงานหลัก',
          period_label: 'เริ่มหลังผ่านช่วงที่ 1',
          status: 'pending',
          status_label: 'รอผลช่วงที่ 1',
        },
      ],
    },
    employment_periods: [
      {
        period_id: 8,
        company_id: 1,
        company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
        start_date: '2026-04-05',
        end_date: null,
        end_reason: null,
        is_current: true,
      },
    ],
    held_assets: [
      { id: 507, asset_code: 'NB-2026-028', name: 'Laptop Pro 14 (ตัวอย่าง)', category: 'Laptop' },
    ],
  },
]

function delay(ms = 140) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function buildFullNameTh(profile) {
  return `${profile.title_prefix || ''}${profile.first_name_th || ''} ${profile.last_name_th || ''}`.trim()
}

function buildFullNameEn(profile) {
  return `${profile.first_name_en || ''} ${profile.last_name_en || ''}`.trim()
}

function toEmployeeListRow(emp, isLead) {
  const maskedDoc = isLead
    ? null
    : emp.profile.nationality_type === 'foreign'
      ? maskPassportNo(emp.sensitive_raw.passport_no)
      : maskNationalId(emp.sensitive_raw.national_id)

  return {
    id: emp.id,
    user_id: emp.user_id,
    employee_code: emp.employee_code,
    status: emp.status,
    nationality_type: emp.profile.nationality_type,
    title_prefix: emp.profile.title_prefix,
    first_name_th: emp.profile.first_name_th,
    last_name_th: emp.profile.last_name_th,
    full_name_th: buildFullNameTh(emp.profile),
    full_name_en: buildFullNameEn(emp.profile),
    masked_document_no: maskedDoc,
    company: {
      id: emp.org.company_id,
      name: emp.org.company_name,
      branch: emp.org.branch,
    },
    team: {
      id: emp.org.team_id,
      name: emp.org.team_name,
    },
    position: {
      id: emp.org.position_id,
      name: emp.org.position_name,
    },
    employee_type: emp.employment.employee_type,
    probation_status: emp.probation?.is_in_probation ? emp.probation.summary_label : null,
    account: { ...emp.account },
    held_assets_count: emp.held_assets.length,
  }
}

function toEmployeeDetail(emp, canRevealSensitive) {
  const sensitiveFields = canRevealSensitive
    ? {
        can_reveal: true,
        national_id_masked: maskNationalId(emp.sensitive_raw.national_id),
        national_id: formatNationalIdDisplay(emp.sensitive_raw.national_id),
        passport_no_masked: maskPassportNo(emp.sensitive_raw.passport_no),
        passport_no: emp.sensitive_raw.passport_no || null,
        license_no_masked: maskLicenseNo(emp.sensitive_raw.license_no),
        license_no: emp.sensitive_raw.license_no || null,
      }
    : {
        can_reveal: false,
        national_id_masked: null,
        national_id: null,
        passport_no_masked: null,
        passport_no: null,
        license_no_masked: null,
        license_no: null,
      }

  return {
    id: emp.id,
    user_id: emp.user_id,
    employee_code: emp.employee_code,
    status: emp.status,
    full_name_th: buildFullNameTh(emp.profile),
    full_name_en: buildFullNameEn(emp.profile),
    profile: { ...emp.profile },
    sensitive_fields: sensitiveFields,
    contact: { ...emp.contact },
    addresses: {
      registered: { ...emp.addresses.registered },
      current: { ...emp.addresses.current },
    },
    emergency_contact: { ...emp.emergency_contact },
    account: { ...emp.account },
    org: { ...emp.org },
    employment: { ...emp.employment },
    probation: {
      is_in_probation: Boolean(emp.probation?.is_in_probation),
      summary_label: emp.probation?.summary_label || 'ผ่านการทดลองงานแล้ว',
      stages: (emp.probation?.stages || []).map((s) => ({ ...s })),
    },
    employment_periods: emp.employment_periods.map((p) => ({ ...p })),
    held_assets: emp.held_assets.map((a) => ({ ...a })),
  }
}

async function getMockActor() {
  const meRes = await getMe()
  return meRes?.data || null
}

function getActorTeamId(actor) {
  const selfEmp = mockEmployees.find(
    (e) => e.user_id === actor?.id || e.employee_code === actor?.employee_code,
  )
  return selfEmp?.org?.team_id ?? null
}

function generateUniqueMockEmployeeCode() {
  const used = new Set(mockEmployees.map((e) => e.employee_code))
  if (used.size >= 1000) {
    throw new ApiError({
      status: 409,
      code: 'EMPLOYEE_CODE_EXHAUSTED',
      message: EMPLOYEE_ERROR_MESSAGES.EMPLOYEE_CODE_EXHAUSTED,
    })
  }
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const num = Math.floor(Math.random() * 1000)
    const candidate = `YES${String(num).padStart(3, '0')}`
    if (!used.has(candidate)) return candidate
  }
  for (let num = 0; num < 1000; num += 1) {
    const candidate = `YES${String(num).padStart(3, '0')}`
    if (!used.has(candidate)) return candidate
  }
  throw new ApiError({
    status: 409,
    code: 'EMPLOYEE_CODE_EXHAUSTED',
    message: EMPLOYEE_ERROR_MESSAGES.EMPLOYEE_CODE_EXHAUSTED,
  })
}

async function validateWorkTimeAgainstSettings(companyId, workInTime, workOutTime) {
  const errors = {}
  const inTime = normalizeTimeHHmm(workInTime)
  const outTime = normalizeTimeHHmm(workOutTime)

  if (!TIME_PATTERN.test(inTime)) {
    errors.work_in_time = ['กรุณาระบุเวลาเข้างานรายบุคคลรูปแบบ HH:mm']
  }
  if (!TIME_PATTERN.test(outTime)) {
    errors.work_out_time = ['กรุณาระบุเวลาเลิกงานรายบุคคลรูปแบบ HH:mm']
  }
  if (Object.keys(errors).length > 0) return { errors, code: 'VALIDATION_ERROR' }

  if (outTime <= inTime) {
    return {
      code: 'VALIDATION_ERROR',
      errors: {
        work_out_time: ['เวลาเลิกงานต้องช้ากว่าเวลาเข้างาน'],
      },
    }
  }
  return { errors: {}, code: null }
}

// ================= API Functions =================

// ================= ตัวแปลงข้อมูลระหว่างหน้าจอกับ Backend จริง (Feature 3) =================
// หน้าจอใช้ค่าตัวเลือกเป็นข้อความไทยและแบ่งข้อมูลเป็น profile / account / org / employment
// Backend ใช้รหัสภาษาอังกฤษและแบ่งตามหน้าฟอร์ม (profile, contact, addresses, emergency_contacts, employment)
// แปลงที่นี่จุดเดียว เพื่อให้หน้าจอไม่ต้องรู้รูปแบบของ Backend (ดู docs/postman โฟลเดอร์ F03)

// ตารางแปลงชื่อ ↔ รหัส สร้างจากตัวเลือกของ Backend (applyOptions) · ค่าเริ่มต้นจาก MOCK_OPTIONS ใช้จนกว่าจะโหลดเสร็จ
// ยอมรับทั้งชื่อและรหัส (codeOf) เพื่อให้ข้อมูลเดิมที่เป็นรหัสส่งต่อได้
const labelToCode = (list) => Object.fromEntries((list || []).map((o) => [o.label, o.value]))
const codeToLabel = (list) => Object.fromEntries((list || []).map((o) => [o.value, o.label]))
let EMPLOYEE_TYPE_CODES = labelToCode(MOCK_OPTIONS.employee_types)
let EMPLOYMENT_TYPE_CODES = labelToCode(MOCK_OPTIONS.employment_types)
let MANPOWER_TYPE_CODES = labelToCode(MOCK_OPTIONS.manpower_types)
let JOB_LEVEL_CODES = labelToCode(MOCK_OPTIONS.job_levels)
let EMPLOYEE_TYPE_LABELS = codeToLabel(MOCK_OPTIONS.employee_types)
let EMPLOYMENT_TYPE_LABELS = codeToLabel(MOCK_OPTIONS.employment_types)
let MANPOWER_TYPE_LABELS = codeToLabel(MOCK_OPTIONS.manpower_types)

function applyOptions(options) {
  EMPLOYEE_TYPE_CODES = labelToCode(options.employee_types)
  EMPLOYMENT_TYPE_CODES = labelToCode(options.employment_types)
  MANPOWER_TYPE_CODES = labelToCode(options.manpower_types)
  JOB_LEVEL_CODES = labelToCode(options.job_levels)
  EMPLOYEE_TYPE_LABELS = codeToLabel(options.employee_types)
  EMPLOYMENT_TYPE_LABELS = codeToLabel(options.employment_types)
  MANPOWER_TYPE_LABELS = codeToLabel(options.manpower_types)
}

/** แปลงชื่อเป็นรหัส · ถ้าเป็นรหัสอยู่แล้วคืนค่าเดิม */
function codeOf(map, value) {
  if (value === undefined || value === null || value === '') return undefined
  return map[value] || (Object.values(map).includes(value) ? value : undefined)
}

// ระดับตำแหน่งเลือกจากรายการ 5 ระดับของ Backend · ข้อมูลเดิมที่เป็นข้อความอิสระจับคู่จากคำสำคัญ ไม่เข้าเงื่อนไขใดถือเป็นพนักงาน
function toJobLevelCode(text) {
  const known = codeOf(JOB_LEVEL_CODES, text)
  if (known) return known
  const value = String(text || '').toLowerCase()
  if (/ceo|ประธานเจ้าหน้าที่บริหาร|ผู้บังคับบัญชา|ผู้บริหารสูงสุด|ผู้บริหารระดับสูง/.test(value)) return 'ceo'
  if (/director|ผู้อำนวยการ/.test(value)) return 'director'
  if (/manager|ผู้จัดการ/.test(value)) return 'manager'
  if (/lead|หัวหน้า/.test(value)) return 'team_lead'
  return 'staff'
}

const blankToNull = (value) => (value === undefined || value === null || String(value).trim() === '' ? null : value)
const idOrNull = (value) => (Number(value) > 0 ? Number(value) : null)

function splitCompanyLabel(label) {
  const [name, ...rest] = String(label || '').split(' — ')
  return { name: name || '', branch: rest.join(' — ') }
}

function tenureLabel(startDate) {
  if (!startDate) return ''
  const start = new Date(`${startDate}T00:00:00+07:00`)
  const now = new Date()
  let months = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth())
  if (now.getDate() < start.getDate()) months -= 1
  if (months < 0) return 'ยังไม่เริ่มงาน'
  const years = Math.floor(months / 12)
  return [years ? `${years} ปี` : '', `${months % 12} เดือน`].filter(Boolean).join(' ')
}

function toUiAccount(account) {
  if (!account) return { id: null, email: '', role: null, email_verified: false, is_active: false }
  return {
    id: account.id,
    email: account.email,
    role: account.role_code,
    email_verified: account.status !== 'pending',
    is_active: account.status !== 'inactive',
  }
}

const EMPTY_ADDRESS = { country: '', address_line: '', subdistrict: '', district: '', province: '', postal_code: '' }

function toUiListRow(row) {
  const company = splitCompanyLabel(row.company_label)
  return {
    id: row.id,
    user_id: row.user_id,
    employee_code: row.employee_code,
    status: row.status,
    nationality_type: row.nationality_type,
    title_prefix: row.title_prefix,
    first_name_th: row.first_name_th,
    last_name_th: row.last_name_th,
    full_name_th: row.full_name_th || row.email || row.employee_code,
    full_name_en: row.full_name_en || '',
    // ต่อท้ายชื่อด้วยชื่อเล่น (ชาวต่างชาติใช้ชื่อเล่นอังกฤษ · test-plan NK1)
    nickname_th: row.nickname_th || '',
    nickname_en: row.nickname_en || '',
    search_names: Array.isArray(row.search_names) ? row.search_names : [],
    masked_document_no: row.masked_document_no,
    company: { id: row.company_id, name: company.name, branch: company.branch },
    team: { id: row.team_id, name: row.team_name },
    position: { id: row.position_id, name: row.position_name },
    employee_type: EMPLOYEE_TYPE_LABELS[row.employee_type] || row.employee_type_label || '',
    // ใช้แสดง "นักศึกษาฝึกงาน (Intern)" ใต้ชื่อ (21 ธ.ค. 2569)
    is_intern: Boolean(row.is_intern),
    // วันที่เหลือของการฝึกงาน (ติดลบ = เลยกำหนด · null = คำนวณไม่ได้) ใช้แสดง "นักศึกษาฝึกงาน (เหลือ N วัน)" ใต้ชื่อ
    internship_end_date: row.internship_end_date ?? null,
    internship_days_left: row.internship_days_left ?? null,
    // กำหนดวันสิ้นสุดเองแต่ยังไม่ทราบ แสดง "ยังไม่กำหนดวันสิ้นสุด" (22 ธ.ค. 2569)
    internship_end_unknown: Boolean(row.internship_end_unknown),
    internship_duration: row.internship_duration ?? null,
    probation_status: row.employee_type === 'probationary' ? 'อยู่ระหว่างทดลองงาน' : null,
    account: toUiAccount({ id: row.user_id, email: row.email, role_code: row.role_code, status: row.account_status }),
    held_assets_count: 0,
    // คำขอลาออกที่ยังเปิดอยู่ { id, status: pending|approved, end_date } หรือ null (ส่งเฉพาะ HR, Admin, Super admin)
    resignation: row.resignation ?? null,
  }
}

function toUiDetail(d) {
  const e = d.employment || {}
  const company = splitCompanyLabel(e.company_label)
  const p = d.profile || {}
  const inProbation = e.employee_type === 'probationary'
  return {
    id: d.id,
    user_id: d.account?.id ?? null,
    employee_code: d.employee_code,
    status: d.status,
    resignation: d.resignation ?? null,
    full_name_th: p.full_name_th || d.account?.email || d.employee_code,
    full_name_en: [p.first_name_en, p.last_name_en].filter(Boolean).join(' '),
    profile: { ...p },
    // Backend ไม่ส่งเลขเต็ม (ข้อมูลส่วนบุคคลต้องจำกัดผู้เข้าถึง) จึงแสดงได้เฉพาะแบบปิดบัง
    sensitive_fields: {
      can_reveal: false,
      national_id_masked: p.national_id_masked || null,
      national_id: null,
      passport_no_masked: p.passport_no_masked || null,
      passport_no: null,
      license_no_masked: e.license_no_masked || null,
      license_no: null,
    },
    contact: { ...(d.contact || {}) },
    addresses: {
      registered: { ...EMPTY_ADDRESS, ...(d.addresses?.registered || {}) },
      current: { ...EMPTY_ADDRESS, ...(d.addresses?.current || {}) },
    },
    emergency_contact: { first_name: '', last_name: '', relationship: '', phone: '', ...(d.emergency_contacts?.[0] || {}) },
    account: toUiAccount(d.account),
    org: {
      company_id: e.company_id,
      company_name: company.name,
      branch: company.branch,
      work_address: '',
      team_id: e.team_id,
      team_name: e.team_name,
      position_id: e.position_id,
      position_name: e.position_name,
      location_id: e.location_id,
      location_name: e.location_name,
      // office = บริษัทที่สังกัด (ค่าเริ่มต้น) · wfh = Work From Home (check in ไม่ตรวจจุดลงเวลา)
      work_place: e.work_place || 'office',
      work_place_label: e.work_place_label || '',
      // ต้องลงเวลาหรือไม่ (17 ธ.ค. 2569) · Work From Home ไม่ต้องลงเวลาเสมอ (Backend ตัดสินที่ requires_attendance)
      require_attendance: e.require_attendance !== false,
      job_level: e.job_level_label || '',
      start_date: e.start_date,
      tenure_label: tenureLabel(e.start_date),
      // อายุงาน { years, months, days } จาก Backend · null = ไม่ใช่พนักงานประจำหรือยังไม่ถึงวันเริ่มงาน (23 ธ.ค. 2569)
      tenure: e.tenure ?? null,
    },
    employment: {
      supervisor_id: e.supervisor_id,
      supervisor_name: e.supervisor_name || 'ไม่มี',
      calendar_id: e.calendar_id,
      calendar_name: e.calendar_name || '',
      employee_type: EMPLOYEE_TYPE_LABELS[e.employee_type] || e.employee_type_label || '',
      employment_type: EMPLOYMENT_TYPE_LABELS[e.employment_type] || e.employment_type_label || '',
      manpower_type: MANPOWER_TYPE_LABELS[e.manpower_type] || e.manpower_type_label || '',
      contract_end_date: e.contract_end_date,
      work_in_time: e.work_in_time,
      work_out_time: e.work_out_time,
      // นักศึกษาฝึกงาน (21 ธ.ค. 2569): หน้าแก้ไขใช้ is_intern เลือกว่าแปลงเป็นนักศึกษาฝึกงานหรือแปลงกลับ
      is_intern: Boolean(e.is_intern),
      internship_start_date: e.internship_start_date ?? null,
      internship_end_date: e.internship_end_date ?? null,
      // auto = ตามจำนวนวันของบริษัท · custom = กำหนดเอง (วันสิ้นสุด null = ยังไม่ทราบ · 22 ธ.ค. 2569)
      internship_end_mode: e.internship_end_mode === 'custom' ? 'custom' : 'auto',
      // วันเริ่มรอบทดลองงาน (เฉพาะพนักงานทดลองงาน) ค่าเริ่มต้นวันเริ่มฝึกงานใน dialog แปลง (22 ธ.ค. 2569)
      probation_start_date: e.probation_start_date ?? null,
      internship_days_left: e.internship_days_left ?? null,
      internship_duration: e.internship_duration ?? null,
    },
    // รายละเอียดรอบทดลองงานอยู่ใน Feature 8 ตอนนี้ดูจากประเภทพนักงานเท่านั้น
    probation: {
      is_in_probation: inProbation,
      summary_label: inProbation ? 'อยู่ระหว่างทดลองงาน' : 'ไม่อยู่ระหว่างทดลองงาน',
      stages: [],
    },
    employment_periods: (d.periods || []).map((period) => ({
      period_id: period.id,
      company_id: null,
      company_name: period.company_label,
      start_date: period.start_date,
      end_date: period.end_date,
      end_reason: period.end_reason,
      is_current: !period.end_date,
    })),
    held_assets: (d.held_assets || []).map((a) => ({ id: a.id, asset_code: a.asset_code, name: a.name, category: a.type_label })),
  }
}

function toBackendAddress(address) {
  if (!address) return null
  const filled = ['address_line', 'subdistrict', 'district', 'province', 'postal_code'].some((key) => blankToNull(address[key]))
  return filled ? { ...EMPTY_ADDRESS, ...address, country: blankToNull(address.country) || 'Thailand' } : null
}

/** @param current ข้อมูลเดิมจาก Backend (ตอนแก้ไข) ใช้เติมช่องที่ Backend บังคับแต่ฟอร์มแก้ไขไม่ได้ส่งมา */
function toBackendPayload(payload, current = null) {
  const cur = current?.employment || {}
  const org = payload.org || {}
  const emp = payload.employment || {}
  const profile = { ...(current?.profile || {}), ...(payload.profile || {}) }
  for (const key of ['nickname_th', 'nickname_en', 'national_id', 'passport_no']) profile[key] = blankToNull(profile[key])
  delete profile.full_name_th
  delete profile.national_id_masked
  delete profile.passport_no_masked

  const employment = {
    company_id: idOrNull(org.company_id ?? cur.company_id),
    position_id: idOrNull(org.position_id ?? cur.position_id),
    team_id: idOrNull(org.team_id ?? cur.team_id),
    // ไม่ผูกจุดลงเวลารายคน (ตัดสินใจ 11 ธ.ค. 2569) check in ได้ทุกจุดของบริษัท
    location_id: null,
    work_place: org.work_place || cur.work_place || 'office',
    require_attendance: org.require_attendance ?? cur.require_attendance ?? true,
    // ระดับตำแหน่งที่ว่างต้องคงเป็นว่าง (ฟอร์มเพิ่มพนักงานไม่มีช่องนี้แล้ว · 21 ธ.ค. 2569) ไม่แปลงเป็น staff เหมือนข้อมูลเดิมที่เป็นข้อความอิสระ
    job_level: org.job_level !== undefined ? (blankToNull(org.job_level) ? toJobLevelCode(org.job_level) : null) : cur.job_level,
    start_date: org.start_date ?? cur.start_date,
    supervisor_id: idOrNull(emp.supervisor_id ?? cur.supervisor_id),
    calendar_id: idOrNull(emp.calendar_id ?? cur.calendar_id),
    employee_type: codeOf(EMPLOYEE_TYPE_CODES, emp.employee_type) || cur.employee_type,
    employment_type: codeOf(EMPLOYMENT_TYPE_CODES, emp.employment_type) || cur.employment_type,
    manpower_type: codeOf(MANPOWER_TYPE_CODES, emp.manpower_type) || cur.manpower_type,
    contract_end_date: blankToNull(emp.contract_end_date !== undefined ? emp.contract_end_date : cur.contract_end_date),
    work_in_time: emp.work_in_time ?? cur.work_in_time,
    work_out_time: emp.work_out_time ?? cur.work_out_time,
  }
  // วิธีกำหนดวันสิ้นสุดการฝึกงาน (22 ธ.ค. 2569) ส่งเฉพาะเมื่อฟอร์มนักศึกษาฝึกงานส่งมา · ไม่ส่ง = Backend คงค่าเดิม (แก้ไข) หรือใช้ค่าบริษัท (เพิ่ม)
  if (emp.internship_end_mode === 'auto' || emp.internship_end_mode === 'custom') {
    employment.internship_end_mode = emp.internship_end_mode
    employment.internship_end_date = emp.internship_end_mode === 'custom' ? blankToNull(emp.internship_end_date) : null
  }
  // ไม่ส่งเลขใบขับขี่ที่ว่าง เพื่อให้ Backend คงค่าเดิม
  if (blankToNull(emp.license_no)) employment.license_no = emp.license_no
  if (!current) employment.role_code = payload.account?.role_code

  const contact = payload.contact || current?.contact || {}
  return {
    profile,
    contact: {
      email: payload.account?.email ?? current?.account?.email,
      work_phone: blankToNull(contact.work_phone),
      personal_email: contact.personal_email,
      personal_phone: contact.personal_phone,
      line_id: blankToNull(contact.line_id),
    },
    addresses: {
      current: toBackendAddress(payload.addresses?.current ?? current?.addresses?.current),
      registered: toBackendAddress(payload.addresses?.registered ?? current?.addresses?.registered),
    },
    // หน้าจอแก้ได้ผู้ติดต่อฉุกเฉินคนแรก คนอื่นที่มีอยู่ส่งกลับไปตามเดิม
    // ผู้ติดต่อที่ทุกช่องว่าง = ไม่มีข้อมูล ไม่ส่ง (ฟอร์มเพิ่มพนักงานไม่บังคับกรอก 16 ธ.ค. 2569)
    emergency_contacts: [
      payload.emergency_contact || current?.emergency_contacts?.[0],
      ...(current?.emergency_contacts?.slice(1) || []),
    ].filter((person) => person && Object.values(person).some((value) => blankToNull(value))),
    employment,
  }
}

const EMERGENCY_FIELDS = { first_name: 'emergency_first_name', last_name: 'emergency_last_name', relationship: 'emergency_relationship', phone: 'emergency_phone' }

/** แปลง key ของ error จาก path ของ Backend (profile.national_id) เป็นชื่อช่องในฟอร์ม (national_id) */
function toUiErrorKey(key) {
  if (key === 'contact.email') return 'email'
  if (key === 'emergency_contacts') return 'emergency_first_name'
  const emergency = key.match(/^emergency_contacts\.\d+\.(\w+)$/)
  if (emergency) return EMERGENCY_FIELDS[emergency[1]] || key
  const address = key.match(/^addresses\.(current|registered)\.(\w+)$/)
  if (address) return `${address[1]}_${address[2]}`
  return key.replace(/^(profile|contact|employment)\./, '')
}

async function callBackend(request) {
  try {
    return await request()
  } catch (err) {
    if (!(err instanceof ApiError) || !err.errors) throw err
    const errors = {}
    for (const [key, messages] of Object.entries(err.errors)) {
      const uiKey = toUiErrorKey(key)
      errors[uiKey] = [...(errors[uiKey] || []), ...messages]
    }
    throw new ApiError({ status: err.status, code: err.code, message: err.message, errors })
  }
}

const withUiDetail = (response) => ({ ...response, data: response?.data ? toUiDetail(response.data) : null })

export async function listEmployees({
  search = '',
  company_id = '',
  team_id = '',
  position_id = '',
  employee_type = '',
  include_resigned = false,
  // การ์ดสรุปที่กดกรอง: active | probation | intern | foreign | pending_verification (ว่าง = ไม่กรองจากการ์ด · test-plan EK1)
  card = '',
  page = 1,
  per_page = 10,
} = {}) {
  if (isDevMockEnabled) {
    await delay()
    const actor = await getMockActor()
    if (!actor || !['SA', 'ADMIN', 'HR', 'LEAD'].includes(actor.role)) {
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN_ROLE',
        message: EMPLOYEE_ERROR_MESSAGES.FORBIDDEN_ROLE,
      })
    }

    const isLead = actor.role === 'LEAD'
    const actorTeamId = isLead ? getActorTeamId(actor) : null

    // ขอบเขตสิทธิ์ 3 ชั้น (ADR-0006)
    let scoped = mockEmployees.filter((emp) => {
      if (actor.role === 'SA') return true
      if (isLead) return emp.org.team_id === actorTeamId
      return emp.org.company_id === actor.company_id
    })

    if (actor.role === 'SA' && company_id) {
      const targetCompanyId = Number(company_id)
      scoped = scoped.filter((emp) => emp.org.company_id === targetCompanyId)
    }

    const activeScoped = scoped.filter((emp) => emp.status === 'active')
    const summary = {
      active_count: activeScoped.length,
      resigned_count: scoped.filter((emp) => emp.status === 'resigned').length,
      probation_count: activeScoped.filter((emp) => emp.probation?.is_in_probation).length,
      intern_count: activeScoped.filter((emp) => emp.employment.employee_type === 'intern').length,
      foreign_count: activeScoped.filter((emp) => emp.profile.nationality_type === 'foreign').length,
      pending_verification_count: activeScoped.filter((emp) => !emp.account.email_verified).length,
    }

    const cardMatches = {
      active: () => true,
      probation: (emp) => emp.probation?.is_in_probation,
      intern: (emp) => emp.employment.employee_type === 'intern',
      foreign: (emp) => emp.profile.nationality_type === 'foreign',
      pending_verification: (emp) => !emp.account.email_verified,
    }
    let filtered = scoped
    if (card && cardMatches[card]) {
      filtered = activeScoped.filter(cardMatches[card])
    } else if (!include_resigned) {
      filtered = filtered.filter((emp) => emp.status === 'active')
    }
    if (!isLead && team_id) {
      const targetTeamId = Number(team_id)
      filtered = filtered.filter((emp) => emp.org.team_id === targetTeamId)
    }
    if (position_id) {
      const targetPositionId = Number(position_id)
      filtered = filtered.filter((emp) => emp.org.position_id === targetPositionId)
    }
    if (employee_type) {
      filtered = filtered.filter((emp) => emp.employment.employee_type === employee_type)
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      filtered = filtered.filter((emp) => {
        const hay = [
          emp.employee_code,
          buildFullNameTh(emp.profile),
          buildFullNameEn(emp.profile),
          emp.profile.nickname_th,
          emp.profile.nickname_en,
          emp.account.email,
          emp.org.team_name,
          emp.org.position_name,
        ]
          .join(' ')
          .toLowerCase()
        return hay.includes(q)
      })
    }

    const total = filtered.length
    const lastPage = Math.max(1, Math.ceil(total / per_page))
    const safePage = Math.min(Math.max(1, Number(page) || 1), lastPage)
    const start = (safePage - 1) * per_page
    const rows = filtered.slice(start, start + per_page).map((emp) => toEmployeeListRow(emp, isLead))

    return {
      data: rows,
      meta: {
        current_page: safePage,
        last_page: lastPage,
        per_page,
        total,
        summary,
      },
    }
  }

  const params = new URLSearchParams()
  if (search.trim()) params.set('q', search.trim())
  if (company_id) params.set('company_id', String(company_id))
  if (team_id) params.set('team_id', String(team_id))
  if (position_id) params.set('position_id', String(position_id))
  if (employee_type) {
    await loadEmployeeOptions()
    params.set('employee_type', codeOf(EMPLOYEE_TYPE_CODES, employee_type) || employee_type)
  }
  params.set('status', card || (include_resigned ? 'all' : 'active'))
  params.set('page', String(page))
  params.set('per_page', String(per_page))
  const response = await api.get(`/v1/employees?${params.toString()}`)
  return { ...response, data: (response?.data || []).map(toUiListRow) }
}

export async function getEmployee(id) {
  if (isDevMockEnabled) {
    await delay()
    const actor = await getMockActor()
    if (!actor || !['SA', 'ADMIN', 'HR', 'LEAD'].includes(actor.role)) {
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN_ROLE',
        message: EMPLOYEE_ERROR_MESSAGES.FORBIDDEN_ROLE,
      })
    }

    const target = mockEmployees.find((emp) => emp.id === Number(id))
    if (!target) {
      throw new ApiError({
        status: 404,
        code: 'EMPLOYEE_NOT_FOUND',
        message: EMPLOYEE_ERROR_MESSAGES.EMPLOYEE_NOT_FOUND,
      })
    }

    if (actor.role === 'LEAD') {
      const actorTeamId = getActorTeamId(actor)
      if (target.org.team_id !== actorTeamId) {
        throw new ApiError({
          status: 403,
          code: 'FORBIDDEN_COMPANY_SCOPE',
          message: EMPLOYEE_ERROR_MESSAGES.FORBIDDEN_COMPANY_SCOPE,
        })
      }
      return { data: toEmployeeDetail(target, false) }
    }

    if (actor.role !== 'SA' && target.org.company_id !== actor.company_id) {
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN_COMPANY_SCOPE',
        message: EMPLOYEE_ERROR_MESSAGES.FORBIDDEN_COMPANY_SCOPE,
      })
    }

    return { data: toEmployeeDetail(target, true) }
  }

  return withUiDetail(await api.get(`/v1/employees/${id}`))
}

export async function createEmployee(payload) {
  if (isDevMockEnabled) {
    await delay(200)
    const actor = await getMockActor()
    if (!actor || !['SA', 'ADMIN', 'HR'].includes(actor.role)) {
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN_ROLE',
        message: EMPLOYEE_ERROR_MESSAGES.FORBIDDEN_ROLE,
      })
    }

    // ไม่เลือกบริษัท = บริษัทของผู้บันทึก (เหมือน Backend EmployeeValidator::applyCreateDefaults)
    const companyId = Number(payload?.org?.company_id) || Number(actor.company_id)
    if (actor.role !== 'SA' && companyId !== actor.company_id) {
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN_COMPANY_SCOPE',
        message: EMPLOYEE_ERROR_MESSAGES.FORBIDDEN_COMPANY_SCOPE,
      })
    }

    const errors = {}
    const profile = payload?.profile || {}
    const account = payload?.account || {}
    const contact = payload?.contact || {}
    const addresses = payload?.addresses || {}
    const emergency = payload?.emergency_contact || {}
    const org = payload?.org || {}
    const employment = payload?.employment || {}

    const roleCode = account.role_code || 'EMP'
    if (!['EMP', 'LEAD', 'INTERN'].includes(roleCode)) {
      throw new ApiError({
        status: 422,
        code: 'INVALID_ROLE_ASSIGNMENT',
        message: EMPLOYEE_ERROR_MESSAGES.INVALID_ROLE_ASSIGNMENT,
        errors: { role_code: [EMPLOYEE_ERROR_MESSAGES.INVALID_ROLE_ASSIGNMENT] },
      })
    }

    // ไม่บังคับกรอกทุกช่อง (16 ธ.ค. 2569) ตรวจเฉพาะรูปแบบของช่องที่กรอกแล้ว เหมือน Backend
    const email = (account.email || '').trim()
    if (email && !email.includes('@')) errors.email = ['รูปแบบอีเมลบริษัทไม่ถูกต้อง']

    const isForeign = profile.nationality_type === 'foreign'
    const cleanNationalId = String(profile.national_id || '').replace(/\D/g, '')
    const cleanPassportNo = String(profile.passport_no || '').trim().toUpperCase()

    if (!isForeign && cleanNationalId && !/^\d{13}$/.test(cleanNationalId)) {
      errors.national_id = ['เลขบัตรประชาชนต้องเป็นตัวเลข 13 หลัก']
    }
    if (isForeign && cleanPassportNo && (cleanPassportNo.length < 6 || cleanPassportNo.length > 20)) {
      errors.passport_no = ['เลขหนังสือเดินทางต้องมี 6–20 ตัวอักษร']
    }

    if (Object.keys(errors).length > 0) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: EMPLOYEE_ERROR_MESSAGES.VALIDATION_ERROR,
        errors,
      })
    }

    // เวลาเข้า-ออกงานที่เว้นว่าง ใช้เวลาทำงานของบริษัทจากหน้าตั้งค่า
    const companySettings = (await getSystemSettings(companyId))?.data
    const workInTime = employment.work_in_time || companySettings?.work_start || '09:30'
    const workOutTime = employment.work_out_time || companySettings?.work_end || '18:30'
    const startDate = org.start_date || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
    const workTimeCheck = await validateWorkTimeAgainstSettings(companyId, workInTime, workOutTime)
    if (workTimeCheck.code) {
      throw new ApiError({
        status: 422,
        code: workTimeCheck.code,
        message: EMPLOYEE_ERROR_MESSAGES[workTimeCheck.code],
        errors: workTimeCheck.errors,
      })
    }

    // ตรวจซ้ำเลขบัตร / Passport / อีเมล (เฉพาะช่องที่กรอก)
    const emailLower = email.toLowerCase()
    if (emailLower && mockEmployees.some((e) => (e.account?.email || '').toLowerCase() === emailLower)) {
      throw new ApiError({
        status: 409,
        code: 'DUPLICATE_EMAIL',
        message: EMPLOYEE_ERROR_MESSAGES.DUPLICATE_EMAIL,
        errors: { email: [EMPLOYEE_ERROR_MESSAGES.DUPLICATE_EMAIL] },
      })
    }

    if (
      !isForeign &&
      cleanNationalId &&
      mockEmployees.some((e) => String(e.sensitive_raw.national_id || '') === cleanNationalId)
    ) {
      throw new ApiError({
        status: 409,
        code: 'DUPLICATE_NATIONAL_ID',
        message: EMPLOYEE_ERROR_MESSAGES.DUPLICATE_NATIONAL_ID,
        errors: { national_id: [EMPLOYEE_ERROR_MESSAGES.DUPLICATE_NATIONAL_ID] },
      })
    }

    if (
      isForeign &&
      cleanPassportNo &&
      mockEmployees.some(
        (e) => String(e.sensitive_raw.passport_no || '').toUpperCase() === cleanPassportNo,
      )
    ) {
      throw new ApiError({
        status: 409,
        code: 'DUPLICATE_PASSPORT_NO',
        message: EMPLOYEE_ERROR_MESSAGES.DUPLICATE_PASSPORT_NO,
        errors: { passport_no: [EMPLOYEE_ERROR_MESSAGES.DUPLICATE_PASSPORT_NO] },
      })
    }

    // ดึงชื่อ Master Data จาก organization.js
    const [companiesRes, teamsRes, positionsRes, locationsRes] = await Promise.all([
      listCompanies(),
      listTeams(),
      listPositions(),
      listOfficeLocations(),
    ])
    const companyObj = (companiesRes?.data || []).find((c) => c.id === companyId)
    const teamObj = (teamsRes?.data || []).find((t) => t.id === Number(org.team_id))
    const positionObj = (positionsRes?.data || []).find((p) => p.id === Number(org.position_id))
    const locationObj = (locationsRes?.data || []).find((l) => l.id === Number(org.location_id))
    const calendarObj = MOCK_HOLIDAY_CALENDARS.find((c) => c.id === Number(employment.calendar_id))

    const newId = nextMockEmployeeId++
    const newCode = generateUniqueMockEmployeeCode()
    const isProbation = employment.employee_type === 'พนักงานทดลองงาน'

    const created = {
      id: newId,
      user_id: email ? newId : null,
      employee_code: newCode,
      status: 'active',
      profile: {
        nationality_type: isForeign ? 'foreign' : 'thai',
        title_prefix: profile.title_prefix || null,
        first_name_th: (profile.first_name_th || '').trim(),
        last_name_th: (profile.last_name_th || '').trim(),
        first_name_en: (profile.first_name_en || '').trim(),
        last_name_en: (profile.last_name_en || '').trim(),
        nickname_th: (profile.nickname_th || '').trim(),
        nickname_en: (profile.nickname_en || '').trim(),
        birth_date: profile.birth_date || null,
        gender: profile.gender || null,
      },
      sensitive_raw: {
        national_id: isForeign ? null : cleanNationalId,
        passport_no: isForeign ? cleanPassportNo : null,
        license_no: (employment.license_no || '').trim() || null,
      },
      contact: {
        work_phone: contact.work_phone || companyObj?.phone || '',
        personal_email: (contact.personal_email || '').trim(),
        personal_phone: (contact.personal_phone || '').trim(),
        line_id: (contact.line_id || '').trim(),
      },
      addresses: {
        registered: {
          country: addresses.registered?.country || 'Thailand',
          address_line: (addresses.registered?.address_line || '').trim(),
          subdistrict: (addresses.registered?.subdistrict || '').trim(),
          district: (addresses.registered?.district || '').trim(),
          province: (addresses.registered?.province || '').trim(),
          postal_code: (addresses.registered?.postal_code || '').trim(),
        },
        current: {
          country: addresses.current?.country || 'Thailand',
          address_line: (addresses.current?.address_line || '').trim(),
          subdistrict: (addresses.current?.subdistrict || '').trim(),
          district: (addresses.current?.district || '').trim(),
          province: (addresses.current?.province || '').trim(),
          postal_code: (addresses.current?.postal_code || '').trim(),
        },
      },
      emergency_contact: {
        first_name: (emergency.first_name || '').trim(),
        last_name: (emergency.last_name || '').trim(),
        relationship: (emergency.relationship || '').trim(),
        phone: (emergency.phone || '').trim(),
      },
      // ไม่มีอีเมลบริษัท = ยังไม่สร้างบัญชีและไม่ส่งอีเมลเชิญ (เหมือน Backend · รูปเดียวกับ toUiAccount(null))
      account: email
        ? { id: newId, email, role: roleCode, email_verified: false, is_active: true }
        : { id: null, email: '', role: null, email_verified: false, is_active: false },
      org: {
        company_id: companyId,
        company_name: companyObj?.name || `บริษัท #${companyId}`,
        branch: companyObj?.branch || '',
        work_address: companyObj?.address || '',
        team_id: idOrNull(org.team_id),
        team_name: teamObj?.name || '-',
        position_id: idOrNull(org.position_id),
        position_name: positionObj?.name || '-',
        location_id: idOrNull(org.location_id),
        location_name: locationObj?.name || '-',
        work_place: org.work_place || 'office',
        require_attendance: org.require_attendance !== false,
        job_level: (org.job_level || 'พนักงาน').trim(),
        start_date: startDate,
        tenure_label: isProbation ? 'อยู่ระหว่างทดลองงาน' : 'พนักงานใหม่',
      },
      employment: {
        supervisor_id: null,
        supervisor_name: teamObj?.lead_name || 'รอระบุหัวหน้างาน',
        calendar_id: idOrNull(employment.calendar_id),
        calendar_name: calendarObj?.name || '-',
        employee_type: employment.employee_type || 'พนักงานทดลองงาน',
        employment_type: employment.employment_type || 'รายเดือน',
        manpower_type: employment.manpower_type || 'ใหม่',
        contract_end_date: employment.contract_end_date || null,
        work_in_time: normalizeTimeHHmm(workInTime),
        work_out_time: normalizeTimeHHmm(workOutTime),
      },
      probation: isProbation
        ? {
            is_in_probation: true,
            summary_label: isForeign
              ? 'อยู่ระหว่างทดลองงานช่วงที่ 1 (พนักงานต่างชาติ)'
              : 'อยู่ระหว่างทดลองงาน',
            stages: isForeign
              ? [
                  {
                    stage_code: 'pre_probation',
                    label: 'ช่วงที่ 1: ประเมินเบื้องต้น',
                    period_label: `เริ่ม ${startDate}`,
                    status: 'active',
                    status_label: 'กำลังประเมิน',
                  },
                  {
                    stage_code: 'probation',
                    label: 'ช่วงที่ 2: ทดลองงานหลัก',
                    period_label: 'เริ่มหลังผ่านช่วงที่ 1',
                    status: 'pending',
                    status_label: 'รอผลช่วงที่ 1',
                  },
                ]
              : [
                  {
                    stage_code: 'probation',
                    label: 'รอบทดลองงานหลัก',
                    period_label: `เริ่ม ${startDate}`,
                    status: 'active',
                    status_label: 'กำลังประเมิน',
                  },
                ],
          }
        : {
            is_in_probation: false,
            summary_label: 'ผ่านการทดลองงานแล้ว',
            stages: [],
          },
      employment_periods: [
        {
          period_id: nextMockPeriodId++,
          company_id: companyId,
          company_name: companyObj?.name || `บริษัท #${companyId}`,
          start_date: startDate,
          end_date: null,
          end_reason: null,
          is_current: true,
        },
      ],
      held_assets: [],
    }

    mockEmployees = [created, ...mockEmployees]
    return {
      data: toEmployeeDetail(created, true),
      message: email
        ? `เพิ่มพนักงานรหัส ${newCode} เรียบร้อยแล้ว และระบบได้ส่งอีเมลยืนยันบัญชีไปยัง ${email} แล้ว`
        : `เพิ่มพนักงานรหัส ${newCode} เรียบร้อยแล้ว ยังไม่ได้สร้างบัญชีผู้ใช้ เพราะยังไม่ได้ระบุอีเมลบริษัท`,
    }
  }

  await loadEmployeeOptions()
  return withUiDetail(await callBackend(() => api.post('/v1/employees', toBackendPayload(payload))))
}

export async function updateEmployee(id, payload) {
  if (isDevMockEnabled) {
    await delay(180)
    const actor = await getMockActor()
    if (!actor || !['SA', 'ADMIN', 'HR'].includes(actor.role)) {
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN_ROLE',
        message: EMPLOYEE_ERROR_MESSAGES.FORBIDDEN_ROLE,
      })
    }

    const existing = mockEmployees.find((e) => e.id === Number(id))
    if (!existing) {
      throw new ApiError({
        status: 404,
        code: 'EMPLOYEE_NOT_FOUND',
        message: EMPLOYEE_ERROR_MESSAGES.EMPLOYEE_NOT_FOUND,
      })
    }

    if (actor.role !== 'SA' && existing.org.company_id !== actor.company_id) {
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN_COMPANY_SCOPE',
        message: EMPLOYEE_ERROR_MESSAGES.FORBIDDEN_COMPANY_SCOPE,
      })
    }

    const nextWorkIn = payload?.employment?.work_in_time ?? existing.employment.work_in_time
    const nextWorkOut = payload?.employment?.work_out_time ?? existing.employment.work_out_time
    const workTimeCheck = await validateWorkTimeAgainstSettings(
      existing.org.company_id,
      nextWorkIn,
      nextWorkOut,
    )
    if (workTimeCheck.code) {
      throw new ApiError({
        status: 422,
        code: workTimeCheck.code,
        message: EMPLOYEE_ERROR_MESSAGES[workTimeCheck.code],
        errors: workTimeCheck.errors,
      })
    }

    const [teamsRes, positionsRes, locationsRes] = await Promise.all([
      listTeams(),
      listPositions(),
      listOfficeLocations(),
    ])
    const nextTeamId = Number(payload?.org?.team_id ?? existing.org.team_id)
    const nextPositionId = Number(payload?.org?.position_id ?? existing.org.position_id)
    const nextLocationId = Number(payload?.org?.location_id ?? existing.org.location_id)
    const nextCalendarId = Number(payload?.employment?.calendar_id ?? existing.employment.calendar_id)

    const teamObj = (teamsRes?.data || []).find((t) => t.id === nextTeamId)
    const positionObj = (positionsRes?.data || []).find((p) => p.id === nextPositionId)
    const locationObj = (locationsRes?.data || []).find((l) => l.id === nextLocationId)
    const calendarObj = MOCK_HOLIDAY_CALENDARS.find((c) => c.id === nextCalendarId)

    const updated = {
      ...existing,
      profile: {
        ...existing.profile,
        ...(payload?.profile || {}),
        // แก้สัญชาติได้ตั้งแต่ 22 ธ.ค. 2569 (test-plan E13) · คนไทยไม่เก็บช่องระบุสัญชาติ
        nationality_type: payload?.profile?.nationality_type || existing.profile.nationality_type,
        ...((payload?.profile?.nationality_type || existing.profile.nationality_type) === 'thai' ? { nationality: null } : {}),
      },
      sensitive_raw: {
        ...existing.sensitive_raw,
        ...(payload?.employment?.license_no !== undefined
          ? { license_no: String(payload.employment.license_no || '').trim() || null }
          : {}),
      },
      contact: {
        ...existing.contact,
        ...(payload?.contact || {}),
      },
      addresses: {
        registered: {
          ...existing.addresses.registered,
          ...(payload?.addresses?.registered || {}),
        },
        current: {
          ...existing.addresses.current,
          ...(payload?.addresses?.current || {}),
        },
      },
      emergency_contact: {
        ...existing.emergency_contact,
        ...(payload?.emergency_contact || {}),
      },
      org: {
        ...existing.org,
        team_id: nextTeamId,
        team_name: teamObj?.name || existing.org.team_name,
        position_id: nextPositionId,
        position_name: positionObj?.name || existing.org.position_name,
        location_id: nextLocationId,
        location_name: locationObj?.name || existing.org.location_name,
        work_place: payload?.org?.work_place ?? existing.org.work_place ?? 'office',
        require_attendance: payload?.org?.require_attendance ?? existing.org.require_attendance ?? true,
        job_level: payload?.org?.job_level ?? existing.org.job_level,
        start_date: payload?.org?.start_date ?? existing.org.start_date,
      },
      employment: {
        ...existing.employment,
        ...(payload?.employment || {}),
        calendar_id: nextCalendarId,
        calendar_name: calendarObj?.name || existing.employment.calendar_name,
        work_in_time: normalizeTimeHHmm(nextWorkIn),
        work_out_time: normalizeTimeHHmm(nextWorkOut),
      },
    }

    mockEmployees = mockEmployees.map((e) => (e.id === existing.id ? updated : e))
    return {
      data: toEmployeeDetail(updated, true),
      message: `บันทึกการแก้ไขข้อมูลพนักงานรหัส ${updated.employee_code} เรียบร้อยแล้ว`,
    }
  }

  // ฟอร์มแก้ไขไม่ได้ส่งบางช่องที่ Backend บังคับ (เช่น สัญชาติ อีเมลบริษัท บริษัท) จึงอ่านข้อมูลเดิมมาเติมก่อนส่ง
  const [current] = await Promise.all([api.get(`/v1/employees/${id}`).then((res) => res?.data), loadEmployeeOptions()])
  return withUiDetail(await callBackend(() => api.put(`/v1/employees/${id}`, toBackendPayload(payload, current))))
}

/**
 * ยื่นคำขอลาออกให้ CEO (Super admin) อนุมัติ (POST /v1/employees/{id}/resign → 202 · ผู้ใช้ยืนยันกติกา 18 ธ.ค. 2569)
 * ยังไม่เปลี่ยนสถานะหรือปิดบัญชีจนกว่าจะอนุมัติและพ้นวันที่มีผล 23:59:59 · คืน { data: รายละเอียดพนักงาน (มี resignation), message }
 */
export async function resignEmployee(id, { end_date, end_reason, note = '' }) {
  if (isDevMockEnabled) {
    await delay(180)
    const actor = await getMockActor()
    if (!actor || !['SA', 'ADMIN', 'HR'].includes(actor.role)) {
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN_ROLE',
        message: EMPLOYEE_ERROR_MESSAGES.FORBIDDEN_ROLE,
      })
    }

    const target = mockEmployees.find((e) => e.id === Number(id))
    if (!target) {
      throw new ApiError({
        status: 404,
        code: 'EMPLOYEE_NOT_FOUND',
        message: EMPLOYEE_ERROR_MESSAGES.EMPLOYEE_NOT_FOUND,
      })
    }

    if (actor.role !== 'SA' && target.org.company_id !== actor.company_id) {
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN_COMPANY_SCOPE',
        message: EMPLOYEE_ERROR_MESSAGES.FORBIDDEN_COMPANY_SCOPE,
      })
    }

    if (target.user_id === actor.id || target.employee_code === actor.employee_code) {
      throw new ApiError({
        status: 409,
        code: 'CANNOT_RESIGN_SELF',
        message: EMPLOYEE_ERROR_MESSAGES.CANNOT_RESIGN_SELF,
      })
    }

    if (target.status === 'resigned') {
      throw new ApiError({
        status: 409,
        code: 'ALREADY_RESIGNED',
        message: EMPLOYEE_ERROR_MESSAGES.ALREADY_RESIGNED,
      })
    }

    const errors = {}
    if (!end_date) errors.end_date = ['กรุณาระบุวันที่มีผลลาออก']
    if (!end_reason) errors.end_reason = ['กรุณาเลือกเหตุผลการสิ้นสุดการจ้าง']
    if (Object.keys(errors).length > 0) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: EMPLOYEE_ERROR_MESSAGES.VALIDATION_ERROR,
        errors,
      })
    }

    if (target.resignation) {
      throw new ApiError({
        status: 409,
        code: 'RESIGNATION_REQUEST_EXISTS',
        message: 'พนักงานคนนี้มีคำขอลาออกที่รออนุมัติหรือรอวันที่มีผลอยู่แล้ว',
      })
    }

    // dev mock: สร้างคำขอรออนุมัติ ยังไม่เปลี่ยนสถานะพนักงานหรือปิดบัญชี (เหมือน Backend)
    const updated = { ...target, resignation: { id: Date.now(), status: 'pending', end_date } }
    mockEmployees = mockEmployees.map((e) => (e.id === target.id ? updated : e))
    return {
      data: { ...toEmployeeDetail(updated, true), resignation: updated.resignation },
      message: 'ส่งคำขอลาออกให้ CEO พิจารณาอนุมัติแล้ว การลาออกจะมีผลเมื่อได้รับอนุมัติ',
    }
  }

  // Backend ปิดบัญชีเองเมื่อการลาออกมีผล (ResignationService) จึงไม่ส่ง deactivate_account
  const body = { end_date, end_reason }
  if (String(note ?? '').trim()) body.note = String(note).trim()
  return withUiDetail(await callBackend(() => api.post(`/v1/employees/${id}/resign`, body)))
}

/**
 * รายชื่อบริษัทปลายทางสำหรับย้ายพนักงาน (GET /v1/employees/transfer-companies)
 * Admin และ HR เห็นทุกบริษัทเฉพาะในรายการนี้ · คืน [{ id, name, branch }]
 */
export async function listTransferCompanies() {
  if (isDevMockEnabled) {
    const res = await listCompanies()
    return { data: (res?.data || []).map((c) => ({ id: c.id, name: c.name, branch: c.branch || null })) }
  }
  return api.get('/v1/employees/transfer-companies')
}

/**
 * ย้ายพนักงานไปบริษัทอื่น นับอายุงานต่อเนื่อง (POST /v1/employees/{id}/transfer · test-plan TR1–TR5)
 * Backend ล้างทีม ตำแหน่ง ปฏิทินวันหยุด และประธานเจ้าหน้าที่บริหาร ให้ HR บริษัทใหม่กำหนดที่หน้าแก้ไข
 */
export async function transferEmployee(id, { company_id, note = '' }) {
  if (isDevMockEnabled) {
    await delay(180)
    const target = mockEmployees.find((e) => e.id === Number(id))
    if (!target) {
      throw new ApiError({ status: 404, code: 'EMPLOYEE_NOT_FOUND', message: EMPLOYEE_ERROR_MESSAGES.EMPLOYEE_NOT_FOUND })
    }
    const companyId = Number(company_id)
    if (!companyId || companyId === target.org.company_id) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: EMPLOYEE_ERROR_MESSAGES.VALIDATION_ERROR,
        errors: { company_id: [companyId ? 'พนักงานสังกัดบริษัทนี้อยู่แล้ว กรุณาเลือกบริษัทอื่น' : 'กรุณาเลือกบริษัทที่จะย้ายไป'] },
      })
    }
    const company = ((await listCompanies())?.data || []).find((c) => c.id === companyId)
    const updated = {
      ...target,
      org: {
        ...target.org,
        company_id: companyId,
        company_name: company?.name || target.org.company_name,
        branch: company?.branch || '',
        team_id: null,
        team_name: '',
        position_id: null,
        position_name: '',
      },
      employment: { ...target.employment, calendar_id: null, calendar_name: '' },
    }
    mockEmployees = mockEmployees.map((e) => (e.id === target.id ? updated : e))
    return {
      data: toEmployeeDetail(updated, true),
      message: `ย้าย ${target.employee_code} ไปบริษัท ${company?.name || ''} เรียบร้อยแล้ว อายุงานและทดลองงานนับต่อเนื่อง`,
    }
  }

  return withUiDetail(
    await callBackend(() => api.post(`/v1/employees/${id}/transfer`, { company_id: Number(company_id), note: note.trim() || null })),
  )
}

/**
 * ลบพนักงานถาวรพร้อมข้อมูลทั้งหมด (DELETE /v1/employees/{id}) เฉพาะ Super admin
 * ห้ามลบตนเองและบัญชี Super admin · ต้องพิมพ์รหัสพนักงานให้ตรง (confirm_code) · รหัสที่ถูกลบนำไปใช้ใหม่ได้
 */
export async function forceDeleteEmployee(id, { confirm_code, reason }) {
  if (isDevMockEnabled) {
    await delay(180)
    const actor = await getMockActor()
    if (!actor || actor.role !== 'SA') {
      throw new ApiError({ status: 403, code: 'FORBIDDEN', message: 'เฉพาะ Super admin เท่านั้นที่ลบพนักงานถาวรได้' })
    }
    const target = mockEmployees.find((e) => e.id === Number(id))
    if (!target) {
      throw new ApiError({ status: 404, code: 'NOT_FOUND', message: EMPLOYEE_ERROR_MESSAGES.EMPLOYEE_NOT_FOUND })
    }
    if (target.user_id === actor.id || target.employee_code === actor.employee_code) {
      throw new ApiError({ status: 403, code: 'CANNOT_DELETE_SELF', message: 'ไม่สามารถลบข้อมูลพนักงานของตนเองได้' })
    }
    if (target.account?.role === 'SA') {
      throw new ApiError({ status: 403, code: 'CANNOT_DELETE_SUPER_ADMIN', message: 'ไม่สามารถลบพนักงานที่มีบทบาท Super admin ได้' })
    }
    if (confirm_code !== target.employee_code) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_FAILED',
        message: 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
        errors: { confirm_code: ['รหัสพนักงานที่พิมพ์ไม่ตรงกับพนักงานที่จะลบ'] },
      })
    }
    mockEmployees = mockEmployees.filter((e) => e.id !== target.id)
    return { message: `ลบพนักงาน ${target.employee_code} และข้อมูลทั้งหมดออกจากระบบถาวรเรียบร้อยแล้ว` }
  }

  return callBackend(() =>
    apiRequest(`/v1/employees/${Number(id)}`, { method: 'DELETE', body: { confirm_code, reason: blankToNull(reason) } }),
  )
}

/**
 * รับพนักงานที่ลาออกกลับเข้าทำงาน (POST /v1/employees/{id}/rehire) · ใช้รหัสพนักงานเดิม และเปิดรอบการจ้างใหม่
 * ทดลองงานและอายุงานนับใหม่ ไม่รวมกับรอบก่อน (CLAUDE.md) · form ใช้ชื่อตัวเลือกภาษาไทยเหมือนฟอร์มเพิ่มพนักงาน
 */
export async function rehireEmployee(id, form) {
  if (isDevMockEnabled) {
    await delay(180)
    const target = mockEmployees.find((e) => e.id === Number(id))
    if (!target) {
      throw new ApiError({ status: 404, code: 'EMPLOYEE_NOT_FOUND', message: 'ไม่พบข้อมูลพนักงานที่ต้องการ' })
    }
    const updated = { ...target, status: 'active', account: { ...target.account, is_active: true } }
    mockEmployees = mockEmployees.map((e) => (e.id === target.id ? updated : e))
    return {
      data: toEmployeeDetail(updated, true),
      message: `รับ ${updated.employee_code} กลับเข้าทำงานเรียบร้อยแล้ว (รหัสเดิม รอบการจ้างใหม่)`,
    }
  }

  await loadEmployeeOptions()
  const employment = {
    company_id: idOrNull(form.company_id),
    position_id: idOrNull(form.position_id),
    team_id: idOrNull(form.team_id),
    location_id: null,
    work_place: form.work_place || 'office',
    job_level: toJobLevelCode(form.job_level),
    start_date: form.start_date,
    supervisor_id: null,
    calendar_id: idOrNull(form.calendar_id),
    employee_type: codeOf(EMPLOYEE_TYPE_CODES, form.employee_type),
    employment_type: codeOf(EMPLOYMENT_TYPE_CODES, form.employment_type),
    manpower_type: codeOf(MANPOWER_TYPE_CODES, form.manpower_type),
    contract_end_date: blankToNull(form.contract_end_date),
    work_in_time: form.work_in_time,
    work_out_time: form.work_out_time,
    role_code: form.role_code,
  }
  if (blankToNull(form.license_no)) employment.license_no = form.license_no
  return withUiDetail(await callBackend(() => api.post(`/v1/employees/${id}/rehire`, { employment })))
}

/**
 * แปลงพนักงานเดิมเป็นนักศึกษาฝึกงาน หรือแปลงกลับเป็นพนักงานประจำ (POST /v1/employees/{id}/convert-type · 21 ธ.ค. 2569)
 * to = 'intern' | 'regular' · เป็น Intern: internship_start_date (ว่าง = วันเริ่มงานเดิม · วันเริ่มงานเปลี่ยนตามเสมอ) กับ employment_type (paid / unpaid)
 * แปลงกลับ: employee_type เป็นชื่อตัวเลือกภาษาไทยเหมือนฟอร์มเพิ่มพนักงาน · Backend เปลี่ยน role ของบัญชี (Employee ↔ Intern) พร้อมกัน
 * internship_end_mode (22 ธ.ค. 2569): 'auto' = ตามจำนวนวันของบริษัท · 'custom' = ใช้ internship_end_date ว่าง = ยังไม่ทราบ
 */
export async function convertEmployeeType(id, { to, internship_start_date, internship_end_mode, internship_end_date, employment_type, employee_type, reason } = {}) {
  if (isDevMockEnabled) {
    await delay(180)
    const target = mockEmployees.find((e) => e.id === Number(id))
    if (!target) {
      throw new ApiError({ status: 404, code: 'EMPLOYEE_NOT_FOUND', message: 'ไม่พบข้อมูลพนักงานที่ต้องการ' })
    }
    const toIntern = to === 'intern'
    const updated = {
      ...target,
      employment: { ...target.employment, employee_type: toIntern ? 'นักศึกษาฝึกงาน' : employee_type || 'พนักงานประจำ' },
    }
    mockEmployees = mockEmployees.map((e) => (e.id === target.id ? updated : e))
    return {
      data: toEmployeeDetail(updated, true),
      message: toIntern
        ? `แปลง ${updated.employee_code} เป็นนักศึกษาฝึกงานเรียบร้อยแล้ว`
        : `แปลง ${updated.employee_code} กลับเป็นพนักงานประจำเรียบร้อยแล้ว`,
    }
  }

  await loadEmployeeOptions()
  const body = { to }
  if (to === 'intern') {
    if (blankToNull(internship_start_date)) body.internship_start_date = internship_start_date
    if (internship_end_mode === 'custom') {
      body.internship_end_mode = 'custom'
      body.internship_end_date = blankToNull(internship_end_date)
    }
    if (employment_type) body.employment_type = employment_type
  } else {
    body.employee_type = codeOf(EMPLOYEE_TYPE_CODES, employee_type) || employee_type
  }
  if (blankToNull(reason)) body.reason = reason.trim()
  return withUiDetail(await callBackend(() => api.post(`/v1/employees/${Number(id)}/convert-type`, body)))
}

export async function getMyProfile() {
  if (isDevMockEnabled) {
    await delay()
    const actor = await getMockActor()
    if (!actor) {
      throw new ApiError({
        status: 401,
        code: 'UNAUTHENTICATED',
        message: EMPLOYEE_ERROR_MESSAGES.UNAUTHENTICATED,
      })
    }
    const found = mockEmployees.find(
      (e) => e.user_id === actor.id || e.employee_code === actor.employee_code,
    )
    if (!found) {
      throw new ApiError({
        status: 404,
        code: 'PROFILE_NOT_FOUND',
        message: EMPLOYEE_ERROR_MESSAGES.PROFILE_NOT_FOUND,
      })
    }
    return { data: toEmployeeDetail(found, true) }
  }

  return withUiDetail(await api.get('/v1/employees/me'))
}

/**
 * ย่อรูปและหมุนให้ตรงตามที่ถ่ายก่อนส่ง เพราะรูปจากมือถือเก็บทิศทางไว้ในข้อมูลแฝงที่ Backend ตัดออก
 * แปลงไม่ได้ (เบราว์เซอร์เก่า) ส่งไฟล์เดิม
 */
async function prepareAvatar(file) {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
    return blob ? new File([blob], 'avatar.jpg', { type: 'image/jpeg' }) : file
  } catch {
    return file
  }
}

/** อัปโหลดรูปโปรไฟล์ของพนักงานที่เข้าสู่ระบบ (POST /v1/employees/me/avatar) */
export async function uploadMyAvatar(file) {
  if (isDevMockEnabled) {
    await delay(150)
    const previewUrl = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : ''
    const actor = await getMockActor()
    if (actor) {
      mockEmployees = mockEmployees.map((e) =>
        e.user_id === actor.id || e.employee_code === actor.employee_code
          ? { ...e, avatar_url: previewUrl }
          : e,
      )
    }
    return {
      data: { avatar_url: previewUrl },
      message: 'อัปเดตรูปโปรไฟล์เรียบร้อยแล้ว',
    }
  }

  const formData = new FormData()
  formData.append('avatar', await prepareAvatar(file))
  return callBackend(() => api.post('/v1/employees/me/avatar', formData))
}

export async function listHolidayCalendars(companyId) {
  if (isDevMockEnabled) {
    await delay(80)
    const id = Number(companyId)
    const list = id
      ? MOCK_HOLIDAY_CALENDARS.filter((c) => c.company_id === id)
      : MOCK_HOLIDAY_CALENDARS
    return {
      data: (list.length > 0 ? list : [MOCK_HOLIDAY_CALENDARS[0]]).map((c) => ({ ...c })),
    }
  }

  const params = new URLSearchParams()
  if (companyId) params.set('company_id', String(companyId))
  const qs = params.toString()
  return api.get(`/v1/holiday-calendars${qs ? `?${qs}` : ''}`)
}
