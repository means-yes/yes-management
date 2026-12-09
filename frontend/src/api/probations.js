import { api } from './client.js'

// Feature 8 · ทดลองงาน · เรียก API จริงเสมอ

export function listProbations({ status = 'in_probation', company_id, page = 1 } = {}) {
  const params = new URLSearchParams({ status, page: String(page) })
  if (company_id) params.set('company_id', String(company_id))
  return api.get(`/v1/probations?${params.toString()}`)
}

/** status = passed | failed · result = ผลประเมินหรือหมายเหตุ (ไม่บังคับ) */
export function recordProbationResult(id, payload) {
  return api.post(`/v1/probations/${id}/result`, payload)
}
