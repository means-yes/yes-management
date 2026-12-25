import { isDevMockEnabled } from './auth.js'
import { mockApproval } from '../utils/approvalStep.js'
import { apiRequest, ApiError } from './client.js'

/**
 * คำขอออกก่อนเวลา (Feature 4 · ผู้ดูแลโครงการตัดสิน 16 ธ.ค. 2569)
 * - พนักงาน: GET/POST /v1/early-leave-requests · DELETE /v1/early-leave-requests/{id} (ยกเลิกก่อนอนุมัติขั้นแรก)
 *   POST /v1/early-leave-requests/{id}/edit (แก้เวลา เหตุผล และรูปก่อนอนุมัติ · 25 ธ.ค. 2569)
 * - ผู้อนุมัติตามหน้าตั้งค่าระบบ: GET /v1/approvals/early-leave · POST .../{id}/approve · POST .../{id}/reject
 * ข้อความ error ใช้ toMappedError ของ attendance.js (ใช้ข้อความภาษาไทยจาก Backend เมื่อไม่รู้จักรหัส)
 */

/** แปลงแถวจาก Backend ให้หน้าจอใช้ (เวลาเป็น HH:mm ตามเขตเวลา Asia/Bangkok ของเซิร์ฟเวอร์) */
function mapRow(row) {
  return {
    id: row.id,
    work_date: row.work_date,
    leave_time: row.leave_time,
    reason: row.reason,
    status: row.status,
    approver_comment: row.approver_comment ?? null,
    actual_check_out: row.actual_check_out ? row.actual_check_out.slice(11, 16) : null,
    actual_is_early_leave: Boolean(row.actual_is_early_leave),
    created_at: row.created_at,
    // can_edit: ผู้ยื่นแก้เองได้ก่อนอนุมัติ (Backend ตัดสิน) · attachments: รูปประกอบ [{ id, name }] (25 ธ.ค. 2569)
    can_edit: Boolean(row.can_edit),
    // can_cancel: ยกเลิกได้ก่อนอนุมัติขั้นแรก · approval: ขั้นอนุมัติตามหน้าตั้งค่าระบบ (Backend ตัดสิน · 25 ธ.ค. 2569)
    can_cancel: Boolean(row.can_cancel),
    approval: row.approval ?? null,
    edited_at: row.edited_at ?? null,
    attachments: row.attachments ?? [],
    employee: row.employee ?? null,
  }
}

// ================= Dev mock (in-memory · ข้อมูลสมมติ) =================
const mockView = (row) => ({
  ...row,
  can_edit: row.status === 'pending',
  can_cancel: row.status === 'pending',
  approval: mockApproval(row.status),
  edited_at: row.edited_at ?? null,
  attachments: row.attachments ?? [],
})

let mockNextId = 3
let mockRows = [
  {
    id: 1, work_date: '2027-03-05', leave_time: '15:00', reason: 'ไปพบแพทย์ตามนัด', status: 'pending',
    approver_comment: null, actual_check_out: null, actual_is_early_leave: false, created_at: '2027-03-01T10:00:00+07:00',
    employee: { id: 23, is_own: false, employee_code: 'EMP-0023', name: 'พนักงาน ทดสอบ', role: 'EMP', team: 'ทีมทดสอบ', company: 'บริษัท ตัวอย่าง หนึ่ง' },
  },
  {
    id: 2, work_date: '2027-02-26', leave_time: '16:30', reason: 'ติดต่อราชการ', status: 'approved',
    approver_comment: null, actual_check_out: '16:35', actual_is_early_leave: true, created_at: '2027-02-25T09:00:00+07:00',
    employee: { id: 23, is_own: false, employee_code: 'EMP-0023', name: 'พนักงาน ทดสอบ', role: 'EMP', team: 'ทีมทดสอบ', company: 'บริษัท ตัวอย่าง หนึ่ง' },
  },
]

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function mockDecide(id, status, comment) {
  const row = mockRows.find((r) => r.id === Number(id))
  if (!row) throw new ApiError({ status: 404, code: 'REQUEST_NOT_FOUND', message: 'ไม่พบคำขอที่ต้องการ' })
  if (row.status !== 'pending') throw new ApiError({ status: 409, code: 'REQUEST_ALREADY_DECIDED', message: 'คำขอนี้ได้รับการพิจารณาแล้ว' })
  row.status = status
  row.approver_comment = status === 'rejected' ? comment : null
  return { data: mockView(row), message: status === 'approved' ? 'อนุมัติคำขอออกก่อนเวลาแล้ว' : 'ไม่อนุมัติคำขอออกก่อนเวลาแล้ว' }
}

// ================= พนักงาน =================

export async function listMyEarlyLeaveRequests() {
  if (isDevMockEnabled) {
    await delay(120)
    const data = mockRows.map(mockView)
    return { data, meta: { pending_count: data.filter((r) => r.status === 'pending').length } }
  }
  const res = await apiRequest('/v1/early-leave-requests?per_page=100')
  const data = (res?.data || []).map(mapRow)
  return { data, meta: { pending_count: data.filter((r) => r.status === 'pending').length } }
}

/** evidence: รูปประกอบ ไม่บังคับ (25 ธ.ค. 2569) · ส่งเป็น multipart เฉพาะเมื่อมีรูป */
export async function createEarlyLeaveRequest({ work_date, leave_time, reason, evidence = null, evidences = null }) {
  const fileList = Array.isArray(evidences) ? evidences.filter(Boolean) : evidence ? [evidence] : []
  const primaryFile = fileList[0] || null
  if (isDevMockEnabled) {
    await delay(160)
    if (mockRows.some((r) => r.work_date === work_date && r.status !== 'rejected')) {
      throw new ApiError({ status: 409, code: 'EARLY_LEAVE_REQUEST_EXISTS', message: 'วันที่เลือกมีคำขอออกก่อนเวลาที่รออนุมัติหรืออนุมัติแล้ว' })
    }
    const row = {
      id: mockNextId++, work_date, leave_time, reason: String(reason).trim(), status: 'pending', approver_comment: null,
      actual_check_out: null, actual_is_early_leave: false, created_at: new Date().toISOString(), employee: null,
      attachments: fileList.map((f, i) => ({ id: Date.now() + i, name: f.name })),
    }
    mockRows = [row, ...mockRows]
    return { data: mockView(row), message: 'ส่งคำขอออกก่อนเวลาแล้ว รอการอนุมัติ' }
  }
  const trimmed = String(reason ?? '').trim()
  let body = { work_date, leave_time, reason: trimmed }
  if (primaryFile) {
    body = new FormData()
    body.append('work_date', work_date)
    body.append('leave_time', leave_time)
    body.append('reason', trimmed)
    body.append('evidence', primaryFile)
    if (fileList.length > 1) {
      for (const f of fileList) body.append('evidences[]', f)
    }
  }
  const res = await apiRequest('/v1/early-leave-requests', { method: 'POST', body })
  return { data: mapRow(res.data), message: res.message }
}

/** แก้คำขอของตนเองก่อนอนุมัติ (25 ธ.ค. 2569) · แก้วันที่ไม่ได้ · ไม่ส่งรูป = ใช้รูปเดิม */
export async function editEarlyLeaveRequest(id, { leave_time, reason, evidence = null, evidences = null }) {
  const fileList = Array.isArray(evidences) ? evidences.filter(Boolean) : evidence ? [evidence] : []
  const primaryFile = fileList[0] || null
  const trimmed = String(reason ?? '').trim()
  if (isDevMockEnabled) {
    await delay(160)
    const row = mockRows.find((r) => r.id === Number(id))
    if (row?.status !== 'pending') {
      throw new ApiError({ status: 409, code: 'REQUEST_NOT_EDITABLE', message: 'คำขอนี้ได้รับการพิจารณาแล้ว จึงแก้ไขไม่ได้' })
    }
    Object.assign(row, { leave_time, reason: trimmed, edited_at: '2027-03-01T11:00:00+07:00' })
    if (fileList.length > 0) row.attachments = fileList.map((f, i) => ({ id: Date.now() + i, name: f.name }))
    return { data: mockView(row), message: 'บันทึกการแก้ไขคำขอแล้ว' }
  }
  const body = new FormData()
  body.append('leave_time', leave_time)
  body.append('reason', trimmed)
  if (primaryFile) body.append('evidence', primaryFile)
  if (fileList.length > 1) {
    for (const f of fileList) body.append('evidences[]', f)
  }
  const res = await apiRequest(`/v1/early-leave-requests/${Number(id)}/edit`, { method: 'POST', body })
  return { data: mapRow(res.data), message: res.message }
}

export async function cancelEarlyLeaveRequest(id) {
  if (isDevMockEnabled) {
    await delay(120)
    mockRows = mockRows.filter((r) => r.id !== Number(id))
    return { message: 'ยกเลิกคำขอออกก่อนเวลาแล้ว' }
  }
  return apiRequest(`/v1/early-leave-requests/${Number(id)}`, { method: 'DELETE' })
}

// ================= ผู้อนุมัติ (HR, Admin, Super admin) =================

export async function listEarlyLeaveApprovals({ status = 'pending', month = '' } = {}) {
  if (isDevMockEnabled) {
    await delay(150)
    const data = mockRows.filter((r) => status === 'all' || r.status === status).map(mockView)
    return { data, meta: { total: data.length, pending_count: mockRows.filter((r) => r.status === 'pending').length } }
  }
  const params = new URLSearchParams()
  if (status) params.set('status', status)
  if (month) params.set('month', month)
  const res = await apiRequest(`/v1/approvals/early-leave?${params.toString()}`)
  return { data: (res?.data || []).map(mapRow), meta: res?.meta ?? { total: 0, pending_count: 0 } }
}

export async function approveEarlyLeave(id, comment = '') {
  if (isDevMockEnabled) {
    await delay(150)
    return mockDecide(id, 'approved', comment)
  }
  const res = await apiRequest(`/v1/approvals/early-leave/${Number(id)}/approve`, {
    method: 'POST',
    body: comment.trim() ? { comment: comment.trim() } : {},
  })
  return { data: mapRow(res.data), message: res.message }
}

export async function rejectEarlyLeave(id, comment) {
  if (isDevMockEnabled) {
    await delay(150)
    return mockDecide(id, 'rejected', comment)
  }
  const res = await apiRequest(`/v1/approvals/early-leave/${Number(id)}/reject`, {
    method: 'POST',
    body: { comment: String(comment ?? '').trim() },
  })
  return { data: mapRow(res.data), message: res.message }
}
