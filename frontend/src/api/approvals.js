// Feature 7 · กล่องรออนุมัติ (สัญญา API: docs/postman โฟลเดอร์ F07)
import { api, ApiError } from './client.js'
import { isDevMockEnabled } from './auth.js'

const qs = (params) => {
  const entries = Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)
  return entries.length ? `?${new URLSearchParams(entries)}` : ''
}

let mockApprovalsStore = [
  {
    id: 9001,
    type: 'leave',
    status: 'pending',
    is_open: true,
    submitted_at: '2026-12-14T09:00:00+07:00',
    employee: {
      id: 102,
      employee_code: 'EMP002',
      name: 'สมชาย ใจดี',
      team: 'Engineering',
      company: 'บริษัท เยสเว็บ ดีไซน์ จำกัด',
      is_own: false,
    },
    detail: {
      leave_type_name: 'ลาพักร้อน',
      leave_type_name_en: 'Annual Leave',
      period: 'full',
      start_date: '2026-12-20',
      end_date: '2026-12-21',
      total_days: 2,
      unpaid_days: 0,
      reason: 'พักผ่อนประจำปี',
      attachments: [],
    },
  },
  {
    id: 9002,
    type: 'time_correction',
    status: 'pending',
    is_open: true,
    submitted_at: '2026-12-13T10:15:00+07:00',
    employee: {
      id: 103,
      employee_code: 'EMP003',
      name: 'สมหญิง รักงาน',
      team: 'Design',
      company: 'บริษัท เยสเว็บ ดีไซน์ จำกัด',
      is_own: false,
    },
    detail: {
      work_date: '2026-12-12',
      current_check_in: '09:00',
      current_check_out: '18:00',
      new_check_in: '09:30',
      new_check_out: '18:30',
      reason: 'ลืมกดลงเวลาเข้างาน',
    },
  },
]

function withOpenFlag(item) {
  return {
    ...item,
    is_open: item.status === 'pending' || item.status === 'need_reason',
  }
}

function filterMockApprovals(params = {}) {
  return mockApprovalsStore
    .map(withOpenFlag)
    .filter((item) => {
      if (params.type && params.type !== 'all' && item.type !== params.type) return false
      if (params.status && params.status !== 'all' && item.status !== params.status) return false
      if (params.q) {
        const q = String(params.q).toLowerCase()
        const name = item.employee?.name?.toLowerCase() || ''
        const code = item.employee?.employee_code?.toLowerCase() || ''
        if (!name.includes(q) && !code.includes(q)) return false
      }
      return true
    })
}

function computeMockGate() {
  const openItems = mockApprovalsStore.map(withOpenFlag).filter((item) => item.is_open)
  const leave = openItems.filter((item) => item.type === 'leave').length
  const timeCorrection = openItems.filter((item) => item.type === 'time_correction').length
  const earlyLeave = openItems.filter((item) => item.type === 'early_leave').length
  const total = leave + timeCorrection + earlyLeave
  return {
    leave,
    time_correction: timeCorrection,
    early_leave: earlyLeave,
    total,
    overdue: 0,
    passed: total === 0,
  }
}

export const approvalsApi = {
  list: async (params = {}) => {
    if (isDevMockEnabled) {
      const items = filterMockApprovals(params)
      return {
        data: items,
        meta: {
          total: items.length,
          gate: computeMockGate(),
        },
      }
    }
    return api.get(`/v1/approvals${qs(params)}`)
  },
  show: async (type, id) => {
    if (isDevMockEnabled) {
      const found = mockApprovalsStore.find((item) => item.type === type && String(item.id) === String(id))
      if (!found) {
        throw new ApiError({ status: 404, code: 'NOT_FOUND', message: 'ไม่พบรายการที่ต้องการ' })
      }
      return { data: withOpenFlag(found) }
    }
    return api.get(`/v1/approvals/${type}/${id}`)
  },
  approve: async (type, id, comment) => {
    if (isDevMockEnabled) {
      mockApprovalsStore = mockApprovalsStore.map((item) =>
        item.type === type && String(item.id) === String(id)
          ? withOpenFlag({ ...item, status: 'approved', approver_comment: comment || null })
          : item
      )
      return { data: { ok: true } }
    }
    return api.post(`/v1/approvals/${type}/${id}/approve`, { comment: comment || null })
  },
  reject: async (type, id, comment) => {
    if (isDevMockEnabled) {
      mockApprovalsStore = mockApprovalsStore.map((item) =>
        item.type === type && String(item.id) === String(id)
          ? withOpenFlag({ ...item, status: 'rejected', approver_comment: comment || null })
          : item
      )
      return { data: { ok: true } }
    }
    return api.post(`/v1/approvals/${type}/${id}/reject`, { comment })
  },
  askReason: async (type, id, comment) => {
    if (isDevMockEnabled) {
      mockApprovalsStore = mockApprovalsStore.map((item) =>
        item.type === type && String(item.id) === String(id)
          ? withOpenFlag({ ...item, status: 'need_reason', approver_comment: comment || null })
          : item
      )
      return { data: { ok: true } }
    }
    return api.post(`/v1/approvals/${type}/${id}/ask-reason`, { comment })
  },
}

/**
 * ประเภทคำขอที่ผู้ใช้เป็นผู้อนุมัติ ลำดับขั้น และจำนวนที่รอตนตัดสิน ตามที่ตั้งไว้ในหน้าตั้งค่าระบบ (25 ธ.ค. 2569 · ADR-0009)
 * data = { types: [...], steps: { type: [[role, ...], ...] }, awaiting: { type: count } }
 */
export async function getMyApprovalFlows() {
  if (isDevMockEnabled) return { data: { types: ['early_leave', 'asset'], steps: {}, awaiting: {} } }
  return api.get('/v1/approvals/my-flows')
}

/** จำนวนคำขอทุกประเภทที่รอผู้ใช้ตัดสิน ใช้เป็นตัวเลขบนเมนูของ HR, Admin และ Lead */
export const sumAwaiting = (flows) => Object.values(flows?.awaiting ?? {}).reduce((sum, count) => sum + Number(count || 0), 0)

/**
 * กล่องอนุมัติแยกประเภทของผู้อนุมัติตามลำดับขั้น (Backend ตรวจสิทธิ์เสมอ)
 * Lead เห็นเฉพาะทีมที่ตนเป็นหัวหน้า · HR และ Admin เห็นบริษัทตน
 * list: status = pending (ค่าเริ่มต้น · กรองเฉพาะคำขอที่ผู้เปิดตัดสินได้) / need_reason / approved / rejected / all
 */
function createApprovalBox(basePath) {
  const list = async (params = {}) => {
    if (isDevMockEnabled) return { data: [], meta: { total: 0, awaiting_me_count: 0 } }
    return api.get(`${basePath}${qs(params)}`)
  }
  return {
    basePath,
    list,
    // คำขอที่ยังค้างทุกขั้น (pending + need_reason) เกณฑ์เดียวกับ meta.gate ของกล่องรออนุมัติ
    listOpen: async () => {
      const res = await list({ status: 'all' })
      return { ...res, data: (res?.data ?? []).filter((r) => r.is_open) }
    },
    show: (id) => api.get(`${basePath}/${id}`),
    approve: (id, comment) => api.post(`${basePath}/${id}/approve`, { comment: comment || null }),
    reject: (id, comment) => api.post(`${basePath}/${id}/reject`, { comment }),
    askReason: (id, comment) => api.post(`${basePath}/${id}/ask-reason`, { comment }),
  }
}

/** ใบลาทั่วไป (25 ธ.ค. 2569) · Super admin ใช้ approvalsApi เดิม */
export const leaveApprovalsApi = createApprovalBox('/v1/approvals/leaves')
/** ใบลาของนักศึกษาฝึกงาน (21 ธ.ค. 2569) */
export const internLeavesApi = createApprovalBox('/v1/approvals/intern-leaves')
/** คำขอแก้เวลา (24 ธ.ค. 2569) · Super admin ใช้ approvalsApi เดิม */
export const timeCorrectionApprovalsApi = createApprovalBox('/v1/approvals/time-corrections')

/**
 * รายการรวมของ HR และ Admin จากกล่องแยกประเภทที่ตนเป็นผู้อนุมัติ รูปแบบเดียวกับ approvalsApi.list (25 ธ.ค. 2569)
 * types = ประเภทจาก getMyApprovalFlows · คำขอออกก่อนเวลา ทรัพย์สิน และลาออก หน้าจอโหลดแยกเหมือนของ Super admin
 */
export async function listMyApprovalBoxes(types, { type = '', status = 'all', month = '' } = {}) {
  const boxes = [
    types.includes('leave') && leaveApprovalsApi,
    types.includes('intern_leave') && internLeavesApi,
    types.includes('time_correction') && timeCorrectionApprovalsApi,
  ].filter(Boolean)
  const results = await Promise.all(boxes.map((box) => box.list({ status: 'all', month })))
  const all = results.flatMap((res) => res?.data ?? [])
  const open = all.filter((r) => r.is_open)
  const serverDate = results[0]?.meta?.server_date ?? null
  return {
    data: all.filter((r) => (!type || r.type === type) && (status === 'all' || r.status === status)),
    meta: {
      server_date: serverDate,
      gate: {
        leave: open.filter((r) => r.type === 'leave').length,
        time_correction: open.filter((r) => r.type === 'time_correction').length,
        overdue: open.filter((r) => r.deadline && serverDate && r.deadline < serverDate).length,
        // HR และ Admin เห็นเฉพาะบางประเภท จึงสรุปไม่ได้ว่าพร้อมออกรายงานแล้ว
        passed: false,
      },
    },
  }
}

/** กล่องที่ใช้เปิดและตัดสินใบลาหรือคำขอแก้เวลา 1 รายการ · Super admin ใช้กล่องรวม คนอื่นใช้กล่องของประเภทนั้น */
export function approvalBoxOf(row, isSuperAdmin) {
  if (isSuperAdmin) {
    return {
      basePath: undefined,
      show: (id) => approvalsApi.show(row.type, id),
      approve: (id, comment) => approvalsApi.approve(row.type, id, comment),
      reject: (id, comment) => approvalsApi.reject(row.type, id, comment),
      askReason: (id, comment) => approvalsApi.askReason(row.type, id, comment),
    }
  }
  if (row.type === 'time_correction') return timeCorrectionApprovalsApi
  return row.is_intern_flow ? internLeavesApi : leaveApprovalsApi
}

/**
 * ดึงเนื้อไฟล์แนบเป็น Blob
 * basePath: กล่องรวมของ Super admin ใช้ค่าเริ่มต้น · กล่องแยกประเภทใช้ basePath ของกล่องนั้น เพื่อให้ Lead, HR และ Admin เปิดได้
 * ไฟล์ของผู้ยื่นเองใช้ '/v1/me' · คำขอออกก่อนเวลาใช้ '/v1/approvals/early-leave' (25 ธ.ค. 2569)
 * ใช้ fetch (ส่ง cookie และ Referer ให้ Sanctum ใช้ session เดิม)
 */
export async function fetchAttachment(id, { basePath = '/v1/approvals', signal } = {}) {
  const response = await fetch(`${import.meta.env.VITE_API_URL || '/api'}${basePath}/attachments/${id}`, {
    credentials: 'include',
    headers: { Accept: '*/*' },
    signal,
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new ApiError({
      status: response.status,
      code: data?.code || 'UNKNOWN_ERROR',
      message: data?.message || 'ไม่สามารถเปิดไฟล์แนบได้ กรุณาลองใหม่อีกครั้ง',
    })
  }
  return response.blob()
}

/**
 * เปิดไฟล์แนบในแท็บใหม่ด้วย blob URL
 * ไม่ใช้ลิงก์ตรง เพราะการเปิดแท็บใหม่แบบ noreferrer ไม่ส่ง Referer ทำให้ Sanctum ไม่ใช้ session และตอบว่ายังไม่เข้าสู่ระบบ
 * เปิดแท็บไว้ก่อนเรียก API เพื่อไม่ให้เบราว์เซอร์บล็อก pop-up ที่เปิดหลัง await
 */
export async function openAttachment(id, basePath = '/v1/approvals') {
  const tab = window.open('', '_blank')
  try {
    const url = URL.createObjectURL(await fetchAttachment(id, { basePath }))
    if (tab) {
      tab.location.href = url
    } else {
      window.open(url, '_blank')
    }
    // คืนหน่วยความจำหลังแท็บใหม่โหลดไฟล์แล้ว
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (error) {
    tab?.close()
    throw error
  }
}
