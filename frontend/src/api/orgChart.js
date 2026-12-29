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

/**
 * ดึงข้อมูลแผนผังองค์กรแบบอัปเดตอัตโนมัติ (GET /v1/organization/chart)
 * - SA เลือกดูบริษัทได้ผ่าน company_id
 * - Role อื่นระบบบังคับเฉพาะบริษัทของตน
 */
export async function getOrganizationChart({ company_id = '' } = {}) {
  if (isDevMockEnabled) {
    await new Promise((resolve) => setTimeout(resolve, 120))
    const key = Number(company_id) || 1
    return structuredClone(MOCK_CHARTS[key] || MOCK_CHARTS[1])
  }

  const params = new URLSearchParams()
  if (company_id) params.set('company_id', String(company_id))
  const qs = params.toString()
  const res = await api.get(`/v1/organization/chart${qs ? `?${qs}` : ''}`)
  return res?.data ?? null
}
