// ข้อความและสีสถานะของใบลา ใช้ร่วมกันระหว่างตารางประวัติใบลาและหน้าต่างรายละเอียด (25 ธ.ค. 2569)
import { formatDays } from '../../api/leaveQuota.js'
import { formatDate } from '../../pages/attendanceFormat.js'

const STATUS_VARIANTS = {
  pending: 'warning',
  need_reason: 'info',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
}

export function leaveStatusVariant(status) {
  return STATUS_VARIANTS[status] || 'neutral'
}

export function leaveStatusLabel(status, t) {
  const key = `leave.status.${status}`
  const label = t(key)
  return label !== key ? label : status
}

function periodName(period, t) {
  const key = `leave.period.${period}`
  const text = t(key)
  return text !== key ? text : period
}

/**
 * ป้ายช่วงเวลาที่ลา · ใบเต็มวันที่คร่อมหลายวันแสดงเป็น "หลายวัน" · รายชั่วโมงแสดงเวลา (11 ธ.ค. 2569)
 * ใบที่ยื่นเต็มวันแทนครึ่งวันต่อท้ายด้วยช่วงเวลาเดิม
 */
export function leavePeriodText(row, t) {
  let text
  if (row.period === 'hourly' && row.start_time && row.end_time) {
    text = t('leave.page.hourlyPeriod', { start: row.start_time, end: row.end_time, hours: formatDays(row.hours) })
  } else {
    const isMulti = row.period === 'full' && row.end_date && row.end_date !== row.start_date
    text = periodName(isMulti ? 'multi' : row.period, t)
  }
  return row.original_period
    ? `${text}${t('leave.page.changedFrom', { period: periodName(row.original_period, t) })}`
    : text
}

export function leaveDateRange(row) {
  return row.end_date && row.end_date !== row.start_date
    ? `${formatDate(row.start_date)} – ${formatDate(row.end_date)}`
    : formatDate(row.start_date)
}
