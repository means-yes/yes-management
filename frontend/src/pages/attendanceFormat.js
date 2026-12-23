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
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

/** วันที่และเวลาจาก ISO ของ Backend เช่น 23/12/2569 09:30 (ไม่มีเวลาแสดงเฉพาะวันที่) */
export function formatDateTime(value) {
  if (!value || typeof value !== 'string') return '-'
  const timeMatch = value.match(/[T ](\d{2}:\d{2})/)
  const dateText = formatDate(value.slice(0, 10))
  return timeMatch ? `${dateText} ${timeMatch[1]}` : dateText
}

export function bangkokToday() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' })
}
