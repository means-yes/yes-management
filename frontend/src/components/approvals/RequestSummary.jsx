import '../../pages/admin/approvals.css'

/**
 * คอลัมน์รายละเอียดของคำขอทุกประเภทในหน้าอนุมัติ ใช้ทั้งแท็บ "ทั้งหมด" และแท็บของแต่ละประเภทให้ตรงกัน (ผู้ใช้สั่ง 23 ธ.ค. 2569)
 * บรรทัดแรก title ตัวหนา · บรรทัดถัดไป prefix + highlight ตัวหนา (วันที่) + parts · lines = บรรทัดเพิ่มเติม
 */
export default function RequestSummary({ title, prefix, highlight, parts = [], lines = [] }) {
  const rest = parts.filter(Boolean).join(' · ')
  return (
    <div className="apr-summary">
      <span className="apr-summary__main">{title || '-'}</span>
      <span className="att-note">
        {prefix ? `${prefix} ` : ''}
        <strong className="apr-summary__date">{highlight}</strong>
        {rest ? ` · ${rest}` : ''}
      </span>
      {lines.filter(Boolean).map((line) => (
        <span key={line} className="att-note">
          {line}
        </span>
      ))}
    </div>
  )
}
