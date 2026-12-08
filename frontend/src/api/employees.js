import { api } from './client.js'

// Feature 3 · ข้อมูลพนักงาน · เรียก API จริงเสมอ (ไม่มีข้อมูลจำลอง)
// error ของแต่ละช่องใช้ key แบบ path เช่น profile.national_id ตรงกับชื่อช่องในฟอร์ม

export function getEmployeeOptions() {
  return api.get('/v1/employees/options')
}

export function listEmployees({ status = 'active', q = '', page = 1, per_page = 20 } = {}) {
  const params = new URLSearchParams({ status, page: String(page), per_page: String(per_page) })
  if (q) params.set('q', q)
  return api.get(`/v1/employees?${params.toString()}`)
}

export function getEmployee(id) {
  return api.get(`/v1/employees/${id}`)
}

export function validateEmployeeStep(step, payload) {
  return api.post('/v1/employees/validate-step', { step, ...payload })
}

export function createEmployee(payload) {
  return api.post('/v1/employees', payload)
}

export function updateEmployee(id, payload) {
  return api.put(`/v1/employees/${id}`, payload)
}

export function resignEmployee(id, payload) {
  return api.post(`/v1/employees/${id}/resign`, payload)
}

export function rehireEmployee(id, payload) {
  return api.post(`/v1/employees/${id}/rehire`, payload)
}
