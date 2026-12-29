import { activeLang } from '../i18n/index.js'
import { isDevMockEnabled } from './auth.js'
import { api, ApiError } from './client.js'

const ORG_CHART_ERROR_MESSAGES = {
  FORBIDDEN: 'บัญชีของท่านไม่มีสิทธิ์เข้าถึงแผนผังองค์กรนี้',
  FORBIDDEN_ROLE: 'บัญชีของท่านไม่มีสิทธิ์เข้าถึงแผนผังองค์กรนี้',
  FORBIDDEN_COMPANY_SCOPE: 'ท่านไม่มีสิทธิ์ดูแผนผังองค์กรของบริษัทอื่น',
  UNAUTHENTICATED: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
  VALIDATION_ERROR: 'ข้อมูลสำหรับค้นหาแผนผังองค์กรไม่ถูกต้อง',
  VALIDATION_FAILED: 'ข้อมูลสำหรับค้นหาแผนผังองค์กรไม่ถูกต้อง',
}

export function normalizeOrgChartError(error) {
  if (error instanceof ApiError) {
    return {
      code: error.code || 'ORG_CHART_ERROR',
      message: ORG_CHART_ERROR_MESSAGES[error.code] || error.message || 'ไม่สามารถโหลดแผนผังองค์กรได้',
      status: error.status,
    }
  }
  return {
    code: 'ORG_CHART_ERROR',
    message: 'ไม่สามารถเชื่อมต่อเพื่อโหลดแผนผังองค์กรได้ กรุณาลองใหม่อีกครั้ง',
    status: 0,
  }
}

// ข้อความของหน้าแก้ไขแผนผัง แยกจากหน้าแสดงผลด้านบน เพราะ code เดียวกันหมายถึงคนละเรื่อง (เช่น VALIDATION_FAILED)
const LAYOUT_FORBIDDEN = {
  th: 'บัญชีของท่านไม่มีสิทธิ์แก้ไขแผนผังองค์กรนี้',
  en: 'Your account is not permitted to edit this organization chart.',
}
const LAYOUT_INVALID = {
  th: 'ข้อมูลแผนผังองค์กรไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
  en: 'The organization chart data is invalid. Please check and try again.',
}
const LAYOUT_ERROR_MESSAGES = {
  ORG_CHART_VERSION_CONFLICT: {
    th: 'แผนผังองค์กรหรือข้อมูลทีมมีการเปลี่ยนแปลงระหว่างที่ท่านแก้ไข กรุณาโหลดข้อมูลล่าสุดแล้วแก้ไขอีกครั้ง',
    en: 'The organization chart or team data changed while you were editing. Please load the latest data and edit again.',
  },
  ORG_CHART_DUPLICATE_PERSON: {
    th: 'มีพนักงานอยู่ในแผนผังมากกว่าหนึ่งตำแหน่ง กรุณาตรวจสอบอีกครั้ง',
    en: 'An employee appears more than once in the chart. Please check and try again.',
  },
  ORG_CHART_INVALID_PERSON: {
    th: 'มีพนักงานที่ไม่ได้ปฏิบัติงานอยู่ในบริษัทนี้แล้ว กรุณาโหลดข้อมูลใหม่อีกครั้ง',
    en: 'An employee is no longer active in this company. Please load the data again.',
  },
  ORG_CHART_INVALID_GROUP: {
    th: 'มีกลุ่มที่ไม่อยู่ในบริษัทนี้แล้ว กรุณาโหลดข้อมูลใหม่อีกครั้ง',
    en: 'A group no longer exists in this company. Please load the data again.',
  },
  FORBIDDEN: LAYOUT_FORBIDDEN,
  FORBIDDEN_ROLE: LAYOUT_FORBIDDEN,
  FORBIDDEN_COMPANY_SCOPE: LAYOUT_FORBIDDEN,
  UNAUTHENTICATED: {
    th: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
    en: 'Your session has expired. Please sign in again.',
  },
  VALIDATION_ERROR: LAYOUT_INVALID,
  VALIDATION_FAILED: LAYOUT_INVALID,
}
const LAYOUT_FALLBACK = {
  th: 'ไม่สามารถดำเนินการกับแผนผังองค์กรได้ กรุณาลองใหม่อีกครั้ง',
  en: 'The organization chart could not be processed. Please try again.',
}
const LAYOUT_OFFLINE = {
  th: 'ไม่สามารถเชื่อมต่อระบบได้ กรุณาลองใหม่อีกครั้ง',
  en: 'Unable to connect to the system. Please try again.',
}

/** error ของการโหลด บันทึก และคืนค่าแผนผัง · isConflict = ต้องโหลดข้อมูลล่าสุดก่อนจึงบันทึกได้ */
export function normalizeOrgChartLayoutError(error) {
  const lang = activeLang() === 'en' ? 'en' : 'th'
  if (!(error instanceof ApiError)) {
    return { code: 'ORG_CHART_ERROR', message: LAYOUT_OFFLINE[lang], status: 0, isConflict: false }
  }
  // Backend ตอบเป็นภาษาไทย จึงใช้ข้อความรายช่องเฉพาะโหมดภาษาไทย
  const fieldMessage = lang === 'th' ? Object.values(error.errors || {}).flat()[0] : ''
  const known = LAYOUT_ERROR_MESSAGES[error.code]
  const message =
    (error.status === 422 && fieldMessage) ||
    known?.[lang] ||
    (lang === 'th' && error.message) ||
    LAYOUT_FALLBACK[lang]
  return {
    code: error.code || 'ORG_CHART_ERROR',
    message,
    status: error.status,
    isConflict: error.code === 'ORG_CHART_VERSION_CONFLICT',
  }
}

// ================= Dev Mock Data (ใช้เฉพาะ VITE_USE_DEV_MOCK=true) =================

const MOCK_COMPANIES = [
  { id: 1, name: 'บริษัท ตัวอย่าง 1 จำกัด', branch: 'สำนักงานใหญ่', logo_url: '/logo.png' },
  { id: 2, name: 'บริษัท ตัวอย่าง 2 จำกัด', branch: 'สำนักงานใหญ่', logo_url: null },
]

const MOCK_CHARTS = {
  1: {
    company: MOCK_COMPANIES[0],
    companies: MOCK_COMPANIES,
    updated_at: '2026-12-28T16:50:00+07:00',
    summary: { total_active: 14, teams_count: 3, unassigned_count: 2 },
    executives: [
      {
        id: 1,
        employee_code: 'YES001',
        full_name: 'ธนวัฒน์ บริหาร (ตัวอย่าง)',
        full_name_en: 'Thanawat Borihan',
        position_name: 'Chief Executive Officer',
        job_level: 'ceo',
        role: 'SA',
        is_intern: false,
        email: 'ceo@company-one.example',
        team_id: null,
      },
    ],
    teams: [
      {
        id: 1,
        name: 'ทีม HR & Admin',
        lead_employee_id: 2,
        lead: {
          id: 2,
          employee_code: 'YES002',
          full_name: 'วิภา บุคคล (ตัวอย่าง)',
          full_name_en: 'Wipa Bukkon',
          position_name: 'HR Manager',
          job_level: 'manager',
          role: 'HR',
          is_intern: false,
          email: 'hr-lead@company-one.example',
          team_id: 1,
        },
        members_count: 3,
        members: [
          {
            id: 3,
            employee_code: 'YES003',
            full_name: 'ปิยะดา สรรหา (ตัวอย่าง)',
            full_name_en: 'Piyada Sanha',
            position_name: 'HR Officer',
            job_level: 'staff',
            role: 'HR',
            is_intern: false,
            email: 'hr-officer@company-one.example',
            team_id: 1,
          },
          {
            id: 4,
            employee_code: 'YES004',
            full_name: 'กันต์กนิษฐ์ ระบบ (ตัวอย่าง)',
            full_name_en: 'Kankanit Rabob',
            position_name: 'System Admin',
            job_level: 'staff',
            role: 'ADMIN',
            is_intern: false,
            email: 'admin@company-one.example',
            team_id: 1,
          },
        ],
      },
      {
        id: 2,
        name: 'ทีม Dev',
        lead_employee_id: 5,
        lead: {
          id: 5,
          employee_code: 'YES005',
          full_name: 'สมชาย พัฒนา (ตัวอย่าง)',
          full_name_en: 'Somchai Pattana',
          position_name: 'Tech Lead',
          job_level: 'team_lead',
          role: 'LEAD',
          is_intern: false,
          email: 'dev-lead@company-one.example',
          team_id: 2,
        },
        members_count: 5,
        members: [
          {
            id: 6,
            employee_code: 'YES006',
            full_name: 'กิตติยา หน้าบ้าน (ตัวอย่าง)',
            full_name_en: 'Kittiya Naban',
            position_name: 'Frontend Developer',
            job_level: 'staff',
            role: 'EMP',
            is_intern: false,
            email: 'fe-dev@company-one.example',
            team_id: 2,
          },
          {
            id: 7,
            employee_code: 'YES007',
            full_name: 'ชนากานต์ หลังบ้าน (ตัวอย่าง)',
            full_name_en: 'Chanakan Langban',
            position_name: 'Backend Developer',
            job_level: 'staff',
            role: 'EMP',
            is_intern: false,
            email: 'be-dev@company-one.example',
            team_id: 2,
          },
          {
            id: 8,
            employee_code: 'YES008',
            full_name: 'ธีรภัทร ทดสอบ (ตัวอย่าง)',
            full_name_en: 'Teerapat Todsob',
            position_name: 'QA Engineer',
            job_level: 'staff',
            role: 'EMP',
            is_intern: false,
            email: 'qa@company-one.example',
            team_id: 2,
          },
          {
            id: 9,
            employee_code: 'YES009',
            full_name: 'สหรัฐ ฝึกงาน (ตัวอย่าง)',
            full_name_en: 'Saharat Fuekngan',
            position_name: 'Web Developer',
            job_level: 'staff',
            role: 'INTERN',
            is_intern: true,
            email: 'intern-dev@company-one.example',
            team_id: 2,
          },
        ],
      },
      {
        id: 3,
        name: 'ทีม Design & UX',
        lead_employee_id: 10,
        lead: {
          id: 10,
          employee_code: 'YES010',
          full_name: 'นภา ออกแบบ (ตัวอย่าง)',
          full_name_en: 'Napa Okbaeb',
          position_name: 'Design Lead',
          job_level: 'team_lead',
          role: 'LEAD',
          is_intern: false,
          email: 'design-lead@company-one.example',
          team_id: 3,
        },
        members_count: 3,
        members: [
          {
            id: 11,
            employee_code: 'YES011',
            full_name: 'ศุภกิจ เส้นสาย (ตัวอย่าง)',
            full_name_en: 'Supakit Sensai',
            position_name: 'UI Designer',
            job_level: 'staff',
            role: 'EMP',
            is_intern: false,
            email: 'ui@company-one.example',
            team_id: 3,
          },
          {
            id: 12,
            employee_code: 'YES012',
            full_name: 'แพรวา ครีเอท (ตัวอย่าง)',
            full_name_en: 'Praewa Create',
            position_name: 'UX Designer',
            job_level: 'staff',
            role: 'INTERN',
            is_intern: true,
            email: 'intern-ux@company-one.example',
            team_id: 3,
          },
        ],
      },
    ],
    unassigned: [
      {
        id: 13,
        employee_code: 'YES013',
        full_name: 'บุคคล ใหม่ (ตัวอย่าง)',
        full_name_en: 'Bukkon Mai',
        position_name: 'พนักงานใหม่',
        job_level: 'staff',
        role: 'EMP',
        is_intern: false,
        email: 'new-hire@company-one.example',
        team_id: null,
      },
      {
        id: 14,
        employee_code: 'YES014',
        full_name: 'มนัสนันท์ รอจัดทีม (ตัวอย่าง)',
        full_name_en: 'Manatsanan Wait',
        position_name: 'Customer Success',
        job_level: 'staff',
        role: 'EMP',
        is_intern: false,
        email: 'cs@company-one.example',
        team_id: null,
      },
    ],
  },
  2: {
    company: MOCK_COMPANIES[1],
    companies: MOCK_COMPANIES,
    updated_at: '2026-12-28T16:50:00+07:00',
    summary: { total_active: 3, teams_count: 1, unassigned_count: 0 },
    executives: [
      {
        id: 21,
        employee_code: 'YES201',
        full_name: 'นภัสสร บริหาร (ตัวอย่าง)',
        full_name_en: 'Naphassorn Borihan',
        position_name: 'Chief Executive Officer',
        job_level: 'ceo',
        role: 'SA',
        is_intern: false,
        email: 'ceo@company-two.example',
        team_id: null,
      },
    ],
    teams: [
      {
        id: 21,
        name: 'ทีม Data & AI',
        lead_employee_id: 22,
        lead: {
          id: 22,
          employee_code: 'YES202',
          full_name: 'ปรเมศวร์ ข้อมูล (ตัวอย่าง)',
          full_name_en: 'Poramet Khomul',
          position_name: 'Head of Data',
          job_level: 'team_lead',
          role: 'LEAD',
          is_intern: false,
          email: 'data-lead@company-two.example',
          team_id: 21,
        },
        members_count: 2,
        members: [
          {
            id: 23,
            employee_code: 'YES203',
            full_name: 'อัญชลี วิเคราะห์ (ตัวอย่าง)',
            full_name_en: 'Anchalee Wikhro',
            position_name: 'Data Engineer',
            job_level: 'staff',
            role: 'EMP',
            is_intern: false,
            email: 'data-eng@company-two.example',
            team_id: 21,
          },
        ],
      },
    ],
    unassigned: [],
  },
}

// แผนผังที่บันทึกใน mock ต่อบริษัท (หายเมื่อโหลดหน้าใหม่)
const mockLayouts = {}
let mockCustomSeq = 0

function mockCompanyKey(companyId) {
  return MOCK_CHARTS[Number(companyId)] ? Number(companyId) : 1
}

function mockAutomaticLayout(chart) {
  return {
    executives: chart.executives,
    groups: chart.teams.map((team) => ({
      key: `team:${team.id}`,
      name: team.name,
      default_name: team.name,
      is_custom: false,
      hidden: false,
      lead: team.lead,
      members: team.members,
    })),
    unassigned: chart.unassigned,
    hidden_people: [],
  }
}

function mockLayoutResponse(key) {
  const chart = MOCK_CHARTS[key]
  const saved = mockLayouts[key]
  return structuredClone({
    company: chart.company,
    companies: chart.companies,
    version: `mock-${saved?.revision ?? 0}`,
    is_customized: Boolean(saved?.layout),
    ...(saved?.layout || mockAutomaticLayout(chart)),
  })
}

function mockChartResponse(key) {
  const chart = MOCK_CHARTS[key]
  const layout = mockLayoutResponse(key)
  const teams = layout.groups
    .filter((group) => !group.hidden)
    .map((group) => ({
      id: group.is_custom ? group.key : Number(group.key.slice('team:'.length)),
      name: group.name,
      lead_employee_id: group.lead?.id ?? null,
      lead: group.lead,
      members_count: group.members.length + (group.lead ? 1 : 0),
      members: group.members,
    }))
  const inTeams = teams.reduce((sum, team) => sum + team.members_count, 0)
  return {
    ...structuredClone(chart),
    can_edit: true,
    is_customized: layout.is_customized,
    executives: layout.executives,
    teams,
    unassigned: layout.unassigned,
    summary: {
      total_active: layout.executives.length + inTeams + layout.unassigned.length,
      teams_count: teams.length,
      unassigned_count: layout.unassigned.length,
    },
  }
}

function mockSaveLayout(payload) {
  const key = mockCompanyKey(payload.company_id)
  const current = mockLayoutResponse(key)
  if (payload.version !== current.version) {
    throw new ApiError({ status: 409, message: '', code: 'ORG_CHART_VERSION_CONFLICT' })
  }
  const chart = MOCK_CHARTS[key]
  const people = new Map(
    [
      ...chart.executives,
      ...chart.unassigned,
      ...chart.teams.flatMap((team) => [team.lead, ...team.members]),
    ].map((person) => [person.id, person]),
  )
  const pick = (ids) => ids.map((id) => people.get(id)).filter(Boolean)
  const layout = {
    executives: pick(payload.executives),
    groups: payload.groups.map((group) => {
      const existing = current.groups.find((item) => item.key === group.key)
      const defaultName = existing?.default_name ?? null
      return {
        key: group.key.startsWith('new:') ? `custom:${(mockCustomSeq += 1)}` : group.key,
        name: group.name || defaultName,
        default_name: defaultName,
        is_custom: !existing || existing.is_custom,
        hidden: group.hidden,
        lead: people.get(group.lead_id) || null,
        members: pick(group.member_ids),
      }
    }),
    unassigned: pick(payload.unassigned),
    hidden_people: pick(payload.hidden_people),
  }
  mockLayouts[key] = { layout, revision: (mockLayouts[key]?.revision ?? 0) + 1 }
  return mockLayoutResponse(key)
}

function layoutQuery(companyId) {
  return companyId ? `?company_id=${encodeURIComponent(companyId)}` : ''
}

/** แผนผังสำหรับหน้าแก้ไข รวมคนและกลุ่มที่ถูกนำออก (GET /v1/organization/chart/layout) */
export async function getOrgChartLayout({ company_id = '' } = {}) {
  if (isDevMockEnabled) {
    await new Promise((resolve) => setTimeout(resolve, 120))
    return mockLayoutResponse(mockCompanyKey(company_id))
  }
  const res = await api.get(`/v1/organization/chart/layout${layoutQuery(company_id)}`)
  return res?.data ?? null
}

/** บันทึกแผนผังทั้งชุด · version ต้องเป็นค่าที่ได้จากการโหลดครั้งล่าสุด (PUT /v1/organization/chart/layout) */
export async function saveOrgChartLayout(payload) {
  if (isDevMockEnabled) {
    await new Promise((resolve) => setTimeout(resolve, 200))
    return mockSaveLayout(payload)
  }
  const res = await api.put('/v1/organization/chart/layout', payload)
  return res?.data ?? null
}

/** กลับไปใช้แผนผังอัตโนมัติตามข้อมูลทีมจริง (DELETE /v1/organization/chart/layout) */
export async function resetOrgChartLayout({ company_id = '' } = {}) {
  if (isDevMockEnabled) {
    await new Promise((resolve) => setTimeout(resolve, 200))
    const key = mockCompanyKey(company_id)
    mockLayouts[key] = { layout: null, revision: (mockLayouts[key]?.revision ?? 0) + 1 }
    return mockLayoutResponse(key)
  }
  const res = await api.delete(`/v1/organization/chart/layout${layoutQuery(company_id)}`)
  return res?.data ?? null
}

/**
 * ดึงข้อมูลแผนผังองค์กรแบบอัปเดตอัตโนมัติ (GET /v1/organization/chart)
 * - SA เลือกดูบริษัทได้ผ่าน company_id
 * - Role อื่นระบบบังคับเฉพาะบริษัทของตน
 */
export async function getOrganizationChart({ company_id = '' } = {}) {
  if (isDevMockEnabled) {
    await new Promise((resolve) => setTimeout(resolve, 120))
    return mockChartResponse(mockCompanyKey(company_id))
  }

  const params = new URLSearchParams()
  if (company_id) params.set('company_id', String(company_id))
  const qs = params.toString()
  const res = await api.get(`/v1/organization/chart${qs ? `?${qs}` : ''}`)
  return res?.data ?? null
}
