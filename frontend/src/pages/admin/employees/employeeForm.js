// โครงสร้างช่องของฟอร์มพนักงาน 3 หน้า · key ของแต่ละช่องเป็น path เดียวกับ body ของ API และ key ของ error ที่ Backend ส่งกลับ

export const STEP_FIELDS = {
  1: [
    { path: 'profile.nationality_type', label: 'สัญชาติ', type: 'select', options: 'nationality_types' },
    { path: 'profile.title_prefix', label: 'คำนำหน้า', type: 'select', options: 'title_prefixes' },
    { path: 'profile.first_name_th', label: 'ชื่อภาษาไทย' },
    { path: 'profile.last_name_th', label: 'นามสกุลภาษาไทย' },
    { path: 'profile.first_name_en', label: 'ชื่อภาษาอังกฤษ' },
    { path: 'profile.last_name_en', label: 'นามสกุลภาษาอังกฤษ' },
    { path: 'profile.nickname_th', label: 'ชื่อเล่นภาษาไทย', optional: true },
    { path: 'profile.nickname_en', label: 'ชื่อเล่นภาษาอังกฤษ', optional: true },
    { path: 'profile.birth_date', label: 'วันเกิด', type: 'date' },
    { path: 'profile.gender', label: 'เพศ', type: 'select', options: 'genders' },
    { path: 'profile.national_id', label: 'เลขบัตรประชาชน 13 หลัก', showIf: (v) => v['profile.nationality_type'] === 'thai', sensitive: true },
    { path: 'profile.passport_no', label: 'เลขหนังสือเดินทาง', showIf: (v) => v['profile.nationality_type'] === 'foreign', sensitive: true },
  ],
  2: [
    { path: 'contact.email', label: 'อีเมลบริษัท (ใช้เข้าระบบ)', type: 'email' },
    { path: 'contact.work_phone', label: 'เบอร์ที่ทำงาน', optional: true },
    { path: 'contact.personal_email', label: 'อีเมลส่วนตัว', type: 'email' },
    { path: 'contact.personal_phone', label: 'เบอร์มือถือ' },
    { path: 'contact.line_id', label: 'LINE ID', optional: true },
    { path: 'addresses.current.country', label: 'ประเทศ (ที่อยู่ปัจจุบัน)' },
    { path: 'addresses.current.address_line', label: 'บ้านเลขที่ หมู่ ซอย ถนน' },
    { path: 'addresses.current.subdistrict', label: 'แขวง / ตำบล' },
    { path: 'addresses.current.district', label: 'เขต / อำเภอ' },
    { path: 'addresses.current.province', label: 'จังหวัด' },
    { path: 'addresses.current.postal_code', label: 'รหัสไปรษณีย์' },
    { path: 'emergency_contacts.0.first_name', label: 'ชื่อผู้ติดต่อฉุกเฉิน' },
    { path: 'emergency_contacts.0.last_name', label: 'นามสกุลผู้ติดต่อฉุกเฉิน' },
    { path: 'emergency_contacts.0.relationship', label: 'ความสัมพันธ์' },
    { path: 'emergency_contacts.0.phone', label: 'เบอร์ผู้ติดต่อฉุกเฉิน' },
  ],
  3: [
    { path: 'employment.company_id', label: 'บริษัท', type: 'select', options: 'companies', number: true },
    { path: 'employment.position_id', label: 'ตำแหน่งงาน', type: 'select', options: 'positions', number: true },
    { path: 'employment.team_id', label: 'ทีม', type: 'select', options: 'teams', number: true, optional: true },
    { path: 'employment.location_id', label: 'สถานที่ทำงาน (จุด check in)', type: 'select', options: 'locations', number: true },
    { path: 'employment.supervisor_id', label: 'ผู้บังคับบัญชา', type: 'select', options: 'supervisors', number: true, optional: true },
    { path: 'employment.calendar_id', label: 'ปฏิทินวันหยุด', type: 'select', options: 'calendars', number: true, optional: true },
    { path: 'employment.job_level', label: 'ระดับตำแหน่ง', type: 'select', options: 'job_levels' },
    { path: 'employment.start_date', label: 'วันเริ่มงาน', type: 'date' },
    { path: 'employment.employee_type', label: 'ประเภทพนักงาน', type: 'select', options: 'employee_types' },
    { path: 'employment.employment_type', label: 'ประเภทการจ้าง', type: 'select', options: 'employment_types' },
    { path: 'employment.manpower_type', label: 'ประเภทกำลังคน', type: 'select', options: 'manpower_types' },
    { path: 'employment.contract_end_date', label: 'วันสิ้นสุดสัญญาจ้าง', type: 'date', optional: true },
    { path: 'employment.license_no', label: 'เลขที่ใบขับขี่', optional: true, sensitive: true },
    { path: 'employment.work_in_time', label: 'เวลาเข้างาน', type: 'time' },
    { path: 'employment.work_out_time', label: 'เวลาออกงาน', type: 'time' },
    { path: 'employment.role_code', label: 'role ของบัญชี', type: 'select', options: 'roles', createOnly: true },
  ],
}

export const STEP_TITLES = { 1: 'ข้อมูลพนักงาน', 2: 'ข้อมูลการติดต่อ', 3: 'ข้อมูลการจ้างงาน' }

export function fieldsOf(step, mode) {
  return STEP_FIELDS[step].filter((f) => !(f.createOnly && mode === 'update'))
}

/** แปลงค่าฟอร์ม (key เป็น path) เป็น body แบบซ้อนของ API · ช่องว่างส่งเป็น null */
export function toPayload(values, steps, mode) {
  const payload = {}
  for (const step of steps) {
    for (const field of fieldsOf(step, mode)) {
      if (field.showIf && !field.showIf(values)) continue
      const raw = values[field.path]
      // ตอนแก้ไข เลขอ่อนไหวที่ไม่กรอกจะไม่ส่ง เพื่อให้ Backend คงค่าเดิม
      if (field.sensitive && mode !== 'create' && (raw ?? '') === '') continue
      const value = raw === '' || raw === undefined ? null : field.number ? Number(raw) : raw
      setIn(payload, field.path, value)
    }
  }
  return payload
}

function setIn(target, path, value) {
  const keys = path.split('.')
  let node = target
  keys.forEach((key, index) => {
    if (index === keys.length - 1) {
      node[key] = value
      return
    }
    if (node[key] === undefined) node[key] = /^\d+$/.test(keys[index + 1]) ? [] : {}
    node = node[key]
  })
}

/** เติมฟอร์มจากข้อมูลรายคนที่ API ส่งมา (เลขอ่อนไหวเว้นว่าง เพราะ API ส่งเฉพาะแบบปิดบัง) */
export function fromDetail(detail) {
  const values = {}
  for (const step of [1, 2, 3]) {
    for (const field of STEP_FIELDS[step]) {
      if (field.sensitive) continue
      const value = field.path.split('.').reduce((node, key) => (node == null ? undefined : node[key]), detail)
      values[field.path] = value == null ? '' : String(value)
    }
  }
  values['employment.role_code'] = detail.account?.role_code === 'LEAD' ? 'LEAD' : 'EMP'
  return values
}

/** ข้อมูลสมมติสำหรับทดลอง · เลขบัตรขึ้นต้น 19999 ไม่ใช่เลขจริง */
export function sampleValues(lists) {
  const n = String(Date.now()).slice(-5)
  const company = lists.companies[0]?.value ?? ''
  const pick = (name) => lists[name].find((o) => o.company_id === Number(company))?.value ?? ''
  return {
    'profile.nationality_type': 'thai', 'profile.title_prefix': 'นาย',
    'profile.first_name_th': `ทดลอง${n}`, 'profile.last_name_th': 'สมมติ',
    'profile.first_name_en': `Test${n}`, 'profile.last_name_en': 'Sample',
    'profile.nickname_th': 'ทด', 'profile.nickname_en': '', 'profile.birth_date': '1998-05-12', 'profile.gender': 'male',
    'profile.national_id': `19999000${n}`, 'profile.passport_no': '',
    'contact.email': `test${n}@example.com`, 'contact.work_phone': '', 'contact.personal_email': `test${n}@example.net`,
    'contact.personal_phone': '081-000-0000', 'contact.line_id': '',
    'addresses.current.country': 'Thailand', 'addresses.current.address_line': '1 ถนนตัวอย่าง',
    'addresses.current.subdistrict': 'แขวงตัวอย่าง', 'addresses.current.district': 'เขตตัวอย่าง',
    'addresses.current.province': 'กรุงเทพมหานคร', 'addresses.current.postal_code': '10110',
    'emergency_contacts.0.first_name': 'ผู้ติดต่อ', 'emergency_contacts.0.last_name': 'สมมติ',
    'emergency_contacts.0.relationship': 'มารดา', 'emergency_contacts.0.phone': '089-000-0000',
    'employment.company_id': String(company), 'employment.position_id': String(pick('positions')),
    'employment.team_id': '', 'employment.location_id': String(pick('locations')), 'employment.supervisor_id': '', 'employment.calendar_id': '',
    'employment.job_level': 'staff', 'employment.start_date': new Date().toISOString().slice(0, 10),
    'employment.employee_type': 'probationary', 'employment.employment_type': 'monthly', 'employment.manpower_type': 'new',
    'employment.contract_end_date': '', 'employment.license_no': '',
    'employment.work_in_time': '09:30', 'employment.work_out_time': '18:30', 'employment.role_code': 'EMP',
  }
}
