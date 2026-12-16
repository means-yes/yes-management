/**
 * แยกข้อความที่วางรวมกัน (เช่น คัดลอกจากใบสมัครหรือแชต) เป็นค่าของช่องในฟอร์มเพิ่มพนักงาน
 * คืนเฉพาะช่องที่พบข้อมูล ช่องที่ไม่พบจะไม่อยู่ในผลลัพธ์ หน้าจอจึงคงช่องนั้นว่างไว้
 * เป็น pure function (ไม่พึ่ง React) เพื่อทดสอบด้วย node:test ได้
 */

const THAI_CHAR = /[฀-๿]/

// อีเมลบริการทั่วไป = อีเมลส่วนตัว ส่วนโดเมนอื่นถือเป็นอีเมลบริษัท (ใช้เมื่อข้อความไม่ได้ระบุหัวข้อ)
const PERSONAL_EMAIL_DOMAINS = /@(gmail|googlemail|hotmail|outlook|live|yahoo|icloud|me|msn|proton|protonmail)\./i

const THAI_MONTHS = [
  ['มกราคม', 'ม.ค.'],
  ['กุมภาพันธ์', 'ก.พ.'],
  ['มีนาคม', 'มี.ค.'],
  ['เมษายน', 'เม.ย.'],
  ['พฤษภาคม', 'พ.ค.'],
  ['มิถุนายน', 'มิ.ย.'],
  ['กรกฎาคม', 'ก.ค.'],
  ['สิงหาคม', 'ส.ค.'],
  ['กันยายน', 'ก.ย.'],
  ['ตุลาคม', 'ต.ค.'],
  ['พฤศจิกายน', 'พ.ย.'],
  ['ธันวาคม', 'ธ.ค.'],
]
const EN_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

// คำนำหน้า: รูปที่พบในข้อความ → ค่าในฟอร์ม และเพศที่อนุมานได้
const PREFIXES = [
  { pattern: 'นางสาว', value: 'นางสาว', gender: 'female' },
  { pattern: 'น.ส.', value: 'นางสาว', gender: 'female' },
  { pattern: 'นาง', value: 'นาง', gender: 'female' },
  { pattern: 'นาย', value: 'นาย', gender: 'male' },
  { pattern: 'mrs.', value: 'Mrs.', gender: 'female' },
  { pattern: 'mrs', value: 'Mrs.', gender: 'female' },
  { pattern: 'miss', value: 'Ms.', gender: 'female' },
  { pattern: 'ms.', value: 'Ms.', gender: 'female' },
  { pattern: 'ms', value: 'Ms.', gender: 'female' },
  { pattern: 'mr.', value: 'Mr.', gender: 'male' },
  { pattern: 'mr', value: 'Mr.', gender: 'male' },
]

// หัวข้อที่รู้จัก (ไทย/อังกฤษ) → ชื่อช่อง · เรียงหัวข้อยาวก่อนตอนจับคู่ เพื่อไม่ให้ "ชื่อ" กิน "ชื่อเล่น"
const LABELS = {
  current_address: ['ที่อยู่ปัจจุบัน', 'current address'],
  registered_address: ['ที่อยู่ตามทะเบียนบ้าน', 'ที่อยู่ตามบัตรประชาชน', 'ทะเบียนบ้าน', 'อยู่บ้านเลขที่', 'บ้านเลขที่', 'ที่อยู่', 'registered address', 'address'],
  emergency_phone: [
    'เบอร์โทรผู้ติดต่อฉุกเฉิน',
    'เบอร์ผู้ติดต่อฉุกเฉิน',
    'เบอร์โทรฉุกเฉิน',
    'เบอร์ติดต่อฉุกเฉิน',
    'เบอร์ฉุกเฉิน',
    'emergency phone',
    'emergency tel',
  ],
  emergency_relationship: ['ความสัมพันธ์', 'เกี่ยวข้องเป็น', 'relationship', 'relation'],
  emergency_name: ['ชื่อผู้ติดต่อฉุกเฉิน', 'ผู้ติดต่อกรณีฉุกเฉิน', 'ผู้ติดต่อฉุกเฉิน', 'ติดต่อฉุกเฉิน', 'emergency contact name', 'emergency contact', 'emergency name'],
  national_id: ['เลขประจำตัวประชาชน', 'เลขบัตรประชาชน', 'บัตรประชาชน', 'เลขบัตร', 'national id', 'id card', 'citizen id'],
  passport_no: ['เลขหนังสือเดินทาง', 'หนังสือเดินทาง', 'พาสปอร์ต', 'passport no', 'passport'],
  license_no: ['เลขที่ใบขับขี่', 'เลขใบขับขี่', 'ใบขับขี่', 'driving license', 'driver license', 'license no'],
  nickname_th: ['ชื่อเล่น (ภาษาไทย)', 'ชื่อเล่นภาษาไทย', 'ชื่อเล่นไทย'],
  nickname_en: ['ชื่อเล่น (ภาษาอังกฤษ)', 'ชื่อเล่นภาษาอังกฤษ', 'ชื่อเล่นอังกฤษ'],
  nickname: ['ชื่อเล่น', 'nickname', 'nick name'],
  name_en: ['ชื่อ-นามสกุล (ภาษาอังกฤษ)', 'ชื่อ-นามสกุลภาษาอังกฤษ', 'ชื่อภาษาอังกฤษ', 'ชื่ออังกฤษ', 'ชื่อ (ภาษาอังกฤษ)', 'english name', 'full name', 'name'],
  name_th: ['ชื่อ-นามสกุล (ภาษาไทย)', 'ชื่อ-นามสกุลภาษาไทย', 'ชื่อ-นามสกุล', 'ชื่อ - นามสกุล', 'ชื่อ นามสกุล', 'ชื่อนามสกุล', 'ชื่อ-สกุล', 'ชื่อภาษาไทย', 'ชื่อไทย', 'ชื่อ (ภาษาไทย)'],
  last_name_th: ['นามสกุล (ภาษาไทย)', 'นามสกุลภาษาไทย', 'นามสกุล', 'สกุล'],
  last_name_en: ['last name', 'lastname', 'surname', 'family name'],
  first_name_en: ['first name', 'firstname', 'given name'],
  first_name_th: ['ชื่อจริง', 'ชื่อ'],
  title_prefix: ['คำนำหน้าชื่อ', 'คำนำหน้า', 'title'],
  gender: ['เพศ', 'gender', 'sex'],
  birth_date: ['วันเดือนปีเกิด', 'วัน/เดือน/ปีเกิด', 'วันเกิด', 'เกิดวันที่', 'date of birth', 'birth date', 'birthdate', 'birthday', 'born on', 'born', 'dob'],
  email: ['อีเมลบริษัท', 'อีเมลที่ทำงาน', 'อีเมลงาน', 'อีเมล์บริษัท', 'work email', 'company email'],
  personal_email: ['อีเมลส่วนตัว', 'อีเมล์ส่วนตัว', 'personal email'],
  any_email: ['อีเมล', 'อีเมล์', 'e-mail', 'email', 'mail'],
  personal_phone: ['เบอร์โทรศัพท์มือถือ', 'เบอร์โทรศัพท์', 'เบอร์มือถือ', 'โทรศัพท์มือถือ', 'โทรศัพท์', 'เบอร์โทร', 'มือถือ', 'เบอร์', 'โทร', 'mobile phone', 'mobile', 'phone', 'tel'],
  line_id: ['ไอดีไลน์', 'line id', 'lineid', 'ไลน์', 'line'],
  subdistrict: ['แขวง/ตำบล', 'ตำบล/แขวง', 'แขวง', 'ตำบล', 'subdistrict', 'sub-district'],
  district: ['เขต/อำเภอ', 'อำเภอ/เขต', 'อำเภอ', 'เขต', 'district'],
  province: ['จังหวัด', 'province'],
  postal_code: ['รหัสไปรษณีย์', 'postal code', 'postcode', 'zip code', 'zip'],
  start_date: ['วันเริ่มงาน', 'วันที่เริ่มงาน', 'เริ่มงานวันที่', 'เริ่มงาน', 'start date'],
  contract_end_date: ['วันสิ้นสุดสัญญาจ้าง', 'วันสิ้นสุดสัญญา', 'สิ้นสุดสัญญา', 'contract end date', 'contract end'],
  team: ['ทีม', 'แผนก', 'สังกัด', 'team', 'department'],
  position: ['ตำแหน่งงาน', 'ตำแหน่ง', 'position', 'job title'],
}

// หัวข้อที่ไม่ใช้ตัดประโยคกลางบรรทัด: ส่วนย่อยของที่อยู่ (แขวง เขต จังหวัด อยู่ในประโยคที่อยู่เดียวกัน)
// และคำสั้นที่ซ้อนอยู่ในคำอื่นได้ง่าย · หัวข้อเหล่านี้ยังใช้ได้เมื่ออยู่ต้นบรรทัด
const LINE_START_ONLY_FIELDS = new Set(['subdistrict', 'district', 'province', 'postal_code'])
const LINE_START_ONLY_ALIASES = new Set(['ชื่อ', 'สกุล', 'name', 'mail', 'line', 'tel', 'title', 'sex', 'zip', 'team', 'dob', 'address', 'relation'])

// หัวข้อที่ตามด้วยค่าภาษาไทยโดยไม่เว้นวรรคได้ เช่น "ชื่อเล่นชาย" "ความสัมพันธ์มารดา"
const NO_SPACE_ALIASES = new Set(['ชื่อเล่น', 'ความสัมพันธ์'])

const LABEL_ENTRIES = Object.entries(LABELS)
  .flatMap(([field, aliases]) =>
    aliases.map((alias) => ({
      field,
      alias: alias.toLowerCase(),
      midLine: !LINE_START_ONLY_FIELDS.has(field) && !LINE_START_ONLY_ALIASES.has(alias.toLowerCase()),
    })),
  )
  .sort((a, b) => b.alias.length - a.alias.length)

// ตัวคั่นหลังหัวข้อ: เครื่องหมาย (: = -) คำเชื่อม (คือ เป็น ได้แก่) หรือเว้นวรรค
const LABEL_SEPARATOR = /^\s*(?:[:：=\-–]|คือ|เป็น|ได้แก่|is)\s*|^\s+/i

/** ตัดเครื่องหมายนำหน้าบรรทัด เช่น "- ", "• ", "1. " */
function stripBullet(line) {
  return line.replace(/^\s*(?:[-*•●▪]+|\d{1,2}[.)])\s*/, '').trim()
}

/**
 * หัวข้อที่ตำแหน่ง index ของบรรทัด · คืน { field, alias, valueStart } หรือ null
 * หลังหัวข้อต้องเป็นตัวคั่น หรือค่าที่ไม่ใช่อักษรไทย (เช่น "โทร081...") เพื่อกัน "ทีม" จับ "ทีมงาน"
 */
function labelAt(line, lower, index) {
  for (const entry of LABEL_ENTRIES) {
    if (index > 0 && !entry.midLine) continue
    if (!lower.startsWith(entry.alias, index)) continue
    // หัวข้อภาษาอังกฤษกลางบรรทัดต้องไม่ติดกับตัวอักษรอังกฤษข้างหน้า
    if (index > 0 && /[a-z]/i.test(entry.alias[0]) && /[a-z]/i.test(line[index - 1])) continue
    const after = index + entry.alias.length
    const rest = line.slice(after)
    const sep = rest.match(LABEL_SEPARATOR)
    if (!sep && rest.length > 0 && THAI_CHAR.test(rest[0]) && !NO_SPACE_ALIASES.has(entry.alias)) continue
    if (!sep && rest.length > 0 && /[a-z]/i.test(rest[0]) && /[a-z]/i.test(entry.alias.slice(-1))) continue
    return { field: entry.field, alias: entry.alias, valueStart: after + (sep ? sep[0].length : 0) }
  }
  return null
}

/**
 * แบ่งบรรทัดเป็นช่วงตามหัวข้อที่พบ (รองรับข้อความแบบประโยค เช่น "เบอร์ 081... อีเมล a@b.com")
 * คืน { prefix: ข้อความก่อนหัวข้อแรก, parts: [{ field, value }] }
 */
function splitByLabels(line) {
  const lower = line.toLowerCase()
  const found = []
  let i = 0
  while (i < line.length) {
    const hit = labelAt(line, lower, i)
    if (hit) {
      found.push({ ...hit, index: i })
      // เริ่มหาหัวข้อถัดไปหลังตัวแรกของค่า เพราะค่าอาจขึ้นต้นด้วยคำเดียวกับหัวข้อ เช่น "ทีม: ทีม Dev"
      i = Math.max(hit.valueStart, i) + 1
    } else {
      i += 1
    }
  }
  const parts = found.map((hit, n) => ({
    field: hit.field,
    value: line
      .slice(hit.valueStart, n + 1 < found.length ? found[n + 1].index : line.length)
      .replace(/^[\s,;:]+|[\s,;]+$/g, ''),
  }))
  return { prefix: found.length ? line.slice(0, found[0].index).trim() : line.trim(), parts }
}

export function digitsOnly(value, max) {
  const digits = String(value ?? '').replace(/\D/g, '')
  return typeof max === 'number' ? digits.slice(0, max) : digits
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

function toIsoDate(day, month, year) {
  let y = Number(year)
  if (y < 100) y += y > 40 ? 2500 : 2000 // ปี 2 หลัก: 40 ขึ้นไปถือเป็น พ.ศ. 25xx
  if (y > 2400) y -= 543 // พ.ศ. → ค.ศ.
  const m = Number(month)
  const d = Number(day)
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= 2200)) return null
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCMonth() !== m - 1) return null // เช่น 31/02
  return `${y}-${pad2(m)}-${pad2(d)}`
}

/** อ่านวันที่รูปแบบ dd/mm/yyyy, yyyy-mm-dd, "12 มกราคม 2540", "12 Jan 1997" · ปี พ.ศ. แปลงเป็น ค.ศ. */
export function parseDate(text) {
  const s = String(text || '')
  let m = s.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/)
  if (m) return toIsoDate(m[3], m[2], m[1])
  m = s.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/)
  if (m) return toIsoDate(m[1], m[2], m[3])
  for (let i = 0; i < THAI_MONTHS.length; i += 1) {
    for (const name of THAI_MONTHS[i]) {
      const re = new RegExp(`(\\d{1,2})\\s*${name.replace(/\./g, '\\.')}\\s*(?:พ\\.ศ\\.|ค\\.ศ\\.)?\\s*(\\d{2,4})`)
      m = s.match(re)
      if (m) return toIsoDate(m[1], i + 1, m[2])
    }
  }
  m = s.match(/\b(\d{1,2})\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})\b/i)
  if (m && EN_MONTHS.includes(m[2].toLowerCase())) return toIsoDate(m[1], EN_MONTHS.indexOf(m[2].toLowerCase()) + 1, m[3])
  return null
}

/** แยกคำนำหน้าออกจากชื่อเต็ม · คืน { prefix, gender, first, last } */
export function splitName(fullName) {
  let rest = String(fullName || '').trim().replace(/\s+/g, ' ')
  let prefix = null
  const lower = rest.toLowerCase()
  for (const p of PREFIXES) {
    if (!lower.startsWith(p.pattern)) continue
    const after = rest.slice(p.pattern.length)
    // คำนำหน้าภาษาอังกฤษต้องตามด้วยช่องว่างหรือจุด · ภาษาไทยติดชื่อได้ (นายสมชาย)
    if (/^[a-z]/i.test(p.pattern) && after && !/^[\s.]/.test(after)) continue
    prefix = p
    rest = after.replace(/^[.\s]+/, '')
    break
  }
  const parts = rest.split(' ').filter(Boolean)
  return {
    prefix: prefix?.value || null,
    gender: prefix?.gender || null,
    first: parts[0] || '',
    last: parts.slice(1).join(' '),
  }
}

/** แยกที่อยู่บรรทัดเดียวเป็นส่วน ๆ · ส่วนที่ไม่พบไม่อยู่ในผลลัพธ์ */
export function parseAddress(text) {
  let s = String(text || '').trim().replace(/\s+/g, ' ')
  const out = {}
  const take = (re, key, normalize = (v) => v) => {
    const m = s.match(re)
    if (!m) return
    out[key] = normalize(m[1].trim())
    s = (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).trim()
  }
  take(/(?:รหัสไปรษณีย์\s*)?\b(\d{5})\b\s*$/, 'postal_code')
  if (!out.postal_code) take(/\b(\d{5})\b/, 'postal_code')
  take(/(?:จังหวัด|จ\.)\s*([^\s,]+)/, 'province')
  if (!out.province) {
    take(/(กรุงเทพ(?:มหานคร|ฯ)?|กทม\.?)/, 'province', () => 'กรุงเทพมหานคร')
  }
  take(/(?:อำเภอ|อ\.|เขต)\s*([^\s,]+)/, 'district')
  take(/(?:ตำบล|ต\.|แขวง)\s*([^\s,]+)/, 'subdistrict')
  const line = s.replace(/[\s,]+$/, '').replace(/^[\s,]+/, '').replace(/\s*,\s*,/g, ',')
  if (line) out.address_line = line
  return out
}

function normalizeGender(value) {
  const v = String(value || '').trim().toLowerCase()
  if (/^(ชาย|male|m|ผู้ชาย)$/.test(v)) return 'male'
  if (/^(หญิง|female|f|ผู้หญิง)$/.test(v)) return 'female'
  if (/^(อื่น|other)/.test(v)) return 'other'
  return null
}

function normalizePrefix(value) {
  const { prefix } = splitName(`${value} x`)
  return prefix
}

/** หา id จากชื่อในรายการ (ทีม/ตำแหน่ง) · ตรงทั้งคำก่อน แล้วจึงหาแบบมีคำนั้นอยู่ */
function matchOption(value, options) {
  const v = String(value || '').trim().toLowerCase()
  if (!v || !Array.isArray(options)) return null
  const exact = options.find((o) => String(o.name || '').trim().toLowerCase() === v)
  const hit = exact || options.find((o) => {
    const name = String(o.name || '').trim().toLowerCase()
    return name && (name.includes(v) || v.includes(name))
  })
  return hit ? String(hit.id) : null
}

// เบอร์ไทย 0xxxxxxxxx หรือ +66 · รับขีดและเว้นวรรคคั่นได้ทุกตำแหน่ง (081-234-5678, 081 234 5678)
const PHONE_RE = /(?:\+66[\s-]?|\b0)\d(?:[\s-]?\d){7,9}\b/g
const NATIONAL_ID_RE = /\b\d[\s-]?\d{4}[\s-]?\d{5}[\s-]?\d{2}[\s-]?\d\b/
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const THAI_NAME_RE = /(นางสาว|น\.ส\.|นาง|นาย)\s*([฀-๿]+)\s+([฀-๿]+)/
const ENGLISH_NAME_RE = /\b(Mrs|Mr|Ms|Miss)\.?\s+([A-Z][A-Za-z'-]+)\s+([A-Z][A-Za-z'-]+)/

function normalizePhone(raw) {
  let digits = digitsOnly(raw)
  if (digits.startsWith('66') && digits.length === 11) digits = `0${digits.slice(2)}`
  return digits.slice(0, 10)
}

// ---- เดาข้อความที่ไม่มีหัวข้อ ----

const THAI_MONTH_ALT = THAI_MONTHS.flat().map((n) => n.replace(/\./g, '\\.')).join('|')
const DATE_PATTERNS = [
  /\b\d{4}-\d{1,2}-\d{1,2}\b/,
  /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/,
  new RegExp(`\\d{1,2}\\s*(?:${THAI_MONTH_ALT})\\s*(?:พ\\.ศ\\.|ค\\.ศ\\.)?\\s*\\d{2,4}`),
  /\b\d{1,2}\s+[a-z]{3}[a-z]*\.?,?\s+\d{4}\b/i,
]
// คำที่บอกว่าบรรทัดเป็นที่อยู่ (แขวง เขต ตำบล อำเภอ จังหวัด กรุงเทพ)
const ADDRESS_MARKER_RE = /(?:ตำบล|ต\.|แขวง|อำเภอ|อ\.|เขต|จังหวัด|จ\.)\s*[฀-๿]|กรุงเทพ|กทม/
// จุดเริ่มต้นของที่อยู่: บ้านเลขที่ หรือ ถนน ซอย หมู่
const ADDRESS_START_RE = /(?:(?:บ้านเลขที่|เลขที่)\s*)?\d{1,4}(?:\/\d{1,4})?(?=\s|$)|ถ\.|ถนน|ซ\.|ซอย|หมู่|ม\./
// บรรทัดที่มีแค่บ้านเลขที่หรือถนน (ส่วนหน้าของที่อยู่ที่ขึ้นบรรทัดใหม่)
const ADDRESS_HEAD_RE = /^\s*(?:(?:(?:บ้านเลขที่|เลขที่)\s*)?\d{1,4}(?:\/\d{1,4})?(?:\s|$)|ถ\.|ถนน|ซ\.|ซอย|หมู่|ม\.)/
const RELATIONSHIPS = new Set([
  'บิดา', 'พ่อ', 'มารดา', 'แม่', 'สามี', 'ภรรยา', 'ภริยา', 'คู่สมรส', 'แฟน', 'พี่', 'น้อง', 'พี่ชาย', 'พี่สาว', 'น้องชาย', 'น้องสาว',
  'ลูก', 'บุตร', 'บุตรชาย', 'บุตรสาว', 'ญาติ', 'ลุง', 'ป้า', 'น้า', 'อา', 'ปู่', 'ย่า', 'ตา', 'ยาย', 'เพื่อน',
  'father', 'mother', 'parent', 'spouse', 'husband', 'wife', 'brother', 'sister', 'son', 'daughter', 'friend', 'relative', 'cousin', 'uncle', 'aunt',
])
const GENDER_WORD_RE = /^(?:ชาย|หญิง|ผู้ชาย|ผู้หญิง|male|female)$/i
const PASSPORT_RE = /^[A-Z]{1,2}\d{6,9}$/i
const LINE_ID_RE = /^@[\w.-]{2,}$/
// คำทั่วไปในประโยค ใช้กันไม่ให้ประโยคถูกเดาเป็นชื่อหรือชื่อเล่น
const STOP_PARTS = ['ครับ', 'ค่ะ', 'สวัสดี', 'ข้อมูล', 'พนักงาน', 'บริษัท', 'ตำแหน่ง', 'ทำงาน', 'ขอบคุณ', 'เบอร์', 'อีเมล', 'ที่อยู่', 'วันที่', 'เกิด', 'ติดต่อ', 'ฉุกเฉิน', 'โทร']
const STOP_WORDS = new Set([
  'นะ', 'คะ', 'จ้ะ', 'ขอ', 'ส่ง', 'ที่', 'และ', 'ของ', 'ได้', 'จะ', 'เป็น', 'คือ', 'มี', 'ไม่', 'ให้', 'กับ', 'ใน', 'ใหม่', 'อยู่', 'บ้าน', 'เลขที่',
  'ผม', 'กระผม', 'ดิฉัน', 'ฉัน', 'หนู', 'ชื่อ', 'นามสกุล', 'เพศ',
  'the', 'and', 'name', 'my', 'is', 'i', 'am', 'hello', 'hi', 'thanks', 'thank', 'you', 'new', 'employee',
])
const THAI_WORD_RE = /^[฀-๿]+$/
const EN_WORD_RE = /^[A-Z][a-z'-]+$/

function isStopText(text) {
  const lower = text.toLowerCase()
  return STOP_PARTS.some((w) => lower.includes(w)) || lower.split(/\s+/).some((w) => STOP_WORDS.has(w))
}

/**
 * หาข้อมูลในบรรทัดที่ไม่มีหัวข้อ · คืน [{ type, value, pos }] โดย pos คือลำดับในข้อความ
 * ใช้ตัดสินว่าเบอร์ใดอยู่ก่อนหรือหลังชื่อผู้ติดต่อฉุกเฉิน
 * ส่วนที่จับได้แล้วจะถูกแทนด้วยช่องว่าง (ตำแหน่งตัวอักษรไม่เลื่อน) เพื่อไม่ให้จับซ้ำ
 */
function inferUnlabeled(lines, options) {
  const found = []
  const masked = [...lines]
  const posOf = (li, index) => li * 100000 + index
  const mask = (li, start, length) => {
    const s = masked[li]
    masked[li] = s.slice(0, start) + ' '.repeat(length) + s.slice(start + length)
  }
  const takeAll = (li, re, onMatch) => {
    const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`)
    for (const m of [...masked[li].matchAll(global)]) {
      if (onMatch(m) !== false) mask(li, m.index, m[0].length)
    }
  }

  // 1) รูปแบบชัดเจน: อีเมล เลขบัตรประชาชน เบอร์โทร วันที่
  lines.forEach((line, li) => {
    takeAll(li, EMAIL_RE, (m) => found.push({ type: 'email', value: m[0], pos: posOf(li, m.index) }))
    takeAll(li, NATIONAL_ID_RE, (m) => found.push({ type: 'national_id', value: digitsOnly(m[0], 13), pos: posOf(li, m.index) }))
    takeAll(li, PHONE_RE, (m) => {
      const phone = normalizePhone(m[0])
      if (phone.length !== 10) return false
      found.push({ type: 'phone', value: phone, pos: posOf(li, m.index) })
      return true
    })
    const birthHint = /เกิด|birth|dob|born/i.test(line)
    for (const re of DATE_PATTERNS) {
      takeAll(li, re, (m) => {
        const iso = parseDate(m[0])
        if (!iso) return false
        found.push({ type: 'date', value: iso, pos: posOf(li, m.index), birthHint })
        return true
      })
    }
  })

  // 2) ที่อยู่: บรรทัดที่มีแขวง/เขต/จังหวัด หรือรหัสไปรษณีย์ · รวมบรรทัดบ้านเลขที่ก่อนหน้า
  //    และบรรทัดที่อยู่ที่ต่อกันโดยบรรทัดก่อนยังไม่มีรหัสไปรษณีย์
  let open = null // ที่อยู่ล่าสุดที่ยังไม่จบ (ยังไม่มีรหัสไปรษณีย์)
  masked.forEach((line, li) => {
    const marker = line.match(ADDRESS_MARKER_RE)
    const zip = line.match(/\b\d{5}\b/)
    const isAddress = marker || (zip && THAI_CHAR.test(line))
    if (!isAddress) {
      open = null
      return
    }
    const markerAt = marker ? marker.index : zip.index
    const head = line.slice(0, markerAt).match(ADDRESS_START_RE)
    const start = head ? head.index : markerAt
    const text = line.slice(start).trim()
    if (open && start === 0) {
      open.value = `${open.value} ${text}`
    } else {
      let value = text
      let pos = posOf(li, start)
      const prev = li > 0 ? masked[li - 1] : ''
      if (start === 0 && ADDRESS_HEAD_RE.test(prev) && !ADDRESS_MARKER_RE.test(prev)) {
        value = `${prev.trim()} ${text}`
        pos = posOf(li - 1, 0)
        mask(li - 1, 0, prev.length)
      }
      open = { type: 'address', value, pos }
      found.push(open)
    }
    if (/\b\d{5}\b/.test(text)) open = null
    mask(li, start, line.length - start)
  })

  // 3) ชื่อที่มีคำนำหน้า เช่น "นายสมชาย ใจดี" "Mr. Somchai Jaidee"
  masked.forEach((_, li) => {
    takeAll(li, THAI_NAME_RE, (m) => found.push({ type: 'name_th', value: `${m[1]} ${m[2]} ${m[3]}`, pos: posOf(li, m.index) }))
    takeAll(li, ENGLISH_NAME_RE, (m) => found.push({ type: 'name_en', value: `${m[1]}. ${m[2]} ${m[3]}`, pos: posOf(li, m.index) }))
  })

  // 4) ส่วนที่เหลือ แบ่งด้วยจุลภาค วงเล็บ และช่องว่างที่เกิดจากการตัดส่วนที่จับได้แล้ว
  const teams = sortByNameLength(options.teams)
  const positions = sortByNameLength(options.positions)
  masked.forEach((line, li) => {
    const wholeLine = lines[li].replace(/[()（）"“”]/g, ' ').trim()
    for (const m of line.matchAll(/[^,;()（）]+/g)) {
      for (const sub of m[0].matchAll(/\S+(?: \S+)*/g)) {
        let text = sub[0]
        const pos = posOf(li, m.index + sub.index)
        // ทีมและตำแหน่งตามรายชื่อของบริษัทที่เลือก
        for (const [type, list] of [['team', teams], ['position', positions]]) {
          const hit = list.find((o) => text.toLowerCase().includes(String(o.name).trim().toLowerCase()))
          if (!hit) continue
          found.push({ type, value: String(hit.id), pos })
          const at = text.toLowerCase().indexOf(String(hit.name).trim().toLowerCase())
          text = `${text.slice(0, at)} ${text.slice(at + String(hit.name).trim().length)}`.trim()
        }
        const leftover = []
        for (const raw of text.split(/\s+/).filter(Boolean)) {
          const word = raw.replace(/^[.:"'“”]+|[.:"'“”]+$/g, '')
          if (!word) continue
          if (RELATIONSHIPS.has(word.toLowerCase())) found.push({ type: 'relationship', value: word, pos })
          else if (PASSPORT_RE.test(word)) found.push({ type: 'passport', value: word.toUpperCase(), pos })
          else if (LINE_ID_RE.test(word)) found.push({ type: 'line_id', value: word, pos })
          else leftover.push(word)
        }
        if (!leftover.length || leftover.some((w) => /\d/.test(w))) continue
        const rest = leftover.join(' ')
        if (isStopText(rest)) continue
        const aloneOnLine = rest === wholeLine
        if (leftover.length === 2 && leftover.every((w) => THAI_WORD_RE.test(w))) {
          found.push({ type: 'name_th', value: rest, pos })
        } else if (leftover.length === 2 && leftover.every((w) => EN_WORD_RE.test(w))) {
          found.push({ type: 'name_en', value: rest, pos })
        } else if (leftover.length === 1 && aloneOnLine && GENDER_WORD_RE.test(rest)) {
          found.push({ type: 'gender', value: rest, pos })
        } else if (
          leftover.length === 1 &&
          aloneOnLine &&
          ((THAI_WORD_RE.test(rest) && rest.length <= 8) || EN_WORD_RE.test(rest))
        ) {
          found.push({ type: 'nickname', value: rest, pos })
        }
      }
    }
  })
  return found
}

function sortByNameLength(options) {
  return (Array.isArray(options) ? options : [])
    .filter((o) => String(o.name || '').trim().length >= 3)
    .sort((a, b) => String(b.name).length - String(a.name).length)
}

/**
 * @param {string} text ข้อความที่ผู้ใช้วาง
 * @param {{ teams?: Array<{id:number,name:string}>, positions?: Array<{id:number,name:string}> }} [options]
 *   ทีมและตำแหน่งของบริษัทที่เลือกอยู่ ใช้จับคู่ชื่อเป็น id
 * @returns {{ values: Record<string, any>, count: number }} ค่าที่พบ (key ตรงกับ state ของฟอร์ม) และจำนวนช่องที่เติม
 */
export function parseEmployeeText(text, options = {}) {
  const values = {}
  const registered = {}
  const current = {}
  const set = (key, value) => {
    if (value === null || value === undefined || value === '') return
    if (values[key] === undefined) values[key] = value
  }
  const setName = (raw, lang) => {
    const { prefix, gender, first, last } = splitName(raw)
    const isThai = lang ? lang === 'th' : THAI_CHAR.test(raw)
    if (prefix) set('title_prefix', prefix)
    if (gender) set('gender_from_prefix', gender)
    set(isThai ? 'first_name_th' : 'first_name_en', first)
    set(isThai ? 'last_name_th' : 'last_name_en', last)
  }
  // ชื่ออีกภาษาในวงเล็บ เช่น "นายสมชาย ใจดี (Mr. Somchai Jaidee)" · คืน [ชื่อนอกวงเล็บ, ชื่อในวงเล็บ]
  // ผู้เรียกตั้งชื่อนอกวงเล็บก่อน คำนำหน้าจึงเป็นของชื่อหลัก (นาย ไม่ใช่ Mr.)
  const splitBracketNames = (raw) => {
    const inner = []
    let rest = raw
    for (const m of raw.matchAll(/[(（]([^)）]+)[)）]/g)) {
      if (splitName(m[1]).last) inner.push(m[1].trim())
      rest = rest.replace(m[0], ' ')
    }
    return [rest.replace(/\s+/g, ' ').trim(), inner]
  }
  const setInnerNames = (names) => names.forEach((n) => setName(n, THAI_CHAR.test(n) ? 'th' : 'en'))
  const setAddress = (target, raw) => {
    for (const [k, v] of Object.entries(parseAddress(raw))) {
      if (target[k] === undefined) target[k] = v
    }
  }

  const lines = String(text || '')
    .split(/\r?\n/)
    .map(stripBullet)
    .filter(Boolean)
  const unlabeled = []

  // แต่ละบรรทัดแบ่งเป็นช่วงตามหัวข้อ ข้อความก่อนหัวข้อแรกไปเดาจากรูปแบบภายหลัง
  const segments = []
  for (const line of lines) {
    const { prefix, parts } = splitByLabels(line)
    if (prefix) unlabeled.push(prefix)
    segments.push(...parts)
  }

  let prevField = null
  for (const segment of segments) {
    let { field } = segment
    const { value } = segment
    // เบอร์ที่ตามหลังผู้ติดต่อฉุกเฉิน หรือเมื่อมีเบอร์มือถือแล้ว = เบอร์ฉุกเฉิน
    // เช่น "ผู้ติดต่อฉุกเฉินคือ นางสมศรี ใจดี (มารดา) เบอร์ 089..."
    if (
      field === 'personal_phone' &&
      (prevField === 'emergency_name' || prevField === 'emergency_relationship' || values.personal_phone !== undefined)
    ) {
      field = 'emergency_phone'
    }
    prevField = field
    if (!value) continue
    switch (field) {
      case 'name_th':
      case 'name_en': {
        const [name, inner] = splitBracketNames(value)
        setName(name, THAI_CHAR.test(name) ? 'th' : 'en')
        setInnerNames(inner)
        break
      }
      case 'first_name_th': {
        // "ชื่อ: นาย สมชาย ใจดี" มีนามสกุลมาด้วย จึงแยกเป็นชื่อเต็ม
        const [name, inner] = splitBracketNames(value)
        const n = splitName(name)
        if (n.last) setName(name)
        else {
          if (n.prefix) set('title_prefix', n.prefix)
          if (n.gender) set('gender_from_prefix', n.gender)
          set(THAI_CHAR.test(n.first) ? 'first_name_th' : 'first_name_en', n.first)
        }
        setInnerNames(inner)
        break
      }
      case 'last_name_th':
        set(THAI_CHAR.test(value) ? 'last_name_th' : 'last_name_en', value)
        break
      case 'first_name_en':
      case 'last_name_en':
        set(field, value)
        break
      case 'nickname':
        set(THAI_CHAR.test(value) ? 'nickname_th' : 'nickname_en', value)
        break
      case 'nickname_th':
      case 'nickname_en':
      case 'line_id':
      case 'emergency_relationship':
        set(field, value)
        break
      case 'title_prefix':
        set('title_prefix', normalizePrefix(value))
        break
      case 'gender':
        set('gender', normalizeGender(value))
        break
      case 'national_id':
        if (digitsOnly(value).length >= 13) set('national_id', digitsOnly(value, 13))
        break
      case 'passport_no':
        set('passport_no', value.replace(/\s/g, '').toUpperCase().slice(0, 20))
        break
      case 'license_no':
        set('license_no', value.replace(/\s/g, '').toUpperCase())
        break
      case 'birth_date':
      case 'start_date':
      case 'contract_end_date':
        set(field, parseDate(value))
        break
      case 'email':
      case 'personal_email': {
        const email = value.match(EMAIL_RE)?.[0]
        set(field, email)
        break
      }
      case 'any_email':
        for (const email of value.match(EMAIL_RE) || []) {
          set(PERSONAL_EMAIL_DOMAINS.test(email) ? 'personal_email' : 'email', email)
        }
        break
      case 'personal_phone':
      case 'emergency_phone': {
        const phone = normalizePhone(value)
        if (phone.length >= 9) set(field, phone)
        break
      }
      case 'emergency_name': {
        // "ผู้ติดต่อฉุกเฉิน: นางสมศรี ใจดี (มารดา) 0812345678" แยกความสัมพันธ์และเบอร์ออกด้วย
        let rest = value
        const rel = rest.match(/\(([^)]+)\)/)
        if (rel) {
          set('emergency_relationship', rel[1].trim())
          rest = rest.replace(rel[0], ' ')
        }
        const phone = rest.match(/\+?\d[\d\s-]{7,}\d/)
        if (phone) {
          const p = normalizePhone(phone[0])
          if (p.length >= 9) set('emergency_phone', p)
          rest = rest.replace(phone[0], ' ')
        }
        const n = splitName(rest.replace(/[,;]/g, ' '))
        set('emergency_first_name', n.first)
        set('emergency_last_name', n.last)
        break
      }
      case 'registered_address':
        setAddress(registered, value)
        break
      case 'current_address':
        setAddress(current, value)
        break
      case 'subdistrict':
      case 'district':
      case 'province':
        if (registered[field] === undefined) registered[field] = value
        break
      case 'postal_code': {
        const zip = digitsOnly(value, 5)
        if (zip.length === 5 && registered.postal_code === undefined) registered.postal_code = zip
        break
      }
      case 'team':
        set('team_id', matchOption(value, options.teams))
        break
      case 'position':
        set('position_id', matchOption(value, options.positions))
        break
      default:
        break
    }
  }

  // ข้อความที่ไม่มีหัวข้อ: ระบบเดาเองว่าแต่ละส่วนคืออะไร เฉพาะช่องที่ยังไม่ได้ค่าจากบรรทัดที่มีหัวข้อ
  if (unlabeled.length) assignInferred(inferUnlabeled(unlabeled, options))

  function assignInferred(found) {
    found.sort((a, b) => a.pos - b.pos)
    const of = (type) => found.filter((f) => f.type === type)

    // ชื่อเรียงตามลำดับในข้อความ: ชื่อแรกเป็นของพนักงาน ชื่อถัดไปเป็นผู้ติดต่อฉุกเฉิน
    let emergencyPos
    const assignNames = (lang) => {
      const targets = []
      if (values[`first_name_${lang}`] === undefined) targets.push('employee')
      targets.push('emergency')
      for (const item of of(`name_${lang}`)) {
        const target = targets.shift()
        if (!target) break
        if (target === 'employee') {
          setName(item.value, lang)
        } else if (values.emergency_first_name === undefined) {
          const n = splitName(item.value)
          set('emergency_first_name', n.first)
          set('emergency_last_name', n.last)
          emergencyPos = item.pos
        }
      }
    }
    assignNames('th')
    assignNames('en')
    const relationship = of('relationship')[0]
    if (relationship) {
      set('emergency_relationship', relationship.value)
      if (emergencyPos === undefined) emergencyPos = relationship.pos
    }

    for (const item of of('email')) {
      set(PERSONAL_EMAIL_DOMAINS.test(item.value) ? 'personal_email' : 'email', item.value)
    }
    for (const item of of('national_id')) set('national_id', item.value)
    for (const item of of('passport')) set('passport_no', item.value)
    for (const item of of('line_id')) set('line_id', item.value)

    // เบอร์ก่อนชื่อผู้ติดต่อฉุกเฉิน = เบอร์พนักงาน เบอร์หลังจากนั้น = เบอร์ฉุกเฉิน
    // ถ้าไม่มีผู้ติดต่อฉุกเฉิน เบอร์แรกเป็นของพนักงาน เบอร์ถัดไปเป็นเบอร์ฉุกเฉิน
    for (const item of of('phone')) {
      if (emergencyPos !== undefined && item.pos > emergencyPos) set('emergency_phone', item.value)
      else if (values.personal_phone === undefined) set('personal_phone', item.value)
      else if (emergencyPos === undefined && item.value !== values.personal_phone) set('emergency_phone', item.value)
    }

    // วันที่: ย้อนหลังตั้งแต่ 14 ปีขึ้นไป = วันเกิด · ใกล้ปัจจุบัน (ย้อน 2 ปี ถึงล่วงหน้า 1 ปี) = วันเริ่มงาน
    const now = new Date()
    const yearsAgo = (iso) => (now - new Date(`${iso}T00:00:00`)) / (365.25 * 24 * 3600 * 1000)
    for (const item of of('date')) {
      const age = yearsAgo(item.value)
      if (item.birthHint || age >= 14) set('birth_date', item.value)
      else if (age <= 2 && age >= -1) set('start_date', item.value)
    }

    // ที่อยู่ชุดแรกเป็นที่อยู่ตามทะเบียนบ้าน ชุดถัดไปเป็นที่อยู่ปัจจุบัน
    // ถ้าส่วนที่พบยังไม่ซ้ำกับที่มีอยู่ ถือเป็นส่วนต่อของชุดเดิม เช่น บรรทัด "บ้านเลขที่ ..." ตามด้วยบรรทัด "แขวง ... เขต ..."
    const fits = (target, parts) => Object.keys(parts).every((k) => target[k] === undefined)
    for (const item of of('address')) {
      const parts = parseAddress(item.value)
      if (fits(registered, parts)) setAddress(registered, item.value)
      else if (fits(current, parts)) setAddress(current, item.value)
    }

    for (const item of of('team')) set('team_id', item.value)
    for (const item of of('position')) set('position_id', item.value)

    // คำเดียวที่เป็นชาย/หญิง: เป็นเพศ ถ้ายังไม่รู้เพศหรือตรงกับคำนำหน้า ไม่เช่นนั้นถือเป็นชื่อเล่น
    for (const item of of('gender')) {
      const g = normalizeGender(item.value)
      const fromPrefix = values.gender_from_prefix
      if (values.gender === undefined && (!fromPrefix || fromPrefix === g)) set('gender', g)
      else set(THAI_CHAR.test(item.value) ? 'nickname_th' : 'nickname_en', item.value)
    }
    for (const item of of('nickname')) {
      set(THAI_CHAR.test(item.value) ? 'nickname_th' : 'nickname_en', item.value)
    }
  }

  // เพศจากหัวข้อ "เพศ" สำคัญกว่าเพศที่อนุมานจากคำนำหน้า
  if (values.gender_from_prefix) {
    if (values.gender === undefined) values.gender = values.gender_from_prefix
    delete values.gender_from_prefix
  }
  if (Object.keys(registered).length) values.registered_address = registered
  if (Object.keys(current).length) values.current_address = current

  const count = Object.entries(values).reduce(
    (sum, [, v]) => sum + (v && typeof v === 'object' ? Object.keys(v).length : 1),
    0,
  )
  return { values, count }
}
