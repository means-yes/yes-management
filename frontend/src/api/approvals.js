// Feature 7 · กล่องรออนุมัติ (สัญญา API: docs/postman โฟลเดอร์ F07)
import { api } from './client.js'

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
  /** ไฟล์แนบเปิดในแท็บใหม่ (ใช้ cookie ของ session เดิม) */
  attachmentUrl: (id) => `${import.meta.env.VITE_API_URL || '/api'}/v1/approvals/attachments/${id}`,
}
