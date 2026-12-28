import { api } from './client.js'

// Feature 9 · ปฏิทินวันหยุด และวันสำคัญของไทยที่บริษัทหยุด (ADR-0007) · เรียก API จริงเสมอ

export function listHolidayCalendars({ year, company_id } = {}) {
  const params = new URLSearchParams()
  if (year) params.set('year', String(year))
  if (company_id) params.set('company_id', String(company_id))
  return api.get(`/v1/holiday-calendars?${params.toString()}`)
}

export function getHolidayCalendar(id) {
  return api.get(`/v1/holiday-calendars/${id}`)
}

export function createHolidayCalendar(payload) {
  return api.post('/v1/holiday-calendars', payload)
}

export function updateHolidayCalendar(id, payload) {
  return api.put(`/v1/holiday-calendars/${id}`, payload)
}

/** ให้พนักงานทุกคนของบริษัทใช้ปฏิทินฉบับนี้ (เฉพาะปีปัจจุบัน) */
export function applyCalendarToCompany(id) {
  return api.post(`/v1/holiday-calendars/${id}/use-for-company`)
}

export function deleteHolidayCalendar(id) {
  return api.delete(`/v1/holiday-calendars/${id}`)
}

export function importThaiHolidays(calendarId) {
  return api.post(`/v1/holiday-calendars/${calendarId}/import-thai`)
}

export function createHoliday(calendarId, payload) {
  return api.post(`/v1/holiday-calendars/${calendarId}/holidays`, payload)
}

export function updateHoliday(id, payload) {
  return api.put(`/v1/holidays/${id}`, payload)
}

export function deleteHoliday(id) {
  return api.delete(`/v1/holidays/${id}`)
}

export function listThaiHolidays(companyId) {
  return api.get(`/v1/thai-holidays${companyId ? `?company_id=${companyId}` : ''}`)
}

export function syncThaiHolidays() {
  return api.post('/v1/thai-holidays/sync')
}

export function updateThaiHolidayPreferences(companyId, observedIds) {
  return api.put(`/v1/thai-holidays/preferences${companyId ? `?company_id=${companyId}` : ''}`, { observed_ids: observedIds })
}

/** นำเข้าวันหยุดจากไฟล์ · .xlsx / .xls / .csv เพิ่มทุกวันของปีนั้นในไฟล์ · .ics เลือกตามวันสำคัญที่บริษัทหยุด */
export function importThaiHolidaysFile(calendarId, file) {
  const body = new FormData()
  body.append('file', file)
  return api.post(`/v1/holiday-calendars/${calendarId}/import-thai-file`, body)
}
