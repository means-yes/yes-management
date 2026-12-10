// Attendance status labels and date/time formatters (Phase 1: English + dd/mm/yyyy)

export const STATUS_LABELS = {
  on_time: 'On Time',
  late: 'Late',
  absent_half_morning: 'Half-day Absent (Morning)',
}

export const CORRECTION_LABELS = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
}

/** Always format time in Asia/Bangkok (24-hour) */
export function formatTime(iso, withSeconds = false) {
  if (!iso) return '-'
  return new Date(iso).toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    ...(withSeconds ? { second: '2-digit' } : {}),
  })
}

/** Standard Phase 1 date format: dd/mm/yyyy (Gregorian) */
export function formatDate(ymd) {
  if (!ymd) return '-'
  const str = String(ymd).trim()
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (match) {
    const [, year, month, day] = match
    return `${day}/${month}/${year}`
  }
  const d = new Date(str)
  if (Number.isNaN(d.getTime())) return str
  return d.toLocaleDateString('en-GB', {
    timeZone: 'Asia/Bangkok',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

export function bangkokToday() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' })
}
