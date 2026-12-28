// รายงานรายเดือน (Feature 13) · PDF สร้างจากหน้าเว็บด้วยการพิมพ์ของเบราว์เซอร์ Backend จึงส่งเฉพาะข้อมูล
import { api } from './client.js'

/** ข้อมูลรายงานของเดือน (YYYY-MM) สำหรับตัวอย่างก่อนส่งออก */
export function getMonthlyReport({ month, companyId, teamId }) {
  const params = new URLSearchParams({ month })
  if (companyId) params.set('company_id', String(companyId))
  if (teamId) params.set('team_id', String(teamId))
  return api.get(`/v1/reports/monthly?${params}`)
}

/**
 * บันทึกประวัติการออกรายงาน และได้ข้อมูลล่าสุดกลับมาใช้สร้าง PDF
 * employeeIds = พนักงานในชุดข้อมูลรายบุคคลของ Performance · ไม่ระบุ = ทุกคน
 */
export function issueMonthlyReport({ month, companyId, teamId, sections, employeeIds }) {
  return api.post('/v1/reports/monthly/issues', {
    month,
    company_id: Number(companyId),
    team_id: teamId ? Number(teamId) : null,
    sections,
    ...(employeeIds ? { employee_ids: employeeIds } : {}),
  })
}
