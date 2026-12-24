import { formatTime } from '../pages/attendanceFormat.js'

/** เวลา "HH:MM" จากทั้ง "HH:MM(:SS)" และ ISO 8601 · ไม่มีค่า = "-" */
export function displayTime(value) {
  if (!value || typeof value !== 'string') return '-'
  const trimmed = value.trim()
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) return trimmed.slice(0, 5)
  const formatted = formatTime(trimmed)
  return formatted === 'Invalid Date' ? trimmed : formatted
}

/**
 * คำขอแก้เวลา: แยกเข้างาน / ออกงาน ให้เห็นชัดว่าเดิมเป็นอะไรและขอแก้เป็นอะไร (ผู้ใช้สั่ง 22 ธ.ค. 2569)
 * ไม่มีเวลาเดิม = "ไม่มีบันทึก" · ไม่ขอแก้ช่องนั้น = "คงเดิม" · text = ข้อความบรรทัดเดียวของช่องนั้น
 */
export function timeCorrectionParts(d, t) {
  return [
    { key: 'in', label: t('approvals.checkInLabel'), from: d?.current_check_in, to: d?.new_check_in },
    { key: 'out', label: t('approvals.checkOutLabel'), from: d?.current_check_out, to: d?.new_check_out },
  ].map((p) => {
    const fromText = p.from ? displayTime(p.from) : t('approvals.noTimeRecorded')
    const toText = p.to ? displayTime(p.to) : t('approvals.unchanged')
    const changed = Boolean(p.to)
    return { ...p, fromText, toText, changed, text: changed ? `${p.label} ${fromText} → ${toText}` : `${p.label} ${toText} (${fromText})` }
  })
}
