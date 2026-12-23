import { useAvatarEntry } from '../../contexts/avatarContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import './common.css'

/**
 * ป้าย "นักศึกษาฝึกงาน (Intern)" ใต้ชื่อพนักงาน ไม่ใช่นักศึกษาฝึกงาน = ไม่แสดงอะไร (ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan IN38)
 * ใช้ is_intern จาก GET /avatars ซึ่งโหลดครั้งเดียวหลังเข้าสู่ระบบ ค้นด้วย employeeId (รหัสแถวพนักงาน) หรือ code
 * show: ใช้เมื่อ API ของหน้านั้นบอกเอง (เช่น role ผู้โพสต์ในกระดานข้อเสนอแนะ)
 */
export default function InternTag({ employeeId, code, show = false }) {
  const { t } = useLang()
  const entry = useAvatarEntry(employeeId, code)
  if (!show && !entry?.is_intern) return null
  return <span className="intern-tag">{t('common.internLabel')}</span>
}
