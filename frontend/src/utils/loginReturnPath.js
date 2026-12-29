/**
 * ตรวจหน้าที่จำไว้ก่อนเข้าสู่ระบบ คืน path เดิมถ้าใช้ได้ ไม่เช่นนั้นคืน null
 * รับเฉพาะ path ภายในเว็บ (ขึ้นต้นด้วย / ตัวเดียว ไม่มี \) เพื่อไม่ให้พาออกนอกเว็บ และไม่รับหน้า login เพื่อไม่ให้วนกลับ
 */
export function getLoginReturnPath(value) {
  if (typeof value !== 'string') return null
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null
  if (/^\/login(?:[/?#]|$)/i.test(value)) return null
  return value
}
