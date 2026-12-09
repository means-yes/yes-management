import { isDevMockEnabled } from './auth.js'
import { api, ApiError } from './client.js'

// ================= Error Code Mapping (ADR-0004: ตรวจจาก error.code เท่านั้น) =================

export const PROBATION_ERROR_MESSAGES = {
  UNAUTHENTICATED: 'กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
  FORBIDDEN: 'คุณไม่มีสิทธิ์เข้าถึงหรือดำเนินการกับข้อมูลทดลองงานรายการนี้',
  FORBIDDEN_ROLE: 'บัญชีของท่านไม่มีสิทธิ์เข้าถึงข้อมูลทดลองงาน',
  NOT_FOUND: 'ไม่พบข้อมูลรายการทดลองงานที่ต้องการ',
  VALIDATION_ERROR: 'ข้อมูลที่กรอกไม่ครบถ้วนหรือไม่ถูกต้อง กรุณาตรวจสอบและลองใหม่อีกครั้ง',
  VALIDATION_FAILED: 'ข้อมูลที่กรอกไม่ครบถ้วนหรือไม่ถูกต้อง กรุณาตรวจสอบและลองใหม่อีกครั้ง',
  PROBATION_ALREADY_DECIDED:
    'รายการทดลองงานนี้ได้รับการบันทึกผลประเมินไปแล้ว ไม่สามารถบันทึกซ้ำได้',
  PROBATION_INVALID_STAGE:
    'ไม่สามารถบันทึกผลประเมินในขั้นทดลองงานนี้ได้ กรุณารีเฟรชหน้าจอ',
  CSRF_TOKEN_MISMATCH: 'หน้าเว็บหมดอายุ กรุณารีเฟรชหน้าจอแล้วลองใหม่อีกครั้ง',
  BACKEND_UNAVAILABLE: 'ระบบหลังบ้านไม่สามารถติดต่อได้ชั่วคราว กรุณาลองใหม่อีกครั้ง',
  NETWORK_ERROR: 'ไม่สามารถเชื่อมต่อระบบได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
}

export function getProbationErrorMessage(code) {
  if (code && PROBATION_ERROR_MESSAGES[code]) {
    return PROBATION_ERROR_MESSAGES[code]
  }
  return PROBATION_ERROR_MESSAGES.NETWORK_ERROR
}

export function normalizeProbationError(error) {
  const code =
    error && typeof error === 'object' && typeof error.code === 'string' && error.code
      ? error.code
      : 'NETWORK_ERROR'

  return {
    code,
    status: error?.status ?? 0,
    message: getProbationErrorMessage(code),
    errors: error?.errors || {},
  }
}

// ================= Dev Mock Store (ข้อมูลสมมติในหน่วยความจำเท่านั้น ไม่เก็บใน storage) =================

const MOCK_RULES = {
  pre_probation_days: 15,
  pre_probation_alert_days: 5,
  probation_days: 119,
  probation_alert_days: 20,
}

const MOCK_DECIDED_TIMESTAMP = '2026-04-16T10:30:00+07:00'
const MOCK_NEXT_STAGE_START = '2026-04-17'
const MOCK_NEXT_STAGE_DUE = '2026-08-13'
const MOCK_ACTOR_NAME = 'วิภา บุคคล (ตัวอย่าง)'

function createInitialMockProbations() {
  return [
    {
      id: 101,
      employment_period_id: 201,
      employee_id: 11,
      employee_code: 'YES011',
      full_name: 'โซเฟีย ลิน (ตัวอย่าง)',
      nationality: 'foreign',
      nationality_label: 'ต่างชาติ',
      company_id: 1,
      company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
      team_name: 'ทีม Dev',
      position_name: 'Frontend Developer',
      stage: 'pre_probation',
      status: 'in_probation',
      start_date: '2026-04-06',
      due_date: '2026-04-20',
      days_elapsed: 11,
      total_days: MOCK_RULES.pre_probation_days,
      days_left: 4,
      alert_days: MOCK_RULES.pre_probation_alert_days,
      is_due_soon: true,
      alert_sent: true,
      alert_sent_at: '2026-04-15T09:00:00+07:00',
      result_note: null,
      decided_by: null,
      decided_at: null,
      held_assets_count: 1,
      held_assets: [
        { id: 501, asset_code: 'NB-2026-011', name: 'โน้ตบุ๊กทำงาน (ตัวอย่าง)' },
      ],
      stage_history: [
        {
          id: 101,
          stage: 'pre_probation',
          status: 'in_probation',
          start_date: '2026-04-06',
          due_date: '2026-04-20',
          total_days: MOCK_RULES.pre_probation_days,
          days_elapsed: 11,
          days_left: 4,
          result_note: null,
          decided_by: null,
          decided_at: null,
        },
      ],
    },
    {
      id: 102,
      employment_period_id: 202,
      employee_id: 12,
      employee_code: 'YES012',
      full_name: 'ธนพล วัฒนา (ตัวอย่าง)',
      nationality: 'thai',
      nationality_label: 'ไทย',
      company_id: 1,
      company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
      team_name: 'ทีม Dev',
      position_name: 'Backend Developer',
      stage: 'probation',
      status: 'in_probation',
      start_date: '2026-01-03',
      due_date: '2026-05-01',
      days_elapsed: 104,
      total_days: MOCK_RULES.probation_days,
      days_left: 15,
      alert_days: MOCK_RULES.probation_alert_days,
      is_due_soon: true,
      alert_sent: true,
      alert_sent_at: '2026-04-11T09:00:00+07:00',
      result_note: null,
      decided_by: null,
      decided_at: null,
      held_assets_count: 2,
      held_assets: [
        { id: 502, asset_code: 'NB-2026-012', name: 'โน้ตบุ๊กทำงาน (ตัวอย่าง)' },
        { id: 504, asset_code: 'MON-2026-012', name: 'จอมอนิเตอร์ 27 นิ้ว (ตัวอย่าง)' },
      ],
      stage_history: [
        {
          id: 102,
          stage: 'probation',
          status: 'in_probation',
          start_date: '2026-01-03',
          due_date: '2026-05-01',
          total_days: MOCK_RULES.probation_days,
          days_elapsed: 104,
          days_left: 15,
          result_note: null,
          decided_by: null,
          decided_at: null,
        },
      ],
    },
    {
      id: 103,
      employment_period_id: 203,
      employee_id: 13,
      employee_code: 'YES013',
      full_name: 'มินห์ เหงียน (ตัวอย่าง)',
      nationality: 'foreign',
      nationality_label: 'ต่างชาติ',
      company_id: 1,
      company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
      team_name: 'ทีม Design',
      position_name: 'UX/UI Designer',
      stage: 'probation',
      status: 'in_probation',
      start_date: '2026-01-15',
      due_date: '2026-05-13',
      days_elapsed: 92,
      total_days: MOCK_RULES.probation_days,
      days_left: 27,
      alert_days: MOCK_RULES.probation_alert_days,
      is_due_soon: false,
      alert_sent: false,
      alert_sent_at: null,
      result_note: null,
      decided_by: null,
      decided_at: null,
      held_assets_count: 1,
      held_assets: [
        { id: 503, asset_code: 'MON-2026-013', name: 'จอมอนิเตอร์ 27 นิ้ว (ตัวอย่าง)' },
      ],
      stage_history: [
        {
          id: 99,
          stage: 'pre_probation',
          status: 'passed',
          start_date: '2025-12-31',
          due_date: '2026-01-14',
          total_days: MOCK_RULES.pre_probation_days,
          days_elapsed: MOCK_RULES.pre_probation_days,
          days_left: 0,
          result_note: 'ผ่านการประเมินเบื้องต้น สามารถสื่อสารและปรับตัวเข้ากับทีมได้ดี',
          decided_by: MOCK_ACTOR_NAME,
          decided_at: '2026-01-14T16:30:00+07:00',
        },
        {
          id: 103,
          stage: 'probation',
          status: 'in_probation',
          start_date: '2026-01-15',
          due_date: '2026-05-13',
          total_days: MOCK_RULES.probation_days,
          days_elapsed: 92,
          days_left: 27,
          result_note: null,
          decided_by: null,
          decided_at: null,
        },
      ],
    },
    {
      id: 104,
      employment_period_id: 204,
      employee_id: 14,
      employee_code: 'YES014',
      full_name: 'อรุณี ศรีสุข (ตัวอย่าง)',
      nationality: 'thai',
      nationality_label: 'ไทย',
      company_id: 1,
      company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
      team_name: 'ทีม HR & Admin',
      position_name: 'HR Coordinator',
      stage: 'probation',
      status: 'passed',
      start_date: '2025-11-10',
      due_date: '2026-03-08',
      days_elapsed: MOCK_RULES.probation_days,
      total_days: MOCK_RULES.probation_days,
      days_left: 0,
      alert_days: MOCK_RULES.probation_alert_days,
      is_due_soon: false,
      alert_sent: true,
      alert_sent_at: '2026-02-16T09:00:00+07:00',
      result_note: 'ผ่านเกณฑ์การประเมินทุกด้าน รับผิดชอบงานเอกสารและประสานงานได้ดีเยี่ยม',
      decided_by: MOCK_ACTOR_NAME,
      decided_at: '2026-03-05T15:00:00+07:00',
      held_assets_count: 0,
      held_assets: [],
      stage_history: [
        {
          id: 104,
          stage: 'probation',
          status: 'passed',
          start_date: '2025-11-10',
          due_date: '2026-03-08',
          total_days: MOCK_RULES.probation_days,
          days_elapsed: MOCK_RULES.probation_days,
          days_left: 0,
          result_note: 'ผ่านเกณฑ์การประเมินทุกด้าน รับผิดชอบงานเอกสารและประสานงานได้ดีเยี่ยม',
          decided_by: MOCK_ACTOR_NAME,
          decided_at: '2026-03-05T15:00:00+07:00',
        },
      ],
    },
    {
      id: 105,
      employment_period_id: 205,
      employee_id: 15,
      employee_code: 'YES015',
      full_name: 'กานต์ ประเสริฐ (ตัวอย่าง)',
      nationality: 'thai',
      nationality_label: 'ไทย',
      company_id: 1,
      company_name: 'บริษัท ตัวอย่าง 1 จำกัด',
      team_name: 'ทีม Marketing',
      position_name: 'Content Specialist',
      stage: 'probation',
      status: 'failed',
      start_date: '2025-12-01',
      due_date: '2026-03-29',
      days_elapsed: 98,
      total_days: MOCK_RULES.probation_days,
      days_left: 0,
      alert_days: MOCK_RULES.probation_alert_days,
      is_due_soon: false,
      alert_sent: true,
      alert_sent_at: '2026-03-09T09:00:00+07:00',
      result_note: 'ไม่ผ่านเกณฑ์ด้านการส่งมอบงานตามกำหนดเวลาและการสื่อสารภายในทีม',
      decided_by: 'สุดา อำนวยการ (ตัวอย่าง)',
      decided_at: '2026-03-20T17:15:00+07:00',
      held_assets_count: 0,
      held_assets: [],
      stage_history: [
        {
          id: 105,
          stage: 'probation',
          status: 'failed',
          start_date: '2025-12-01',
          due_date: '2026-03-29',
          total_days: MOCK_RULES.probation_days,
          days_elapsed: 98,
          days_left: 0,
          result_note: 'ไม่ผ่านเกณฑ์ด้านการส่งมอบงานตามกำหนดเวลาและการสื่อสารภายในทีม',
          decided_by: 'สุดา อำนวยการ (ตัวอย่าง)',
          decided_at: '2026-03-20T17:15:00+07:00',
        },
      ],
    },
    {
      id: 106,
      employment_period_id: 206,
      employee_id: 16,
      employee_code: 'YES201',
      full_name: 'อเล็กซ์ ทัน (ตัวอย่าง)',
      nationality: 'foreign',
      nationality_label: 'ต่างชาติ',
      company_id: 2,
      company_name: 'บริษัท ตัวอย่าง 2 จำกัด',
      team_name: 'ทีม Dev (บริษัท 2)',
      position_name: 'QA Engineer',
      stage: 'pre_probation',
      status: 'in_probation',
      start_date: '2026-04-12',
      due_date: '2026-04-26',
      days_elapsed: 5,
      total_days: MOCK_RULES.pre_probation_days,
      days_left: 10,
      alert_days: MOCK_RULES.pre_probation_alert_days,
      is_due_soon: false,
      alert_sent: false,
      alert_sent_at: null,
      result_note: null,
      decided_by: null,
      decided_at: null,
      held_assets_count: 1,
      held_assets: [
        { id: 506, asset_code: 'NB-2026-201', name: 'โน้ตบุ๊กทดสอบระบบ (ตัวอย่าง)' },
      ],
      stage_history: [
        {
          id: 106,
          stage: 'pre_probation',
          status: 'in_probation',
          start_date: '2026-04-12',
          due_date: '2026-04-26',
          total_days: MOCK_RULES.pre_probation_days,
          days_elapsed: 5,
          days_left: 10,
          result_note: null,
          decided_by: null,
          decided_at: null,
        },
      ],
    },
    {
      id: 107,
      employment_period_id: 207,
      employee_id: 17,
      employee_code: 'YES202',
      full_name: 'ชญานี สุขใจ (ตัวอย่าง)',
      nationality: 'thai',
      nationality_label: 'ไทย',
      company_id: 2,
      company_name: 'บริษัท ตัวอย่าง 2 จำกัด',
      team_name: 'ทีม Dev (บริษัท 2)',
      position_name: 'Full-Stack Developer',
      stage: 'probation',
      status: 'in_probation',
      start_date: '2026-02-16',
      due_date: '2026-06-14',
      days_elapsed: 60,
      total_days: MOCK_RULES.probation_days,
      days_left: 59,
      alert_days: MOCK_RULES.probation_alert_days,
      is_due_soon: false,
      alert_sent: false,
      alert_sent_at: null,
      result_note: null,
      decided_by: null,
      decided_at: null,
      held_assets_count: 0,
      held_assets: [],
      stage_history: [
        {
          id: 107,
          stage: 'probation',
          status: 'in_probation',
          start_date: '2026-02-16',
          due_date: '2026-06-14',
          total_days: MOCK_RULES.probation_days,
          days_elapsed: 60,
          days_left: 59,
          result_note: null,
          decided_by: null,
          decided_at: null,
        },
      ],
    },
    {
      id: 108,
      employment_period_id: 208,
      employee_id: 18,
      employee_code: 'YES203',
      full_name: 'เค็นจิ ซาโตะ (ตัวอย่าง)',
      nationality: 'foreign',
      nationality_label: 'ต่างชาติ',
      company_id: 2,
      company_name: 'บริษัท ตัวอย่าง 2 จำกัด',
      team_name: 'ทีม Dev (บริษัท 2)',
      position_name: 'Backend Lead',
      stage: 'probation',
      status: 'passed',
      start_date: '2025-11-20',
      due_date: '2026-03-18',
      days_elapsed: MOCK_RULES.probation_days,
      total_days: MOCK_RULES.probation_days,
      days_left: 0,
      alert_days: MOCK_RULES.probation_alert_days,
      is_due_soon: false,
      alert_sent: true,
      alert_sent_at: '2026-02-26T09:00:00+07:00',
      result_note: 'ผ่านทดลองงานด้วยผลงานโดดเด่น สามารถวางสถาปัตยกรรมและดูแลทีมได้ดี',
      decided_by: 'สุรชัย บริหาร (ตัวอย่าง)',
      decided_at: '2026-03-15T14:00:00+07:00',
      held_assets_count: 0,
      held_assets: [],
      stage_history: [
        {
          id: 98,
          stage: 'pre_probation',
          status: 'passed',
          start_date: '2025-11-05',
          due_date: '2025-11-19',
          total_days: MOCK_RULES.pre_probation_days,
          days_elapsed: MOCK_RULES.pre_probation_days,
          days_left: 0,
          result_note: 'ผ่านรอบเบื้องต้น ปรับตัวและเริ่มงานได้รวดเร็ว',
          decided_by: 'สุรชัย บริหาร (ตัวอย่าง)',
          decided_at: '2025-11-18T16:00:00+07:00',
        },
        {
          id: 108,
          stage: 'probation',
          status: 'passed',
          start_date: '2025-11-20',
          due_date: '2026-03-18',
          total_days: MOCK_RULES.probation_days,
          days_elapsed: MOCK_RULES.probation_days,
          days_left: 0,
          result_note: 'ผ่านทดลองงานด้วยผลงานโดดเด่น สามารถวางสถาปัตยกรรมและดูแลทีมได้ดี',
          decided_by: 'สุรชัย บริหาร (ตัวอย่าง)',
          decided_at: '2026-03-15T14:00:00+07:00',
        },
      ],
    },
  ]
}

let mockProbations = createInitialMockProbations()
let nextMockHistoryId = 300

function delay(ms = 140) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function cloneRecord(record) {
  return {
    ...record,
    held_assets: (record.held_assets || []).map((a) => ({ ...a })),
    stage_history: (record.stage_history || []).map((h) => ({ ...h })),
  }
}

function computeMockMeta(scopedRecords) {
  const inProbation = scopedRecords.filter((r) => r.status === 'in_probation')
  const dueSoon = inProbation.filter((r) => r.is_due_soon || r.alert_sent)
  const preProbation = inProbation.filter((r) => r.stage === 'pre_probation')
  const mainProbation = inProbation.filter((r) => r.stage === 'probation')
  const evaluated = scopedRecords.filter((r) => r.status === 'passed' || r.status === 'failed')
  const passed = scopedRecords.filter((r) => r.status === 'passed')
  const failed = scopedRecords.filter((r) => r.status === 'failed')

  const avgPercent = (list) => {
    if (!list.length) return 0
    const sum = list.reduce((acc, item) => {
      const pct = item.total_days > 0 ? Math.min(100, Math.round((item.days_elapsed / item.total_days) * 100)) : 0
      return acc + pct
    }, 0)
    return Math.round(sum / list.length)
  }

  return {
    counts: {
      all: scopedRecords.length,
      in_probation: inProbation.length,
      due_soon: dueSoon.length,
      pre_probation: preProbation.length,
      evaluated: evaluated.length,
    },
    kpi: {
      in_probation_total: inProbation.length,
      pre_probation_count: preProbation.length,
      probation_count: mainProbation.length,
      due_soon_count: dueSoon.length,
      due_soon_pre_probation: dueSoon.filter((r) => r.stage === 'pre_probation').length,
      due_soon_probation: dueSoon.filter((r) => r.stage === 'probation').length,
    },
    overview: {
      due_soon: dueSoon.length,
      in_probation_normal: Math.max(0, inProbation.length - dueSoon.length),
      passed: passed.length,
      failed: failed.length,
      pre_probation_avg_percent: avgPercent(preProbation),
      probation_avg_percent: avgPercent(mainProbation),
    },
    rules: { ...MOCK_RULES },
  }
}

// ================= API Functions =================

export async function listProbations({
  company_id = '',
  status = 'in_probation',
  stage = '',
  nationality = '',
  search = '',
  page = 1,
  per_page = 10,
} = {}) {
  if (isDevMockEnabled) {
    await delay()
    const scoped = company_id
      ? mockProbations.filter((r) => r.company_id === Number(company_id))
      : mockProbations

    const summaryMeta = computeMockMeta(scoped)
    let filtered = [...scoped]

    if (status === 'in_probation') {
      filtered = filtered.filter((r) => r.status === 'in_probation')
    } else if (status === 'due_soon') {
      filtered = filtered.filter((r) => r.status === 'in_probation' && (r.is_due_soon || r.alert_sent))
    } else if (status === 'pre_probation') {
      filtered = filtered.filter((r) => r.status === 'in_probation' && r.stage === 'pre_probation')
    } else if (status === 'evaluated') {
      filtered = filtered.filter((r) => r.status === 'passed' || r.status === 'failed')
    }

    if (stage) {
      filtered = filtered.filter((r) => r.stage === stage)
    }

    if (nationality) {
      filtered = filtered.filter((r) => r.nationality === nationality)
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase()
      filtered = filtered.filter(
        (r) =>
          r.full_name.toLowerCase().includes(q) ||
          r.employee_code.toLowerCase().includes(q) ||
          r.team_name.toLowerCase().includes(q),
      )
    }

    // เรียงรายการที่กำลังทดลองงานจากวันที่เหลือน้อยที่สุดก่อน
    filtered.sort((a, b) => {
      const aActive = a.status === 'in_probation' ? 0 : 1
      const bActive = b.status === 'in_probation' ? 0 : 1
      if (aActive !== bActive) return aActive - bActive
      if (aActive === 0) return a.days_left - b.days_left
      return b.id - a.id
    })

    const total = filtered.length
    const lastPage = Math.max(1, Math.ceil(total / per_page))
    const safePage = Math.min(Math.max(1, page), lastPage)
    const start = (safePage - 1) * per_page
    const data = filtered.slice(start, start + per_page).map(cloneRecord)

    return {
      data,
      meta: {
        current_page: safePage,
        last_page: lastPage,
        per_page,
        total,
        ...summaryMeta,
      },
    }
  }

  const params = new URLSearchParams()
  if (company_id) params.set('company_id', String(company_id))
  if (status) params.set('status', status)
  if (stage) params.set('stage', stage)
  if (nationality) params.set('nationality', nationality)
  if (search.trim()) params.set('search', search.trim())
  params.set('page', String(page))
  params.set('per_page', String(per_page))
  return api.get(`/v1/probations?${params.toString()}`)
}

export async function getProbationDetail(id) {
  if (isDevMockEnabled) {
    await delay(120)
    const found = mockProbations.find((r) => r.id === Number(id))
    if (!found) {
      throw new ApiError({
        status: 404,
        code: 'NOT_FOUND',
        message: PROBATION_ERROR_MESSAGES.NOT_FOUND,
      })
    }
    return {
      data: {
        ...cloneRecord(found),
        rules: { ...MOCK_RULES },
      },
    }
  }
  return api.get(`/v1/probations/${id}`)
}

export async function submitProbationResult(id, { result, note, auto_resign_on_fail = true }) {
  if (isDevMockEnabled) {
    await delay(180)
    const trimmedNote = String(note || '').trim()
    if (!trimmedNote) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: PROBATION_ERROR_MESSAGES.VALIDATION_ERROR,
        errors: { note: ['กรุณากรอกหมายเหตุผลการประเมินก่อนบันทึก'] },
      })
    }
    if (result !== 'passed' && result !== 'failed') {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: PROBATION_ERROR_MESSAGES.VALIDATION_ERROR,
        errors: { result: ['กรุณาเลือกผลการประเมินให้ถูกต้อง'] },
      })
    }

    const index = mockProbations.findIndex((r) => r.id === Number(id))
    if (index === -1) {
      throw new ApiError({
        status: 404,
        code: 'NOT_FOUND',
        message: PROBATION_ERROR_MESSAGES.NOT_FOUND,
      })
    }

    const target = mockProbations[index]
    if (target.status !== 'in_probation') {
      throw new ApiError({
        status: 409,
        code: 'PROBATION_ALREADY_DECIDED',
        message: PROBATION_ERROR_MESSAGES.PROBATION_ALREADY_DECIDED,
      })
    }

    let updated
    let transition
    let message

    if (target.stage === 'pre_probation' && result === 'passed') {
      const updatedHistory = (target.stage_history || []).map((h) =>
        h.stage === 'pre_probation' && h.status === 'in_probation'
          ? {
              ...h,
              status: 'passed',
              days_elapsed: h.total_days,
              days_left: 0,
              result_note: trimmedNote,
              decided_by: MOCK_ACTOR_NAME,
              decided_at: MOCK_DECIDED_TIMESTAMP,
            }
          : h,
      )

      const nextStageEntry = {
        id: nextMockHistoryId++,
        stage: 'probation',
        status: 'in_probation',
        start_date: MOCK_NEXT_STAGE_START,
        due_date: MOCK_NEXT_STAGE_DUE,
        total_days: MOCK_RULES.probation_days,
        days_elapsed: 0,
        days_left: MOCK_RULES.probation_days,
        result_note: null,
        decided_by: null,
        decided_at: null,
      }

      updated = {
        ...target,
        stage: 'probation',
        status: 'in_probation',
        start_date: MOCK_NEXT_STAGE_START,
        due_date: MOCK_NEXT_STAGE_DUE,
        days_elapsed: 0,
        total_days: MOCK_RULES.probation_days,
        days_left: MOCK_RULES.probation_days,
        alert_days: MOCK_RULES.probation_alert_days,
        is_due_soon: false,
        alert_sent: false,
        alert_sent_at: null,
        result_note: null,
        decided_by: null,
        decided_at: null,
        stage_history: [...updatedHistory, nextStageEntry],
      }

      transition = {
        promoted_to_stage: 'probation',
        leave_quota_created: false,
        account_deactivated: false,
      }
      message = `บันทึกผลผ่านขั้นเบื้องต้นเรียบร้อยแล้ว ระบบส่งต่อ ${target.full_name} เข้าสู่ขั้นทดลองงานหลัก (${MOCK_RULES.probation_days} วัน) โดยอัตโนมัติ`
    } else if (result === 'passed') {
      const updatedHistory = (target.stage_history || []).map((h) =>
        h.status === 'in_probation'
          ? {
              ...h,
              status: 'passed',
              days_elapsed: h.total_days,
              days_left: 0,
              result_note: trimmedNote,
              decided_by: MOCK_ACTOR_NAME,
              decided_at: MOCK_DECIDED_TIMESTAMP,
            }
          : h,
      )

      updated = {
        ...target,
        status: 'passed',
        days_elapsed: target.total_days,
        days_left: 0,
        is_due_soon: false,
        result_note: trimmedNote,
        decided_by: MOCK_ACTOR_NAME,
        decided_at: MOCK_DECIDED_TIMESTAMP,
        stage_history: updatedHistory,
      }

      transition = {
        promoted_to_stage: null,
        leave_quota_created: true,
        account_deactivated: false,
      }
      message = `บันทึกผลผ่านทดลองงานของ ${target.full_name} เรียบร้อยแล้ว ระบบสร้างโควตาวันลาอัตโนมัติ (Feature 6)`
    } else {
      const updatedHistory = (target.stage_history || []).map((h) =>
        h.status === 'in_probation'
          ? {
              ...h,
              status: 'failed',
              days_left: 0,
              result_note: trimmedNote,
              decided_by: MOCK_ACTOR_NAME,
              decided_at: MOCK_DECIDED_TIMESTAMP,
            }
          : h,
      )

      updated = {
        ...target,
        status: 'failed',
        days_left: 0,
        is_due_soon: false,
        result_note: trimmedNote,
        decided_by: MOCK_ACTOR_NAME,
        decided_at: MOCK_DECIDED_TIMESTAMP,
        stage_history: updatedHistory,
      }

      transition = {
        promoted_to_stage: null,
        leave_quota_created: false,
        account_deactivated: Boolean(auto_resign_on_fail),
      }
      message = auto_resign_on_fail
        ? `บันทึกผลไม่ผ่านทดลองงานของ ${target.full_name} เรียบร้อยแล้ว ระบบปรับสถานะพ้นสภาพและปิดบัญชีอัตโนมัติ`
        : `บันทึกผลไม่ผ่านทดลองงานของ ${target.full_name} เรียบร้อยแล้ว`
    }

    mockProbations = mockProbations.map((r, i) => (i === index ? updated : r))

    return {
      data: cloneRecord(updated),
      transition,
      message,
    }
  }

  return api.post(`/v1/probations/${id}/result`, {
    result,
    note: String(note || '').trim(),
    ...(result === 'failed' ? { auto_resign_on_fail: Boolean(auto_resign_on_fail) } : {}),
  })
}
