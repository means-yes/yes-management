// Helper แสดงชื่อประเภทการลา 2 ภาษา (TH / EN) พร้อม Fallback สำหรับ 5 ประเภทมาตรฐาน
// ใช้ร่วมกันระหว่าง LeaveTypesTab, LeaveQuotaTable, LeaveRequestForm, LeavePolicyModal, ApprovalsPage

const STANDARD_EN_FALLBACK = {
  ลาพักร้อน: 'Annual Leave',
  ลากิจ: 'Personal Leave',
  'ลากิจ (ไม่รับค่าจ้าง)': 'Leave Without Pay',
  ลาป่วย: 'Sick Leave',
  ลาคลอด: 'Maternity Leave',
}

/**
 * คืนชื่อประเภทการลาตามภาษาที่เลือก:
 * - โหมด EN: name_en -> Fallback 5 ประเภทมาตรฐาน -> i18n leaveTypeNames -> name_th / name
 * - โหมด TH: name_th / name -> name_en
 * รองรับทั้งรับเป็น object (leaveType / row) หรือ string (ชื่อไทย)
 */
export function getLeaveTypeDisplayName(leaveTypeOrName, lang = 'th', t = null) {
  if (!leaveTypeOrName) return '-'

  const isObj = typeof leaveTypeOrName === 'object'
  const nameTh = isObj
    ? (leaveTypeOrName.name_th || leaveTypeOrName.name || leaveTypeOrName.leave_type_name || '').trim()
    : String(leaveTypeOrName).trim()
  const nameEn = isObj
    ? (leaveTypeOrName.name_en || leaveTypeOrName.leave_type_name_en || '').trim()
    : ''

  if (lang === 'en') {
    if (nameEn) return nameEn
    if (nameTh && STANDARD_EN_FALLBACK[nameTh]) return STANDARD_EN_FALLBACK[nameTh]
    if (nameTh && typeof t === 'function') {
      const key = `leaveTypeNames.${nameTh}`
      const translated = t(key)
      if (translated && translated !== key) return translated
    }
    return nameTh || '-'
  }

  return nameTh || nameEn || '-'
}

/** ช่วงเวลาที่ลา: รายชั่วโมงแสดงเวลา · เต็มวันที่คร่อมหลายวันแสดงเป็น "หลายวัน" (ตกลง 11 ธ.ค. 2569) */
export function getLeavePeriodLabel(d, t) {
  if (d.period === 'hourly' && d.start_time && d.end_time) {
    return t('approvals.hourlyPeriod', { start: d.start_time, end: d.end_time, hours: d.hours })
  }
  const key = d.period === 'full' && d.end_date !== d.start_date ? 'multi' : d.period
  const text = t(`leave.period.${key}`)
  return text !== `leave.period.${key}` ? text : d.period
}

/** ตรวจว่าประเภทการลานี้ไม่จำกัดวันลาสูงสุดต่อปีหรือไม่ (max_days === null) */
export function isUnlimitedLeaveMax(value) {
  return value === null || value === undefined || value === ''
}

/** ตรวจว่าประเภทการลานี้เป็นแบบไม่รับค่าจ้างหรือไม่ */
export function isUnpaidLeaveType(leaveType) {
  if (!leaveType) return false
  if (leaveType.is_paid === false) return true
  const paid = leaveType.default_days ?? leaveType.entitled_days
  return paid !== undefined && paid !== null && Number(paid) <= 0
}

/** ตรวจว่าวันลาที่ได้รับค่าจ้างเป็นแบบไม่จำกัดหรือไม่ (ได้รับค่าจ้างแต่ default_days / entitled_days เป็น null) */
export function isUnlimitedPaidDays(leaveType) {
  if (!leaveType || isUnpaidLeaveType(leaveType)) return false
  const paid = 'default_days' in leaveType ? leaveType.default_days : leaveType.entitled_days
  return paid === null || paid === undefined || paid === ''
}
