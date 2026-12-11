// รูปแบบวันเวลาของหน้าลงเวลา (Feature 4) · แยกจาก attendanceShared.jsx เพื่อให้ Fast Refresh ทำงานได้
// ชื่อสถานะย้ายไป i18n (attendance.status / attendance.correctionStatus) · วันเวลาจัดรูปแบบตามภาษาที่เลือก
import { activeLocale } from '../i18n/index.js'

/** เวลาแสดงตามเขต Asia/Bangkok เสมอ ไม่ขึ้นกับเขตเวลาของเครื่อง */
export function formatTime(iso, withSeconds = false) {
  if (!iso) return '-'
  return new Date(iso).toLocaleTimeString(activeLocale(), {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}),
  })
}

export function formatDate(ymd) {
  if (!ymd) return '-'
  return new Date(`${ymd}T00:00:00+07:00`).toLocaleDateString(activeLocale(), {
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
