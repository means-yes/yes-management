import { isDevMockEnabled } from './auth.js'
import { mockApproval } from '../utils/approvalStep.js'
import { apiRequest, ApiError } from './client.js'

/**
 * คำขอลาออกที่รออนุมัติ (Feature 3 · ผู้ใช้ยืนยันกติกา 18 ธ.ค. 2569)
 * - ยื่นคำขอ: resignEmployee ใน employees.js (POST /v1/employees/{id}/resign)
 * - ผู้อนุมัติตามหน้าตั้งค่าระบบ (ค่าเริ่มต้น Super admin): GET /v1/approvals/resignations · POST .../{id}/approve · POST .../{id}/reject (ปฏิเสธต้องมีเหตุผล)
 * - อนุมัติแล้ว การลาออกมีผลเมื่อพ้นวันที่มีผล 23:59:59 (completed_at ว่าง = ยังไม่ถึงวันที่มีผล)
 */

function mapRow(row) {
  return {
    id: row.id,
    end_date: row.end_date,
    end_reason: row.end_reason,
    end_reason_label: row.end_reason_label ?? row.end_reason,
    note: row.note ?? null,
    status: row.status,
    completed_at: row.completed_at ?? null,
    approver_comment: row.approver_comment ?? null,
    requested_by: row.requested_by ?? null,
    created_at: row.created_at,
    // ขั้นอนุมัติตามหน้าตั้งค่าระบบ (Backend ตัดสิน · 25 ธ.ค. 2569)
    approval: row.approval ?? null,
    employee: row.employee ?? null,
  }
}

// ================= Dev mock (in-memory · ข้อมูลสมมติ) =================
let mockRows = [
  {
    id: 1, end_date: '2027-03-31', end_reason: 'resigned', end_reason_label: 'ลาออก', note: 'ลาออกเพื่อศึกษาต่อ', status: 'pending',
    completed_at: null, approver_comment: null, requested_by: { id: 3, name: 'ฝ่ายบุคคล ทดสอบ' }, created_at: '2027-03-01T10:00:00+07:00',
    employee: { id: 23, employee_code: 'EMP-0023', name: 'พนักงาน ทดสอบ', role: 'EMP', team: 'ทีมทดสอบ', company: 'บริษัท ตัวอย่าง หนึ่ง' },
  },
]

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function mockDecide(id, status, comment) {
  const row = mockRows.find((r) => r.id === Number(id))
  if (!row) throw new ApiError({ status: 404, code: 'REQUEST_NOT_FOUND', message: 'ไม่พบคำขอที่ต้องการ' })
  if (row.status !== 'pending') throw new ApiError({ status: 409, code: 'REQUEST_ALREADY_DECIDED', message: 'คำขอนี้ได้รับการพิจารณาแล้ว' })
  row.status = status
  row.approver_comment = comment?.trim() || null
  return {
    data: { ...row },
    message: status === 'approved' ? 'อนุมัติคำขอลาออกแล้ว การลาออกมีผลเมื่อพ้นวันที่มีผล' : 'ไม่อนุมัติคำขอลาออกแล้ว ข้อมูลพนักงานไม่มีการเปลี่ยนแปลง',
  }
}

export async function listResignationApprovals({ status = 'pending' } = {}) {
  if (isDevMockEnabled) {
    await delay(150)
    const data = mockRows.filter((r) => status === 'all' || r.status === status).map((r) => ({ ...r, approval: mockApproval(r.status) }))
    return { data, meta: { total: data.length, pending_count: mockRows.filter((r) => r.status === 'pending').length } }
  }
  const params = new URLSearchParams()
  if (status) params.set('status', status)
  const res = await apiRequest(`/v1/approvals/resignations?${params.toString()}`)
  return { data: (res?.data || []).map(mapRow), meta: res?.meta ?? { total: 0, pending_count: 0 } }
}

export async function approveResignation(id, comment = '') {
  if (isDevMockEnabled) {
    await delay(150)
    return mockDecide(id, 'approved', comment)
  }
  const res = await apiRequest(`/v1/approvals/resignations/${Number(id)}/approve`, {
    method: 'POST',
    body: comment.trim() ? { comment: comment.trim() } : {},
  })
  return { data: mapRow(res.data), message: res.message }
}

export async function rejectResignation(id, comment) {
  if (isDevMockEnabled) {
    await delay(150)
    return mockDecide(id, 'rejected', comment)
  }
  const res = await apiRequest(`/v1/approvals/resignations/${Number(id)}/reject`, {
    method: 'POST',
    body: { comment: String(comment ?? '').trim() },
  })
  return { data: mapRow(res.data), message: res.message }
}
