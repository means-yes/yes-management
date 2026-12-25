import { apiRequest } from './client.js'

// Feature 9 · ปฏิทินรวม · เรียก API จริงเสมอ · "วันนี้" ใช้เวลาจริงของเซิร์ฟเวอร์

function query(params) {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value) qs.set(key, String(value))
  }
  const text = qs.toString()
  return text ? `?${text}` : ''
}

/**
 * GET /v1/calendar/events (ทุก role) · หน้าลงเวลา
 * วันหยุดตามปฏิทินของตน (แหล่งเดียวกับที่ปิด check in) และ team_holiday = วันหยุดเพิ่มเติมของสมาชิกทีม (เฉพาะหัวหน้าทีม)
 * scope = 'year' ได้ข้อมูลทั้งปี (month ไม่มีผล · ปฏิทินหน้าใบลา)
 */
export function getMyCalendarEvents({ year, month, scope } = {}) {
  return apiRequest(`/v1/calendar/events${query({ year, month, scope })}`, { method: 'GET' })
}

/**
 * GET /v1/calendar/company-events (SA, ADMIN, HR) · หน้าจัดการวันหยุด
 * วันเกิดและวันลาทั้งบริษัท (ชื่อจริง ทีม หัวหน้าทีม) และเหตุการณ์ใกล้ถึงรวมวันหยุดของปฏิทินที่เลือก
 * scope = 'year' ได้ข้อมูลทั้งปี (month ไม่มีผล)
 */
export function getCompanyCalendarEvents({ year, month, company_id, calendar_id, scope } = {}) {
  return apiRequest(`/v1/calendar/company-events${query({ year, month, company_id, calendar_id, scope })}`, { method: 'GET' })
}
