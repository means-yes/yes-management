/**
 * ข้อความของขั้นอนุมัติ สร้างจากข้อมูล approval ที่ Backend ส่งมากับคำขอทุกประเภท (25 ธ.ค. 2569 · ADR-0009)
 * ลำดับขั้นมาจากหน้าตั้งค่าระบบ จึงห้ามเขียนชื่อผู้อนุมัติหรือเลขขั้นตายตัวในหน้าจอ
 */

// เว้นวรรคระหว่างภาษาไทยกับภาษาอังกฤษ เช่น "รอ CEO อนุมัติ" แต่ "รอหัวหน้าทีมอนุมัติ"
const spaced = (text) =>
  text.replace(/([\u0E00-\u0E7F])([A-Za-z])/g, '$1 $2').replace(/([A-Za-z])([\u0E00-\u0E7F])/g, '$1 $2')

/** ชื่อผู้อนุมัติของขั้น เช่น "หัวหน้าทีม / ฝ่ายบุคคล" · HR กับ Admin ที่อยู่ขั้นเดียวกันเรียกรวมว่าฝ่ายบุคคล */
export function approverNames(approvers, t) {
  const both = approvers.includes('HR') && approvers.includes('ADMIN')
  const names = approvers.filter((a) => !(both && a === 'ADMIN')).map((a) => t(`approvals.steps.${both && a === 'HR' ? 'hrAdmin' : a}`))
  return names.join(' / ')
}

/** "รอหัวหน้าทีม (ขั้นที่ 1)" */
export const waitingStepText = (approvers, step, t) =>
  spaced(t('approvals.steps.waiting', { who: approverNames(approvers, t), step }))

/** "รอหัวหน้าทีมอนุมัติ" */
export const waitingApprovalText = (approvers, t) =>
  spaced(t('approvals.steps.waitingApproval', { who: approverNames(approvers, t) }))

/** "หัวหน้าทีมอนุมัติแล้ว: ชื่อ" */
export const passedStepText = (step, t) =>
  // ใส่ชื่อหลังเว้นวรรค เพื่อไม่ให้ชื่อพนักงานถูกแก้
  spaced(t('approvals.steps.approvedBy', { who: approverNames(step.as, t), name: '{name}' })).replace('{name}', () => step.name || '-')

/** ข้อมูลขั้นอนุมัติของคำขอจำลอง (dev mock เท่านั้น): ขั้นเดียวที่ผู้เปิดดูตัดสินได้ */
export const mockApproval = (status) => ({
  number: 1, total: 1, approvers: status === 'pending' ? ['HR', 'ADMIN', 'SA'] : null, is_final: true, can_decide: status === 'pending', passed: [],
})

/** คำขอที่มีขั้นเดียวและผู้เปิดดูตัดสินได้ ไม่ต้องแสดงขั้นอนุมัติ */
export const showsApprovalStep = (approval, isOwn = false) =>
  Boolean(approval) && (approval.total > 1 || (Boolean(approval.approvers) && !approval.can_decide && !isOwn))
