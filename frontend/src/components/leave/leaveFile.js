// กติกาไฟล์แนบของใบลา ใช้ในหน้าต่างแก้ไขคำขอใบลา (Backend ตรวจซ้ำเสมอ · 25 ธ.ค. 2569)
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'application/pdf']
const MAX_BYTES = 5 * 1024 * 1024

export const LEAVE_FILE_ACCEPT = '.jpg,.jpeg,.png,.pdf'

/** คืนข้อความ error เมื่อไฟล์ไม่ผ่านกติกา · '' = ใช้ได้ */
export function leaveFileError(file, t) {
  if (!file) return ''
  if (!ALLOWED_TYPES.includes(file.type)) return t('leave.editRequest.errType')
  if (file.size > MAX_BYTES) return t('leave.editRequest.errSize')
  return ''
}
