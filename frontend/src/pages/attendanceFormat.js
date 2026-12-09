// ข้อความและรูปแบบวันเวลาของหน้าลงเวลา (Feature 4) · แยกจาก attendanceShared.jsx เพื่อให้ Fast Refresh ทำงานได้

export const STATUS_LABELS = {
  on_time: 'ตรงเวลา',
  late: 'สาย',
  absent_half_morning: 'ขาดครึ่งเช้า',
}

export const CORRECTION_LABELS = { pending: 'รออนุมัติ', approved: 'อนุมัติแล้ว', rejected: 'ไม่อนุมัติ' }

/** เวลาแสดงตามเขต Asia/Bangkok เสมอ ไม่ขึ้นกับเขตเวลาของเครื่อง */
export function formatTime(iso, withSeconds = false) {
  if (!iso) return '-'
  return new Date(iso).toLocaleTimeString('th-TH', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}),
  })
}

export function formatDate(ymd) {
  if (!ymd) return '-'
  return new Date(`${ymd}T00:00:00+07:00`).toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export function bangkokToday() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' })
}
