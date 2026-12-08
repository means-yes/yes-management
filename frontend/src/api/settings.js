import { api } from './client.js'

// Feature 14 · ตั้งค่าระบบ (Super admin เท่านั้น) · เรียก API จริงเสมอ ไม่มีข้อมูลจำลอง
// เพราะค่ากติกาต้องมาจากฐานข้อมูล หน้าจอจึงไม่ควรแสดงค่าที่ไม่มีอยู่จริง

export function listSystemSettings() {
  return api.get('/v1/system-settings')
}

export function updateSystemSettings(companyId, payload) {
  return api.put(`/v1/system-settings/${companyId}`, payload)
}

export function listLeaveTypes() {
  return api.get('/v1/leave-types')
}

export function createLeaveType(payload) {
  return api.post('/v1/leave-types', payload)
}

export function updateLeaveType(id, payload) {
  return api.put(`/v1/leave-types/${id}`, payload)
}

export function listAuditLogs({ target_table = '', action = '', page = 1 } = {}) {
  const params = new URLSearchParams({ page: String(page) })
  if (target_table) params.set('target_table', target_table)
  if (action) params.set('action', action)
  return api.get(`/v1/audit-logs?${params.toString()}`)
}
