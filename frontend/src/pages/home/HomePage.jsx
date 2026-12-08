import { useAuth } from '../../auth/useAuth.js'

// หน้าแรกของมุมมองส่วนตัว ปุ่ม check in และตารางโควตาจะเพิ่มใน Feature 4 และ 6
export default function HomePage() {
  const { user } = useAuth()

  return (
    <section>
      <h1>หน้าแรก</h1>
      <p>ยินดีต้อนรับ {user.email}</p>
      <dl className="summary">
        <dt>รหัสพนักงาน</dt>
        <dd>{user.employee?.employee_code ?? '-'}</dd>
        <dt>Role</dt>
        <dd>{user.role?.name}</dd>
        <dt>บริษัท</dt>
        <dd>{user.company?.name ?? '-'}</dd>
      </dl>
      <p className="muted">ปุ่มลงเวลาและตารางโควตาวันลาจะแสดงที่หน้านี้เมื่อ Feature 4 และ 6 พร้อมใช้งาน</p>
    </section>
  )
}
