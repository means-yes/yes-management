import { StatusBadge } from '../../../components/common/index.js'

const PERMISSION_ROWS = [
  {
    id: 'scope',
    module: 'ขอบเขตข้อมูล (Company / Team Scope)',
    desc: 'ขอบเขตการมองเห็นและจัดการข้อมูลในระบบ',
    SA: { variant: 'success', label: 'ทั้ง 2 บริษัท' },
    ADMIN: { variant: 'info', label: 'บริษัทของตน' },
    HR: { variant: 'info', label: 'บริษัทของตน' },
    LEAD: { variant: 'info', label: 'ตนเอง + ทีม' },
    EMP: { variant: 'neutral', label: 'ตนเอง' },
  },
  {
    id: 'self_service',
    module: 'มุมมองส่วนตัว (ลงเวลา / ยื่นใบลา / โควตา / ทรัพย์สินของฉัน)',
    desc: 'การใช้งานประจำวันของพนักงานทุกคนในระบบ',
    SA: { variant: 'success', label: 'อนุญาต' },
    ADMIN: { variant: 'success', label: 'อนุญาต' },
    HR: { variant: 'success', label: 'อนุญาต' },
    LEAD: { variant: 'success', label: 'อนุญาต' },
    EMP: { variant: 'success', label: 'อนุญาต' },
  },
  {
    id: 'dashboard_team',
    module: 'Dashboard และรายชื่อพนักงาน',
    desc: 'ดูภาพรวมการลงเวลา การลา และรายชื่อพนักงานตามขอบเขต',
    SA: { variant: 'success', label: 'ทั้ง 2 บริษัท' },
    ADMIN: { variant: 'info', label: 'บริษัทของตน' },
    HR: { variant: 'info', label: 'บริษัทของตน' },
    LEAD: { variant: 'info', label: 'เฉพาะทีมตน' },
    EMP: { variant: 'neutral', label: 'ไม่มีสิทธิ์' },
  },
  {
    id: 'hr_ops',
    module: 'จัดการพนักงาน โควตา ทดลองงาน ปฏิทินวันหยุด และทรัพย์สิน',
    desc: 'เพิ่ม/แก้ไขข้อมูลพนักงาน ปรับโควตา ประเมินทดลองงาน และทะเบียนทรัพย์สิน',
    SA: { variant: 'success', label: 'อนุญาต' },
    ADMIN: { variant: 'success', label: 'อนุญาต' },
    HR: { variant: 'success', label: 'อนุญาต' },
    LEAD: { variant: 'neutral', label: 'ไม่มีสิทธิ์' },
    EMP: { variant: 'neutral', label: 'ไม่มีสิทธิ์' },
  },
  {
    id: 'approve_leave',
    module: 'อนุมัติใบลาและคำขอแก้ไขเวลา',
    desc: 'ผู้อนุมัติหลักขององค์กรตามนโยบายการอนุมัติ',
    SA: { variant: 'success', label: 'อนุญาต' },
    ADMIN: { variant: 'neutral', label: 'ไม่มีสิทธิ์' },
    HR: { variant: 'neutral', label: 'ไม่มีสิทธิ์' },
    LEAD: { variant: 'neutral', label: 'ไม่มีสิทธิ์' },
    EMP: { variant: 'neutral', label: 'ไม่มีสิทธิ์' },
  },
  {
    id: 'approve_asset',
    module: 'อนุมัติคำขอยืม / คืน / เปลี่ยนทรัพย์สิน',
    desc: 'พิจารณาอนุมัติคำขอที่เกี่ยวข้องกับทรัพย์สินบริษัท',
    SA: { variant: 'success', label: 'อนุญาต' },
    ADMIN: { variant: 'success', label: 'อนุญาต' },
    HR: { variant: 'success', label: 'อนุญาต' },
    LEAD: { variant: 'neutral', label: 'ไม่มีสิทธิ์' },
    EMP: { variant: 'neutral', label: 'ไม่มีสิทธิ์' },
  },
  {
    id: 'accounts_roles',
    module: 'จัดการบัญชีผู้ใช้และกำหนดบทบาท (Role)',
    desc: 'เปิด–ปิดบัญชีและเปลี่ยน Role (Admin/HR กำหนดได้เฉพาะ EMP/LEAD)',
    SA: { variant: 'success', label: 'ทุกบทบาท' },
    ADMIN: { variant: 'info', label: 'EMP / LEAD' },
    HR: { variant: 'info', label: 'EMP / LEAD' },
    LEAD: { variant: 'neutral', label: 'ไม่มีสิทธิ์' },
    EMP: { variant: 'neutral', label: 'ไม่มีสิทธิ์' },
  },
  {
    id: 'org_settings_audit',
    module: 'โครงสร้างองค์กร ตั้งค่าระบบ และประวัติระบบ (Audit Log)',
    desc: 'จัดการบริษัท จุด Check-in กติกาบริษัท ประเภทการลา และตรวจสอบ Audit Log',
    SA: { variant: 'success', label: 'อนุญาต' },
    ADMIN: { variant: 'neutral', label: 'ไม่มีสิทธิ์' },
    HR: { variant: 'neutral', label: 'ไม่มีสิทธิ์' },
    LEAD: { variant: 'neutral', label: 'ไม่มีสิทธิ์' },
    EMP: { variant: 'neutral', label: 'ไม่มีสิทธิ์' },
  },
]

export default function PermissionMatrixTab() {
  return (
    <div className="settings-card-stack">
      <div className="settings-section-head">
        <div>
          <h2 className="settings-section-title">ตารางสิทธิ์ตาม Role (อ่านอย่างเดียว)</h2>
          <p className="settings-section-sub">
            ขอบเขตการเข้าถึงข้อมูลและสิทธิ์การดำเนินการของแต่ละบทบาทตามนโยบายระบบ
          </p>
        </div>
      </div>

      <div className="settings-info-note">
        <strong>หมายเหตุ:</strong> ตารางนี้แสดงเพื่อตรวจสอบนโยบายสิทธิ์เท่านั้น (Read-only)
        สิทธิ์จริงถูกควบคุมด้วยระบบตรวจสอบสิทธิ์ 3 ชั้นฝั่งเซิร์ฟเวอร์ (Role, Company Scope และ
        Ownership) ตามมาตรฐาน ADR-0006
      </div>

      <div className="perm-table-scroll">
        <table className="perm-table" aria-label="ตารางสิทธิ์ตาม Role แบบอ่านอย่างเดียว">
          <thead>
            <tr>
              <th scope="col">โมดูล / สิทธิ์การทำงาน</th>
              <th scope="col">Super admin (CEO)</th>
              <th scope="col">Admin (ผู้อำนวยการ)</th>
              <th scope="col">HR</th>
              <th scope="col">Lead</th>
              <th scope="col">Employee</th>
            </tr>
          </thead>
          <tbody>
            {PERMISSION_ROWS.map((row) => (
              <tr key={row.id}>
                <td>
                  <div className="perm-module-name">{row.module}</div>
                  <div className="perm-module-desc">{row.desc}</div>
                </td>
                <td>
                  <StatusBadge variant={row.SA.variant} label={row.SA.label} />
                </td>
                <td>
                  <StatusBadge variant={row.ADMIN.variant} label={row.ADMIN.label} />
                </td>
                <td>
                  <StatusBadge variant={row.HR.variant} label={row.HR.label} />
                </td>
                <td>
                  <StatusBadge variant={row.LEAD.variant} label={row.LEAD.label} />
                </td>
                <td>
                  <StatusBadge variant={row.EMP.variant} label={row.EMP.label} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
