// Feature 7 · กล่องรออนุมัติ (สัญญา API: docs/postman โฟลเดอร์ F07)
import { api, ApiError } from './client.js'

const qs = (params) => {
  const entries = Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)
  return entries.length ? `?${new URLSearchParams(entries)}` : ''
}

export const approvalsApi = {
  list: (params = {}) => api.get(`/v1/approvals${qs(params)}`),
  show: (type, id) => api.get(`/v1/approvals/${type}/${id}`),
  approve: (type, id, comment) => api.post(`/v1/approvals/${type}/${id}/approve`, { comment: comment || null }),
  reject: (type, id, comment) => api.post(`/v1/approvals/${type}/${id}/reject`, { comment }),
  askReason: (type, id, comment) => api.post(`/v1/approvals/${type}/${id}/ask-reason`, { comment }),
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
