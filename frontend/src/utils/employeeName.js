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
  if (lang === 'en') {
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

export function isInternEmployee(emp) {
  if (!emp || typeof emp !== 'object') return false
  const empType = String(emp.employee_type || emp.employment_type || '').toLowerCase()
  return empType === 'intern' || emp.is_intern === true
}
