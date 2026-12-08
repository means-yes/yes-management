const LABELS = {
  active: 'ใช้งานอยู่',
  pending_setup: 'รอตั้งรหัสผ่าน',
  disabled: 'ปิดใช้งาน',
}

// ป้ายสถานะ (ADR-0005) ใช้ข้อความคู่กับสี เพื่อไม่ให้อาศัยสีอย่างเดียว
export default function StatusBadge({ status }) {
  return <span className={`badge badge-${status}`}>{LABELS[status] ?? status}</span>
}
