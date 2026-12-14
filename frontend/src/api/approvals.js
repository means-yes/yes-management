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
    employee: {
      id: 102,
      employee_code: 'EMP002',
      full_name: 'สมชาย ใจดี',
      department: 'Engineering',
      company_name: 'บริษัท เยสเว็บ ดีไซน์ จำกัด',
    },
    leave_type: { code: 'ANNUAL', name: 'ลาพักร้อน' },
    start_date: '2026-12-20',
    end_date: '2026-12-21',
    total_days: 2,
    reason: 'พักผ่อนประจำปี',
    created_at: '2026-12-14T09:00:00+07:00',
    attachments: [],
  },
  {
    id: 9002,
    type: 'attendance_correction',
    status: 'pending',
    employee: {
      id: 103,
      employee_code: 'EMP003',
      full_name: 'สมหญิง รักงาน',
      department: 'Design',
      company_name: 'บริษัท เยสเว็บ ดีไซน์ จำกัด',
    },
    work_date: '2026-12-12',
    requested_check_in: '09:30',
    requested_check_out: '18:30',
    reason: 'ลืมกดลงเวลาเข้างาน',
    created_at: '2026-12-13T10:15:00+07:00',
    attachments: [],
  },
]

function filterMockApprovals(params = {}) {
  return mockApprovalsStore.filter((item) => {
    if (params.type && params.type !== 'all' && item.type !== params.type) return false
    if (params.status && params.status !== 'all' && item.status !== params.status) return false
    if (params.q) {
      const q = String(params.q).toLowerCase()
      const name = item.employee?.full_name?.toLowerCase() || ''
      const code = item.employee?.employee_code?.toLowerCase() || ''
      if (!name.includes(q) && !code.includes(q)) return false
    }
    return true
  })
}

export const approvalsApi = {
  list: async (params = {}) => {
    if (isDevMockEnabled) {
      const items = filterMockApprovals(params)
      return { data: items, meta: { total: items.length } }
    }
    return api.get(`/v1/approvals${qs(params)}`)
  },
  show: async (type, id) => {
    if (isDevMockEnabled) {
      const found = mockApprovalsStore.find((item) => item.type === type && String(item.id) === String(id))
      if (!found) {
        throw new ApiError({ status: 404, code: 'NOT_FOUND', message: 'ไม่พบรายการที่ต้องการ' })
      }
      return { data: found }
    }
    return api.get(`/v1/approvals/${type}/${id}`)
  },
  approve: async (type, id, comment) => {
    if (isDevMockEnabled) {
      mockApprovalsStore = mockApprovalsStore.map((item) =>
        item.type === type && String(item.id) === String(id)
          ? { ...item, status: 'approved', approver_comment: comment || null }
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
          ? { ...item, status: 'rejected', approver_comment: comment || null }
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
          ? { ...item, status: 'need_info', approver_comment: comment || null }
          : item
      )
      return { data: { ok: true } }
    }
    return api.post(`/v1/approvals/${type}/${id}/ask-reason`, { comment })
  },
}

/**
 * เปิดไฟล์แนบในแท็บใหม่
 * ดึงไฟล์ด้วย fetch (ส่ง cookie และ Referer ให้ Sanctum ใช้ session เดิม) แล้วเปิดเป็น blob URL
 * ไม่ใช้ลิงก์ตรง เพราะการเปิดแท็บใหม่แบบ noreferrer ไม่ส่ง Referer ทำให้ Sanctum ไม่ใช้ session และตอบว่ายังไม่เข้าสู่ระบบ
 * เปิดแท็บไว้ก่อนเรียก API เพื่อไม่ให้เบราว์เซอร์บล็อก pop-up ที่เปิดหลัง await
 */
export async function openAttachment(id) {
  const tab = window.open('', '_blank')
  try {
    const response = await fetch(`${import.meta.env.VITE_API_URL || '/api'}/v1/approvals/attachments/${id}`, {
      credentials: 'include',
      headers: { Accept: '*/*' },
    })
    if (!response.ok) {
      const data = await response.json().catch(() => null)
      throw new ApiError({
        status: response.status,
        code: data?.code || 'UNKNOWN_ERROR',
        message: data?.message || 'ไม่สามารถเปิดไฟล์แนบได้ กรุณาลองใหม่อีกครั้ง',
      })
    }
    const url = URL.createObjectURL(await response.blob())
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
