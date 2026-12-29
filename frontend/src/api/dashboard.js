import { apiRequest } from './client.js'
import { countMockPendingAssetRequests } from './assets.js'

const isDevMockEnabled = () => import.meta.env.VITE_USE_DEV_MOCK === 'true'

const MOCK_COMPANIES = [
  { id: 1, code: 'C1', name: 'บริษัท1' },
  { id: 2, code: 'C2', name: 'บริษัท2' },
]

const MOCK_WORKFORCE = {
  C1: {
    active: 32,
    thai: 28,
    foreign: 4,
    permanent: 25,
    probation: 3,
    contract: 2,
    parttime: 1,
    intern: 1,
    resigned: 4,
    assets: { total: 48, available: 12, in_use: 32, repair: 3, retired: 1, warranty_soon: 2 },
  },
  C2: {
    active: 18,
    thai: 16,
    foreign: 2,
    permanent: 15,
    probation: 2,
    contract: 1,
    parttime: 0,
    intern: 0,
    resigned: 2,
    assets: { total: 26, available: 6, in_use: 18, repair: 1, retired: 1, warranty_soon: 1 },
  },
}

const MOCK_TEAMS = [
  { company_id: 1, company_code: 'C1', team_id: 1, team_name: 'ทีม Dev', lead_name: 'กิตติพงษ์ รุ่งเรือง', total: 12, on_time: 9, late: 1, absent_half_morning: 1, on_leave: 1, not_checked_in: 0 },
  { company_id: 1, company_code: 'C1', team_id: 2, team_name: 'ทีม Design', lead_name: 'นภาพร แสงใส', total: 8, on_time: 6, late: 1, absent_half_morning: 0, on_leave: 1, not_checked_in: 0 },
  { company_id: 1, company_code: 'C1', team_id: 3, team_name: 'ทีม Marketing', lead_name: 'ชนาธิป สร้างสรรค์', total: 7, on_time: 5, late: 0, absent_half_morning: 0, on_leave: 1, not_checked_in: 1, not_required: 1 },
  { company_id: 1, company_code: 'C1', team_id: 4, team_name: 'ทีม HR & Admin', lead_name: 'สมหญิง ใจดี', total: 5, on_time: 5, late: 0, absent_half_morning: 0, on_leave: 0, not_checked_in: 0 },
  { company_id: 2, company_code: 'C2', team_id: 5, team_name: 'ทีม Dev', lead_name: 'ปิยะวัฒน์ เจริญศรี', total: 10, on_time: 8, late: 1, absent_half_morning: 0, on_leave: 1, not_checked_in: 0 },
  { company_id: 2, company_code: 'C2', team_id: 6, team_name: 'ทีม Marketing', lead_name: 'สุธิดา พัฒนา', total: 8, on_time: 7, late: 0, absent_half_morning: 0, on_leave: 0, not_checked_in: 1 },
]

const MOCK_TODAY_EMPLOYEES = [
  { id: 101, employee_code: 'YES104', full_name: 'กิตติพงษ์ รุ่งเรือง', company_id: 1, company_code: 'C1', team_id: 1, team_name: 'ทีม Dev', check_in_at: '09:15', status: 'on_time' },
  { id: 102, employee_code: 'YES218', full_name: 'สมชาย ตัวอย่าง', company_id: 1, company_code: 'C1', team_id: 1, team_name: 'ทีม Dev', check_in_at: '09:35', status: 'late' },
  { id: 103, employee_code: 'YES520', full_name: 'Kenji Tanaka', company_id: 1, company_code: 'C1', team_id: 1, team_name: 'ทีม Dev', check_in_at: '09:44', status: 'absent_half_morning' },
  { id: 104, employee_code: 'YES309', full_name: 'นภาพร แสงใส', company_id: 1, company_code: 'C1', team_id: 2, team_name: 'ทีม Design', check_in_at: null, status: 'on_leave' },
  { id: 105, employee_code: 'YES521', full_name: 'มณี ทดสอบ', company_id: 1, company_code: 'C1', team_id: 2, team_name: 'ทีม Design', check_in_at: '09:37', status: 'late' },
  { id: 106, employee_code: 'YES415', full_name: 'พิมพ์ชนก ดีงาม', company_id: 1, company_code: 'C1', team_id: 3, team_name: 'ทีม Marketing', check_in_at: null, status: 'not_checked_in' },
  { id: 107, employee_code: 'YES416', full_name: 'ธีรภัทร ทำงานที่บ้าน', company_id: 1, company_code: 'C1', team_id: 3, team_name: 'ทีม Marketing', position_name: 'Content Creator', is_wfh: true, check_in_at: null, status: 'not_required' },
  { id: 201, employee_code: 'YES701', full_name: 'ปิยะวัฒน์ เจริญศรี', company_id: 2, company_code: 'C2', team_id: 5, team_name: 'ทีม Dev', check_in_at: '09:20', status: 'on_time' },
  { id: 202, employee_code: 'YES742', full_name: 'อรอนงค์ มั่นคง', company_id: 2, company_code: 'C2', team_id: 6, team_name: 'ทีม Marketing', check_in_at: null, status: 'not_checked_in' },
]

const MOCK_WATCHLIST = [
  {
    employee_id: 102,
    employee_code: 'YES218',
    company_id: 1,
    company_code: 'C1',
    team_id: 1,
    team_name: 'ทีม Dev',
    full_name: 'สมชาย ตัวอย่าง',
    late_count: 3,
    records: [
      { id: 'L1', date_label: 'พ. 2 ธ.ค. 2569', check_in_at: '09:35 น.', location_label: 'สำนักงานใหญ่ · 203.0.113.10', is_exempted: false, note: '' },
      { id: 'L2', date_label: 'จ. 30 พ.ย. 2569', check_in_at: '09:38 น.', location_label: 'สำนักงานใหญ่ · 203.0.113.10', is_exempted: false, note: '' },
      { id: 'L3', date_label: 'ศ. 27 พ.ย. 2569', check_in_at: '09:33 น.', location_label: 'สำนักงานใหญ่ · 203.0.113.10', is_exempted: false, note: '' },
    ],
  },
  {
    employee_id: 106,
    employee_code: 'YES415',
    company_id: 1,
    company_code: 'C1',
    team_id: 3,
    team_name: 'ทีม Marketing',
    full_name: 'พิมพ์ชนก ดีงาม',
    late_count: 2,
    records: [
      { id: 'L4', date_label: 'อ. 1 ธ.ค. 2569', check_in_at: '09:36 น.', location_label: 'สำนักงานใหญ่ · 203.0.113.10', is_exempted: false, note: '' },
      { id: 'L5', date_label: 'พฤ. 26 พ.ย. 2569', check_in_at: '09:34 น.', location_label: 'สำนักงานใหญ่ · 203.0.113.10', is_exempted: false, note: '' },
    ],
  },
  {
    employee_id: 105,
    employee_code: 'YES521',
    company_id: 1,
    company_code: 'C1',
    team_id: 2,
    team_name: 'ทีม Design',
    full_name: 'มณี ทดสอบ',
    late_count: 2,
    records: [
      { id: 'L6', date_label: 'พ. 2 ธ.ค. 2569', check_in_at: '09:37 น.', location_label: 'สาขารัชดา · 203.0.113.15', is_exempted: false, note: '' },
      { id: 'L7', date_label: 'จ. 30 พ.ย. 2569', check_in_at: '09:32 น.', location_label: 'สาขารัชดา · 203.0.113.15', is_exempted: false, note: '' },
    ],
  },
  {
    employee_id: 202,
    employee_code: 'YES742',
    company_id: 2,
    company_code: 'C2',
    team_id: 6,
    team_name: 'ทีม Marketing',
    full_name: 'อรอนงค์ มั่นคง',
    late_count: 2,
    records: [
      { id: 'L8', date_label: 'อ. 1 ธ.ค. 2569', check_in_at: '09:39 น.', location_label: 'สำนักงานใหญ่ บริษัท2 · 203.0.113.20', is_exempted: false, note: '' },
      { id: 'L9', date_label: 'ศ. 27 พ.ย. 2569', check_in_at: '09:34 น.', location_label: 'สำนักงานใหญ่ บริษัท2 · 203.0.113.20', is_exempted: false, note: '' },
    ],
  },
]

const MOCK_QUOTAS = [
  { employee_id: 1, employee_code: 'YES001', full_name: 'ธนพล วงศ์ใหญ่', company_id: 1, company_code: 'C1', team_id: 0, team_name: 'ผู้บริหาร', role: 'SA', role_rank: 5, eligibility_status: 'active', annual: { entitled: 6, used: 1 }, personal: { entitled: 3, used: 0 }, sick: { entitled: 30, used: 1 }, maternity: { entitled: 0, used: 0 } },
  { employee_id: 2, employee_code: 'YES005', full_name: 'วิภาดา สุขสันต์', company_id: 1, company_code: 'C1', team_id: 0, team_name: 'ผู้บริหาร', role: 'ADMIN', role_rank: 4, eligibility_status: 'active', annual: { entitled: 6, used: 2 }, personal: { entitled: 3, used: 1 }, sick: { entitled: 30, used: 0 }, maternity: { entitled: 120, used: 0 } },
  { employee_id: 3, employee_code: 'YES012', full_name: 'สมหญิง ใจดี', company_id: 1, company_code: 'C1', team_id: 4, team_name: 'ทีม HR & Admin', role: 'HR', role_rank: 3, eligibility_status: 'active', annual: { entitled: 6, used: 1.5 }, personal: { entitled: 3, used: 1 }, sick: { entitled: 30, used: 2 }, maternity: { entitled: 120, used: 0 } },
  { employee_id: 101, employee_code: 'YES104', full_name: 'กิตติพงษ์ รุ่งเรือง', company_id: 1, company_code: 'C1', team_id: 1, team_name: 'ทีม Dev', role: 'LEAD', role_rank: 2, eligibility_status: 'active', annual: { entitled: 6, used: 2 }, personal: { entitled: 3, used: 0.5 }, sick: { entitled: 30, used: 1 }, maternity: { entitled: 0, used: 0 } },
  { employee_id: 102, employee_code: 'YES218', full_name: 'สมชาย ตัวอย่าง', company_id: 1, company_code: 'C1', team_id: 1, team_name: 'ทีม Dev', role: 'EMP', role_rank: 1, eligibility_status: 'active', annual: { entitled: 6, used: 0 }, personal: { entitled: 3, used: 1 }, sick: { entitled: 30, used: 4 }, maternity: { entitled: 0, used: 0 } },
  { employee_id: 104, employee_code: 'YES309', full_name: 'นภาพร แสงใส', company_id: 1, company_code: 'C1', team_id: 2, team_name: 'ทีม Design', role: 'LEAD', role_rank: 2, eligibility_status: 'active', annual: { entitled: 6, used: 3 }, personal: { entitled: 3, used: 1 }, sick: { entitled: 30, used: 2 }, maternity: { entitled: 120, used: 0 } },
  { employee_id: 106, employee_code: 'YES415', full_name: 'พิมพ์ชนก ดีงาม', company_id: 1, company_code: 'C1', team_id: 3, team_name: 'ทีม Marketing', role: 'EMP', role_rank: 1, eligibility_status: 'active', annual: { entitled: 6, used: 1 }, personal: { entitled: 3, used: 0 }, sick: { entitled: 30, used: 1 }, maternity: { entitled: 120, used: 30 } },
  { employee_id: 103, employee_code: 'YES520', full_name: 'Kenji Tanaka', company_id: 1, company_code: 'C1', team_id: 1, team_name: 'ทีม Dev', role: 'EMP', role_rank: 1, eligibility_status: 'probation_15', annual: { entitled: 0, used: 0 }, personal: { entitled: 0, used: 0 }, sick: { entitled: 0, used: 0 }, maternity: { entitled: 0, used: 0 } },
  { employee_id: 105, employee_code: 'YES521', full_name: 'มณี ทดสอบ', company_id: 1, company_code: 'C1', team_id: 2, team_name: 'ทีม Design', role: 'EMP', role_rank: 1, eligibility_status: 'probation_119', annual: { entitled: 0, used: 0 }, personal: { entitled: 0, used: 0 }, sick: { entitled: 0, used: 0 }, maternity: { entitled: 0, used: 0 } },
  { employee_id: 201, employee_code: 'YES701', full_name: 'ปิยะวัฒน์ เจริญศรี', company_id: 2, company_code: 'C2', team_id: 5, team_name: 'ทีม Dev', role: 'LEAD', role_rank: 2, eligibility_status: 'active', annual: { entitled: 6, used: 1 }, personal: { entitled: 3, used: 0 }, sick: { entitled: 30, used: 1 }, maternity: { entitled: 0, used: 0 } },
  { employee_id: 202, employee_code: 'YES742', full_name: 'อรอนงค์ มั่นคง', company_id: 2, company_code: 'C2', team_id: 6, team_name: 'ทีม Marketing', role: 'EMP', role_rank: 1, eligibility_status: 'active', annual: { entitled: 6, used: 2.5 }, personal: { entitled: 3, used: 1.5 }, sick: { entitled: 30, used: 3 }, maternity: { entitled: 120, used: 0 } },
]

const MONTHS_12 = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
const HISTORY_SERIES = {
  all: [94, 92, 95, 91, 96, 94, 93, 95, 92, 94, 96, 93],
  team: [91, 90, 94, 89, 95, 92, 90, 94, 91, 93, 95, 92],
  person: [95, 95, 100, 90, 95, 100, 95, 90, 95, 100, 95, 91],
}

export function mapDashboardError(err) {
  if (!err) {
    return { message: 'ไม่สามารถโหลดข้อมูล Dashboard ได้', code: 'UNKNOWN_ERROR' }
  }
  const code = err.code || 'UNKNOWN_ERROR'
  if (code === 'UNAUTHORIZED') {
    return { message: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง', code }
  }
  if (code === 'FORBIDDEN') {
    return { message: 'ท่านไม่มีสิทธิ์เข้าถึงข้อมูล Dashboard ในขอบเขตนี้', code }
  }
  if (code === 'NOT_FOUND') {
    return { message: 'ไม่พบข้อมูล Dashboard ที่ร้องขอ', code }
  }
  if (code === 'VALIDATION_ERROR') {
    return { message: err.message || 'พารามิเตอร์ตัวกรองไม่ถูกต้อง', code, errors: err.errors }
  }
  if (code === 'NETWORK_ERROR') {
    return { message: 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบเครือข่าย', code }
  }
  return {
    message: err.message || 'เกิดข้อผิดพลาดในการโหลดข้อมูล Dashboard',
    code,
    errors: err.errors,
  }
}

export async function getPersonalDashboard({ actorRole = 'EMP', actorTeamId = 1, actorCompanyId = 1 } = {}) {
  if (!isDevMockEnabled()) {
    return apiRequest('/v1/dashboard/personal', { method: 'GET' })
  }

  const isLead = actorRole === 'LEAD'
  const team = MOCK_TEAMS.find((t) => t.team_id === actorTeamId) || MOCK_TEAMS[0]
  const company = MOCK_COMPANIES.find((c) => c.id === actorCompanyId) || MOCK_COMPANIES[0]
  const companyTeams = MOCK_TEAMS.filter((t) => t.company_id === company.id)
  const companyTotals = companyTeams.reduce(
    (acc, t) => ({
      total: acc.total + t.total,
      on_time: acc.on_time + t.on_time,
      late: acc.late + t.late,
      absent_half_morning: acc.absent_half_morning + t.absent_half_morning,
      on_leave: acc.on_leave + t.on_leave,
      not_checked_in: acc.not_checked_in + t.not_checked_in,
      not_required: acc.not_required + (t.not_required || 0),
    }),
    { total: 0, on_time: 0, late: 0, absent_half_morning: 0, on_leave: 0, not_checked_in: 0, not_required: 0 },
  )

  return {
    data: {
      server_time: '2026-12-10T09:21:00+07:00',
      server_date: '2026-12-10',
      server_date_label: 'พฤหัสบดี 10 ธ.ค. 2569',
      company_name: company.name,
      team_name: team.team_name,
      pending_actions: [
        {
          id: 'act-leave-1',
          title: 'ใบลาถูกขอเหตุผลเพิ่มเติม',
          subtitle: 'ลากิจ 15 ธ.ค. 2569 · แก้ไขเหตุผลได้อีก 1 ครั้ง',
          badge_label: '1 รายการ',
          badge_variant: 'warning',
          to: '/leave',
        },
        {
          id: 'act-holiday-1',
          title: 'ปฏิทินวันหยุดปีถัดไปพร้อมใช้งานแล้ว',
          subtitle: 'สามารถวางแผนและยื่นใบลาล่วงหน้าได้ตามกติกาบริษัท',
          badge_label: 'เปิดลงแล้ว',
          badge_variant: 'info',
          to: '/leave',
        },
      ],
      overview: isLead
        ? {
            scope_type: 'team',
            scope_label: `ภาพรวม${team.team_name}วันนี้`,
            lead_name: team.lead_name,
            ...team,
          }
        : {
            scope_type: 'company',
            scope_label: `ภาพรวม${company.name}วันนี้`,
            ...companyTotals,
          },
      upcoming_holiday: {
        date_label: '10 ธ.ค. 2569',
        name: 'วันรัฐธรรมนูญ',
      },
      upcoming_items: [
        { type: 'holiday', title: 'วันรัฐธรรมนูญ', date: '2026-12-10', date_label: '10 ธ.ค. 2569', in_days: 0 },
      ],
    },
  }
}

export async function getAdminDashboard({
  company_id = '',
  company_ids = [],
  date = '',
  period_months = 1,
  chart_scope = 'all',
  chart_team_id = '',
  include_resigned = false,
  employee_group = 'all',
  team_id = '',
  status_filter = '',
  actorRole = 'HR',
  actorCompanyId = 1,
  actorTeamId = 1,
} = {}) {
  if (!isDevMockEnabled()) {
    const params = new URLSearchParams()
    if (company_id) params.set('company_id', String(company_id))
    for (const id of company_ids) params.append('company_ids[]', String(id))
    if (date) params.set('date', date)
    if (period_months) params.set('period_months', String(period_months))
    if (chart_scope) params.set('chart_scope', chart_scope)
    if (chart_team_id) params.set('chart_team_id', String(chart_team_id))
    if (include_resigned) params.set('include_resigned', '1')
    if (employee_group && employee_group !== 'all') params.set('employee_group', employee_group)
    if (team_id) params.set('team_id', String(team_id))
    if (status_filter) params.set('status_filter', status_filter)
    const qs = params.toString()
    return apiRequest(`/v1/dashboard/admin${qs ? `?${qs}` : ''}`, { method: 'GET' })
  }

  const isSA = actorRole === 'SA'
  const isLead = actorRole === 'LEAD'
  const effectiveCompanyId = isSA ? (company_id ? Number(company_id) : null) : actorCompanyId || 1

  let teams = MOCK_TEAMS.filter((t) => {
    if (isLead) return t.team_id === (actorTeamId || 1)
    if (effectiveCompanyId) return t.company_id === effectiveCompanyId
    return true
  })
  if (team_id) {
    teams = teams.filter((t) => t.team_id === Number(team_id))
  }

  const kpi = teams.reduce(
    (acc, t) => ({
      total: acc.total + t.total,
      on_time: acc.on_time + t.on_time,
      late: acc.late + t.late,
      absent_half_morning: acc.absent_half_morning + t.absent_half_morning,
      on_leave: acc.on_leave + t.on_leave,
      not_checked_in: acc.not_checked_in + t.not_checked_in,
      not_required: acc.not_required + (t.not_required || 0),
    }),
    { total: 0, on_time: 0, late: 0, absent_half_morning: 0, on_leave: 0, not_checked_in: 0, not_required: 0 },
  )

  let todayEmployees = MOCK_TODAY_EMPLOYEES.filter((e) => {
    if (isLead) return e.team_id === (actorTeamId || 1)
    if (effectiveCompanyId) return e.company_id === effectiveCompanyId
    return true
  })
  if (status_filter && status_filter !== 'ALL') {
    todayEmployees = todayEmployees.filter((e) => e.status === status_filter)
  }

  const watchlist = MOCK_WATCHLIST.filter((w) => {
    if (isLead) return w.team_id === (actorTeamId || 1)
    if (effectiveCompanyId) return w.company_id === effectiveCompanyId
    return true
  })

  const quotas = MOCK_QUOTAS.filter((q) => {
    if (isSA) return effectiveCompanyId ? q.company_id === effectiveCompanyId : true
    if (actorRole === 'ADMIN') return q.company_id === (actorCompanyId || 1)
    if (actorRole === 'HR') return q.company_id === (actorCompanyId || 1) && q.role_rank <= 3
    if (isLead) return q.team_id === (actorTeamId || 1)
    return false
  })

  const mult = isSA && !effectiveCompanyId ? 2 : 1
  // คำขอทรัพย์สินรออนุมัตินับจากข้อมูลจำลองชุดเดียวกับหน้าทรัพย์สิน (รูปแบบเดียวกับ Backend DashboardData::actionCenter)
  const assetParams = countMockPendingAssetRequests(effectiveCompanyId)
  const assetPending = assetParams.borrow + assetParams.return + assetParams.replace
  const actionCenter = isLead
    ? []
    : [
        isSA && {
          id: 'pending-leaves',
          title: 'คำขอลารออนุมัติ',
          subtitle: 'รายงานประจำเดือนเป็นฉบับร่างจนกว่าจะอนุมัติครบ',
          count: 2 * mult,
          count_label: `${2 * mult} ใบ`,
          params: { count: 2 * mult },
          variant: 'danger',
          to: '/admin/approvals',
        },
        isSA && {
          id: 'pending-time-corrections',
          title: 'คำขอแก้เวลารออนุมัติ',
          subtitle: 'รายงานประจำเดือนเป็นฉบับร่างจนกว่าจะอนุมัติครบ',
          count: 1 * mult,
          count_label: `${1 * mult} ใบ`,
          params: { count: 1 * mult },
          variant: 'danger',
          to: '/admin/approvals',
        },
        assetPending > 0 && {
          id: 'pending-asset-requests',
          title: 'คำขอทรัพย์สินรออนุมัติ',
          subtitle: 'คำขอทรัพย์สินรออนุมัติ (อัปเดตผู้ถือครองอัตโนมัติเมื่ออนุมัติ)',
          count: assetPending,
          count_label: `${assetPending} รายการ`,
          params: assetParams,
          variant: 'warning',
          to: '/admin/approvals',
        },
        {
          id: 'probation-due',
          title: 'ทดลองงานใกล้ครบกำหนด',
          subtitle: 'รอบ 15 วัน: 1 คน · รอบ 119 วัน: 1 คน',
          count: 2 * mult,
          count_label: `${2 * mult} คน`,
          params: { rounds: [{ days: 15, count: 1 }, { days: 119, count: 1 }] },
          variant: 'warning',
          to: '/admin/probation',
        },
        {
          id: 'upcoming-events',
          title: 'บัญชีรอยืนยันอีเมลและวันเกิดใกล้ถึง',
          subtitle: 'ยังไม่ยืนยันอีเมล 1 บัญชี · วันเกิดในอีก 2 วัน: 1 คน',
          count_label: `${2 * mult} รายการ`,
          variant: 'info',
          to: '/admin/users',
        },
      ].filter(Boolean)

  const baseSeries = HISTORY_SERIES[chart_scope] || HISTORY_SERIES.all
  const safePeriod = [3, 6, 9, 12].includes(Number(period_months)) ? Number(period_months) : 6
  const sliceMonths = MONTHS_12.slice(12 - safePeriod)
  const sliceVals = baseSeries
    .slice(12 - safePeriod)
    .map((v) => (include_resigned ? Math.max(80, v - 2) : v))

  // 1 เดือน = รายวันของเดือนนี้ถึงวันนี้ ข้ามเสาร์และอาทิตย์ (รูปแบบเดียวกับ DashboardData::history)
  const today = new Date()
  const history =
    Number(period_months) === 1
      ? Array.from({ length: today.getDate() }, (_, i) => new Date(today.getFullYear(), today.getMonth(), i + 1))
          .filter((d) => d.getDay() !== 0 && d.getDay() !== 6)
          .map((d, idx) => ({
            month_label: `${d.getDate()} ${MONTHS_12[d.getMonth()]}`,
            attendance_rate: include_resigned
              ? Math.max(80, baseSeries[idx % 12] - 2)
              : baseSeries[idx % 12],
          }))
      : sliceMonths.map((label, idx) => ({
          month_label: label,
          attendance_rate: sliceVals[idx],
        }))

  let workforce = null
  if (!isLead) {
    if (!effectiveCompanyId) {
      const c1 = MOCK_WORKFORCE.C1
      const c2 = MOCK_WORKFORCE.C2
      workforce = {
        active: c1.active + c2.active,
        thai: c1.thai + c2.thai,
        foreign: c1.foreign + c2.foreign,
        permanent: c1.permanent + c2.permanent,
        probation: c1.probation + c2.probation,
        other: c1.contract + c1.parttime + c1.intern + c2.contract + c2.parttime + c2.intern,
        resigned: c1.resigned + c2.resigned,
        assets: {
          total: c1.assets.total + c2.assets.total,
          available: c1.assets.available + c2.assets.available,
          in_use: c1.assets.in_use + c2.assets.in_use,
          repair: c1.assets.repair + c2.assets.repair,
          retired: c1.assets.retired + c2.assets.retired,
          warranty_soon: c1.assets.warranty_soon + c2.assets.warranty_soon,
        },
      }
    } else {
      const key = effectiveCompanyId === 2 ? 'C2' : 'C1'
      const c = MOCK_WORKFORCE[key]
      workforce = {
        active: c.active,
        thai: c.thai,
        foreign: c.foreign,
        permanent: c.permanent,
        probation: c.probation,
        other: c.contract + c.parttime + c.intern,
        resigned: c.resigned,
        assets: c.assets,
      }
    }
  }

  return {
    data: {
      server_time: '2026-12-10T09:21:00+07:00',
      server_date_label: 'พฤหัสบดี 10 ธ.ค. 2569',
      calendar_year_be: 2569,
      server_date: '2026-12-10',
      as_of_date: date || '2026-12-10',
      as_of_date_label: date ? date : 'พฤหัสบดี 10 ธ.ค. 2569',
      is_today: !date || date === '2026-12-10',
      generated_at: '2026-12-10T09:21:00+07:00',
      rules: {
        work_in_time: '09:30',
        late_cutoff_time: '09:40',
        late_threshold_count: 3,
      },
      companies: isSA ? MOCK_COMPANIES : [],
      action_center: actionCenter,
      today_status: {
        kpi,
        teams,
        employees: todayEmployees,
      },
      // รูปแบบเดียวกับ Backend DashboardData::attendanceRanking · day เรียงตามเวลา check in ของวันที่ดู
      attendance_ranking: {
        day: {
          from: date || '2026-12-10',
          to: date || '2026-12-10',
          early: [
            { employee_id: 201, employee_code: 'YES701', full_name: 'ปิยะวัฒน์ เจริญศรี', team_name: 'ทีม Dev', count: 1, check_in_at: '09:12', avg_check_in: '09:12', status: 'on_time' },
            { employee_id: 101, employee_code: 'YES104', full_name: 'กิตติพงษ์ รุ่งเรือง', team_name: 'ทีม Dev', count: 1, check_in_at: '09:15', avg_check_in: '09:15', status: 'on_time' },
          ],
          late: [
            { employee_id: 103, employee_code: 'YES520', full_name: 'Kenji Tanaka', team_name: 'ทีม Dev', count: 1, check_in_at: '09:44', avg_check_in: '09:44', status: 'absent_half_morning' },
            { employee_id: 105, employee_code: 'YES521', full_name: 'มณี ทดสอบ', team_name: 'ทีม Design', count: 1, check_in_at: '09:37', avg_check_in: '09:37', status: 'late' },
            { employee_id: 102, employee_code: 'YES218', full_name: 'สมชาย ตัวอย่าง', team_name: 'ทีม Dev', count: 1, check_in_at: '09:35', avg_check_in: '09:35', status: 'late' },
          ],
        },
        week: {
          early: [
            { employee_id: 101, employee_code: 'YES104', full_name: 'กิตติพงษ์ รุ่งเรือง', team_name: 'ทีม Dev', count: 5, avg_check_in: '09:05' },
            { employee_id: 201, employee_code: 'YES701', full_name: 'ปิยะวัฒน์ เจริญศรี', team_name: 'ทีม Dev', count: 4, avg_check_in: '09:12' },
            { employee_id: 104, employee_code: 'YES309', full_name: 'นภาพร แสงใส', team_name: 'ทีม Design', count: 4, avg_check_in: '09:16' },
          ],
          late: [
            { employee_id: 102, employee_code: 'YES218', full_name: 'สมชาย ตัวอย่าง', team_name: 'ทีม Dev', count: 3, avg_check_in: '09:36' },
            { employee_id: 105, employee_code: 'YES521', full_name: 'มณี ทดสอบ', team_name: 'ทีม Design', count: 2, avg_check_in: '09:35' },
          ],
        },
        month: {
          early: [
            { employee_id: 101, employee_code: 'YES104', full_name: 'กิตติพงษ์ รุ่งเรือง', team_name: 'ทีม Dev', count: 19, avg_check_in: '09:07' },
            { employee_id: 201, employee_code: 'YES701', full_name: 'ปิยะวัฒน์ เจริญศรี', team_name: 'ทีม Dev', count: 17, avg_check_in: '09:13' },
            { employee_id: 104, employee_code: 'YES309', full_name: 'นภาพร แสงใส', team_name: 'ทีม Design', count: 16, avg_check_in: '09:18' },
          ],
          late: [
            { employee_id: 102, employee_code: 'YES218', full_name: 'สมชาย ตัวอย่าง', team_name: 'ทีม Dev', count: 6, avg_check_in: '09:37' },
            { employee_id: 106, employee_code: 'YES415', full_name: 'พิมพ์ชนก ดีงาม', team_name: 'ทีม Marketing', count: 4, avg_check_in: '09:35' },
            { employee_id: 105, employee_code: 'YES521', full_name: 'มณี ทดสอบ', team_name: 'ทีม Design', count: 3, avg_check_in: '09:36' },
          ],
        },
      },
      history,
      watchlist,
      upcoming_items: [
        { type: 'birthday', title: 'นภาพร แสงใส', date: '2026-12-05', date_label: '5 ธ.ค. 2569', in_days: 2 },
        { type: 'holiday', title: 'วันรัฐธรรมนูญ', date: '2026-12-10', date_label: '10 ธ.ค. 2569', in_days: 7 },
      ],
      leave_quotas: quotas,
      workforce,
    },
  }
}
