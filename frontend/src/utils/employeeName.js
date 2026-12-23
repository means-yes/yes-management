/**
 * Helper กลางสำหรับจัดรูปแบบชื่อพนักงาน (รองรับ 2 ภาษา + fallback EN สำหรับชาวต่างชาติ + ชื่อเล่นต่อท้าย)
 */

function joinName(first, last) {
  return [first, last].map((s) => (s ? String(s).trim() : '')).filter(Boolean).join(' ')
}

export function getEmployeeBaseName(emp, lang = 'th') {
  if (!emp || typeof emp !== 'object') return '-'
  const thName =
    (emp.full_name_th && String(emp.full_name_th).trim()) ||
    joinName(emp.first_name_th, emp.last_name_th)
  const enName =
    (emp.full_name_en && String(emp.full_name_en).trim()) ||
    joinName(emp.first_name_en, emp.last_name_en)
  const fallback =
    (emp.full_name && String(emp.full_name).trim()) ||
    (emp.name && String(emp.name).trim()) ||
    ''

  if (lang === 'en') {
    return enName || thName || fallback || '-'
  }
  // โหมด TH: หากไม่มีชื่อไทย (เช่น ชาวต่างชาติ) ให้แสดงชื่ออังกฤษเสมอ
  return thName || enName || fallback || '-'
}

export function getEmployeeNickname(emp, lang = 'th') {
  if (!emp || typeof emp !== 'object') return ''
  const nickTh = emp.nickname_th ? String(emp.nickname_th).trim() : ''
  const nickEn = emp.nickname_en ? String(emp.nickname_en).trim() : ''
  const nick = emp.nickname ? String(emp.nickname).trim() : ''
  // ชาวต่างชาติแสดงชื่อเล่นอังกฤษเสมอ (ผู้ใช้สั่ง 22 ธ.ค. 2569 · เหมือน Employee::labelName ของ Backend)
  if (lang === 'en' || emp.nationality_type === 'foreign') {
    return nickEn || nick || nickTh
  }
  return nickTh || nick || nickEn
}

export function formatEmployeeDisplayName(emp, lang = 'th') {
  const base = getEmployeeBaseName(emp, lang)
  if (base === '-') return '-'
  const nick = getEmployeeNickname(emp, lang)
  if (!nick) return base
  if (base.includes(`(${nick})`)) return base
  return `${base} (${nick})`
}

/**
 * ค้นชื่อพนักงานทั้งไทยและอังกฤษ (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan NS2) สำหรับช่องค้นหาที่หน้าจอกรองเอง
 * รวมชื่อเต็ม ชื่อ นามสกุล ชื่อเล่น ทั้งสองภาษา และ search_names ที่ Backend ส่งมา (Employee::searchNames)
 * extra = ค่าอื่นที่ต้องค้นด้วย เช่น รหัสพนักงาน อีเมล ทีม
 */
export function matchesEmployeeSearch(query, emp, extra = []) {
  const q = String(query || '').trim().toLowerCase()
  if (!q) return true
  const e = emp && typeof emp === 'object' ? emp : {}
  const values = [
    e.full_name_th, e.full_name_en, e.full_name, e.name,
    joinName(e.first_name_th, e.last_name_th), joinName(e.first_name_en, e.last_name_en),
    e.nickname_th, e.nickname_en, e.nickname,
    ...(Array.isArray(e.search_names) ? e.search_names : []),
    ...extra,
  ]
  return values.some((v) => v != null && v !== '' && String(v).toLowerCase().includes(q))
}

const TITLE_PREFIX = /^(?:นางสาว|นาง|นาย|(?:mrs|mr|ms|miss)(?:\.\s*|\s+))\s*/i

/**
 * อักษรตัวแรกของชื่อสำหรับรูปโปรไฟล์ที่ยังไม่ตั้ง (ผู้ใช้สั่ง 23 ธ.ค. 2569)
 * ตัดคำนำหน้าออก มิฉะนั้นเกือบทุกคนจะเป็น "น" · ชื่อที่ขึ้นต้นด้วยสระ เ แ โ ใ ไ ใช้พยัญชนะตัวแรก (เอก → อ)
 */
export function getNameInitial(name) {
  const full = String(name || '').trim()
  const base = full.replace(TITLE_PREFIX, '') || full
  const letter = [...base.replace(/^[เแโใไ]+(?=.)/, '')][0] || '-'
  return letter.toUpperCase()
}

export function isInternEmployee(emp) {
  if (!emp || typeof emp !== 'object') return false
  const empType = String(emp.employee_type || emp.employment_type || '').toLowerCase()
  return empType === 'intern' || emp.is_intern === true
}
