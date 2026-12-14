import { isDevMockEnabled } from './auth.js'
import { api, ApiError } from './client.js'

// ================= Error Code Mapping (ADR-0004: ตรวจจาก error.code เท่านั้น) =================

const LEAVE_QUOTA_ERROR_MESSAGES = {
  QUOTA_NEGATIVE_NOT_ALLOWED: 'ไม่สามารถปรับยอดให้วันลาคงเหลือน้อยกว่า 0 วันได้',
  QUOTA_NOT_FOUND: 'ไม่พบรายการโควตาวันลาที่ต้องการปรับยอด',
  EMPLOYEE_NOT_FOUND: 'ไม่พบข้อมูลพนักงานในระบบ',
  FORBIDDEN_ROLE: 'ท่านไม่มีสิทธิ์เข้าถึงหรือปรับยอดโควตาวันลาส่วนนี้',
  FORBIDDEN: 'ท่านไม่มีสิทธิ์เข้าถึงข้อมูลส่วนนี้',
  UNAUTHENTICATED: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
  VALIDATION_ERROR: 'กรุณาตรวจสอบจำนวนวันและเหตุผลให้ครบถ้วนและถูกต้อง',
  VALIDATION_FAILED: 'กรุณาตรวจสอบจำนวนวันและเหตุผลให้ครบถ้วนและถูกต้อง',
  CSRF_TOKEN_MISMATCH: 'หน้าเว็บหมดอายุ กรุณารีเฟรชหน้าจอแล้วลองใหม่อีกครั้ง',
  TOO_MANY_REQUESTS: 'มีการทำรายการถี่เกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง',
  BACKEND_UNAVAILABLE: 'ระบบหลังบ้านไม่สามารถติดต่อได้ชั่วคราว กรุณาลองใหม่อีกครั้ง',
  NETWORK_ERROR: 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบอินเทอร์เน็ตและลองใหม่อีกครั้ง',
}

export function getLeaveQuotaErrorMessage(error) {
  const code = typeof error === 'object' && error !== null ? error.code : null
  if (code && LEAVE_QUOTA_ERROR_MESSAGES[code]) {
    return LEAVE_QUOTA_ERROR_MESSAGES[code]
  }
  return 'ระบบไม่สามารถดำเนินการได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง'
}

export function normalizeLeaveQuotaError(error) {
  const code =
    typeof error === 'object' && error !== null ? error.code || 'UNKNOWN_ERROR' : 'UNKNOWN_ERROR'
  const status = typeof error === 'object' && error !== null ? (error.status ?? 0) : 0
  const errors = typeof error === 'object' && error !== null && error.errors ? error.errors : {}
  return {
    code,
    status,
    message: getLeaveQuotaErrorMessage({ code }),
    errors,
  }
}

// ================= Numeric & Date Formatting Helpers (ห้ามใช้ new Date()) =================

/**
 * ปัดเศษจำนวนวัน · เดิมปัดทีละครึ่งวัน แต่ลารายชั่วโมง (11 ธ.ค. 2569) ทำให้มีเศษของวัน เช่น 1 ชม. ÷ 8 = 0.125
 * จึงปัดที่ทศนิยม 3 ตำแหน่งเท่ากับที่ Backend เก็บ เพื่อตัดเศษจากการบวกเลขทศนิยมเท่านั้น
 */
export function roundHalfDay(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.round(n * 1000) / 1000
}

export function formatDays(value) {
  const n = roundHalfDay(value)
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(3)))
}

/**
 * ข้อความวันลาสูงสุดต่อปีและลาไม่รับค่าจ้างของโควตา 1 ประเภท · ใช้ร่วมกันทุกหน้าที่แสดงโควตา
 * @param t ฟังก์ชันแปลจาก useLang() (คีย์ leaveQuota.unpaid*)
 */
export function quotaUnpaidSummary(item, t) {
  if (!item?.allows_unpaid) return null
  const used = Number(item.unpaid_used_days || 0)
  const usedText = used > 0 ? t('leaveQuota.unpaidUsed', { days: formatDays(used) }) : ''
  return item.max_days === null
    ? t('leaveQuota.unpaidUnlimited', { used: usedText })
    : t('leaveQuota.unpaidMax', {
        max: formatDays(item.max_days),
        unpaid: formatDays(item.max_days - item.entitled_days - item.carried_days),
        left: formatDays(item.max_remaining_days),
        used: usedText,
      })
}

const THAI_SHORT_MONTHS = [
  '',
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
]

/** แปลงวันที่รูปแบบ YYYY-MM-DD หรือ MM-DD เป็นข้อความภาษาไทยแบบไม่ใช้ new Date() */
export function formatThaiDateString(dateStr) {
  if (!dateStr) return ''
  const raw = String(dateStr).trim()
  const fullMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw)
  if (fullMatch) {
    const yearBe = Number(fullMatch[1]) + 543
    const month = Number(fullMatch[2])
    const day = Number(fullMatch[3])
    return `${day} ${THAI_SHORT_MONTHS[month] || fullMatch[2]} ${yearBe}`
  }
  const mdMatch = /^(\d{2})-(\d{2})$/.exec(raw)
  if (mdMatch) {
    const month = Number(mdMatch[1])
    const day = Number(mdMatch[2])
    return `${day} ${THAI_SHORT_MONTHS[month] || mdMatch[1]}`
  }
  return raw
}

// ================= Normalizers (รองรับทั้ง carried_days และ carried_over_days) =================

function normalizeQuotaItem(item) {
  if (!item) return null
  const entitled = roundHalfDay(item.entitled_days ?? 0)
  const carried = roundHalfDay(item.carried_days ?? item.carried_over_days ?? 0)
  const used = roundHalfDay(item.used_days ?? 0)
  const computedRemaining = roundHalfDay(entitled + carried - used)
  const remaining =
    item.remaining_days !== undefined && item.remaining_days !== null
      ? roundHalfDay(item.remaining_days)
      : computedRemaining

  return {
    id: item.id,
    leave_type_id: item.leave_type_id ?? item.leave_type?.id ?? null,
    leave_type_name: item.leave_type_name ?? item.leave_type?.name ?? '-',
    entitled_days: entitled,
    carried_days: carried,
    used_days: used,
    remaining_days: remaining,
    // entitled / used / remaining = วันรับค่าจ้าง · ค่าด้านล่างรวมลาไม่รับค่าจ้าง (11 ธ.ค. 2569)
    // max_days: null = ไม่จำกัด · ไม่ส่งมา (mock) = เท่าวันรับค่าจ้าง
    max_days: 'max_days' in item ? (item.max_days === null ? null : roundHalfDay(item.max_days)) : roundHalfDay(entitled + carried),
    allows_unpaid: Boolean(item.allows_unpaid),
    unpaid_used_days: roundHalfDay(item.unpaid_used_days ?? 0),
    total_used_days: roundHalfDay(item.total_used_days ?? used),
    max_remaining_days:
      'max_remaining_days' in item
        ? item.max_remaining_days === null
          ? null
          : roundHalfDay(item.max_remaining_days)
        : remaining,
    source: item.source === 'manual' ? 'manual' : 'auto',
    carry_over_until: item.carry_over_until ?? null,
    updated_at: item.updated_at ?? null,
  }
}

function normalizeQuotaEnvelope(response) {
  const payload = response?.data ?? response ?? {}
  const quotas = Array.isArray(payload.quotas)
    ? payload.quotas.map(normalizeQuotaItem).filter(Boolean)
    : []
  const year = Number(payload.year ?? payload.current_year ?? 0) || null
  const currentYear = Number(payload.current_year ?? payload.year ?? 0) || year
  const availableYears =
    Array.isArray(payload.available_years) && payload.available_years.length > 0
      ? payload.available_years.map((y) => Number(y)).filter(Boolean)
      : year
        ? [year]
        : []

  return {
    data: {
      employee_id: payload.employee_id ?? null,
      year,
      current_year: currentYear,
      available_years: availableYears,
      is_probation: Boolean(payload.is_probation),
      carry_over_until: payload.carry_over_until ?? null,
      quotas,
    },
  }
}

// ================= Dev Mock Store (Synthetic Non-PII ในหน่วยความจำเท่านั้น) =================

const MOCK_SERVER_YEAR = 2026
const MOCK_AVAILABLE_YEARS = [2026, 2025]

function delay(ms = 140) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function buildActiveEmployeeQuotas(empId, year) {
  const baseId = Number(empId) * 100 + (year === 2026 ? 0 : 50)
  if (year === 2025) {
    return [
      {
        id: baseId + 1,
        leave_type_id: 1,
        leave_type_name: 'ลาพักร้อน',
        entitled_days: 6,
        carried_days: 0,
        used_days: 4,
        remaining_days: 2,
        source: 'auto',
        carry_over_until: null,
        updated_at: '2025-12-31T18:00:00+07:00',
      },
      {
        id: baseId + 2,
        leave_type_id: 2,
        leave_type_name: 'ลากิจ',
        entitled_days: 3,
        carried_days: 0,
        used_days: 2,
        remaining_days: 1,
        source: 'auto',
        carry_over_until: null,
        updated_at: '2025-12-31T18:00:00+07:00',
      },
      {
        id: baseId + 3,
        leave_type_id: 3,
        leave_type_name: 'ลาป่วย',
        entitled_days: 30,
        carried_days: 0,
        used_days: 3.5,
        remaining_days: 26.5,
        source: 'auto',
        carry_over_until: null,
        updated_at: '2025-12-31T18:00:00+07:00',
      },
      {
        id: baseId + 4,
        leave_type_id: 4,
        leave_type_name: 'ลาคลอด',
        entitled_days: 120,
        carried_days: 0,
        used_days: 0,
        remaining_days: 120,
        source: 'auto',
        carry_over_until: null,
        updated_at: '2025-12-31T18:00:00+07:00',
      },
    ]
  }

  return [
    {
      id: baseId + 1,
      leave_type_id: 1,
      leave_type_name: 'ลาพักร้อน',
      entitled_days: 6,
      carried_days: 2,
      used_days: 1.5,
      remaining_days: 6.5,
      source: empId === 2 ? 'manual' : 'auto',
      carry_over_until: '2026-03-31',
      updated_at: '2026-04-17T09:00:00+07:00',
    },
    {
      id: baseId + 2,
      leave_type_id: 2,
      leave_type_name: 'ลากิจ',
      entitled_days: 3,
      carried_days: 0,
      used_days: 1,
      remaining_days: 2,
      source: 'auto',
      carry_over_until: null,
      updated_at: '2026-04-17T09:00:00+07:00',
    },
    {
      id: baseId + 3,
      leave_type_id: 3,
      leave_type_name: 'ลาป่วย',
      entitled_days: 30,
      carried_days: 0,
      used_days: 2.5,
      remaining_days: 27.5,
      source: 'auto',
      carry_over_until: null,
      updated_at: '2026-04-17T09:00:00+07:00',
    },
    {
      id: baseId + 4,
      leave_type_id: 4,
      leave_type_name: 'ลาคลอด',
      entitled_days: 120,
      carried_days: 0,
      used_days: 0,
      remaining_days: 120,
      source: 'auto',
      carry_over_until: null,
      updated_at: '2026-04-17T09:00:00+07:00',
    },
  ]
}

function buildProbationEmployeeQuotas(empId, year) {
  const baseId = Number(empId) * 100 + (year === 2026 ? 0 : 50)
  return [
    {
      id: baseId + 1,
      leave_type_id: 1,
      leave_type_name: 'ลาพักร้อน',
      entitled_days: 0,
      carried_days: 0,
      used_days: 0,
      remaining_days: 0,
      source: 'auto',
      carry_over_until: null,
      updated_at: '2026-04-17T09:00:00+07:00',
    },
    {
      id: baseId + 2,
      leave_type_id: 2,
      leave_type_name: 'ลากิจ',
      entitled_days: 0,
      carried_days: 0,
      used_days: 0,
      remaining_days: 0,
      source: 'auto',
      carry_over_until: null,
      updated_at: '2026-04-17T09:00:00+07:00',
    },
    {
      id: baseId + 3,
      leave_type_id: 3,
      leave_type_name: 'ลาป่วย',
      entitled_days: 0,
      carried_days: 0,
      used_days: 0,
      remaining_days: 0,
      source: 'auto',
      carry_over_until: null,
      updated_at: '2026-04-17T09:00:00+07:00',
    },
    {
      id: baseId + 4,
      leave_type_id: 4,
      leave_type_name: 'ลาคลอด',
      entitled_days: 120,
      carried_days: 0,
      used_days: 0,
      remaining_days: 120,
      source: 'auto',
      carry_over_until: null,
      updated_at: '2026-04-17T09:00:00+07:00',
    },
  ]
}

// เก็บโควตาจำลองแยกตาม `${employeeId}:${year}` ในหน่วยความจำเท่านั้น
const mockQuotaStore = new Map()

function getOrSeedMockQuotas(employeeId, year) {
  const safeEmpId = Number(employeeId) || 1
  const safeYear = Number(year) || MOCK_SERVER_YEAR
  const key = `${safeEmpId}:${safeYear}`
  if (!mockQuotaStore.has(key)) {
    const isProbation = safeEmpId === 6
    const quotas = isProbation
      ? buildProbationEmployeeQuotas(safeEmpId, safeYear)
      : buildActiveEmployeeQuotas(safeEmpId, safeYear)
    mockQuotaStore.set(key, {
      employee_id: safeEmpId,
      year: safeYear,
      current_year: MOCK_SERVER_YEAR,
      available_years: [...MOCK_AVAILABLE_YEARS],
      is_probation: isProbation,
      carry_over_until: safeYear === 2026 ? '2026-03-31' : null,
      quotas,
    })
  }
  const entry = mockQuotaStore.get(key)
  return {
    ...entry,
    available_years: [...entry.available_years],
    quotas: entry.quotas.map((q) => ({ ...q })),
  }
}

// ================= API Functions =================

export async function getMyLeaveQuotas({ year } = {}) {
  if (isDevMockEnabled) {
    await delay()
    const targetYear = year ? Number(year) : MOCK_SERVER_YEAR
    const data = getOrSeedMockQuotas(1, targetYear)
    return normalizeQuotaEnvelope({ data })
  }

  const params = new URLSearchParams()
  if (year) params.set('year', String(year))
  const qs = params.toString()
  const response = await api.get(`/v1/me/leave-quotas${qs ? `?${qs}` : ''}`)
  return normalizeQuotaEnvelope(response)
}

export async function getEmployeeLeaveQuotas(employeeId, { year } = {}) {
  if (isDevMockEnabled) {
    await delay()
    const numId = Number(employeeId)
    if (!numId || numId < 1) {
      throw new ApiError({
        status: 404,
        code: 'EMPLOYEE_NOT_FOUND',
        message: LEAVE_QUOTA_ERROR_MESSAGES.EMPLOYEE_NOT_FOUND,
      })
    }
    const targetYear = year ? Number(year) : MOCK_SERVER_YEAR
    const data = getOrSeedMockQuotas(numId, targetYear)
    return normalizeQuotaEnvelope({ data })
  }

  const params = new URLSearchParams()
  if (year) params.set('year', String(year))
  const qs = params.toString()
  const response = await api.get(
    `/v1/employees/${Number(employeeId)}/leave-quotas${qs ? `?${qs}` : ''}`,
  )
  return normalizeQuotaEnvelope(response)
}

export async function adjustEmployeeLeaveQuota(employeeId, quotaId, payload) {
  if (isDevMockEnabled) {
    await delay()
    const numEmpId = Number(employeeId)
    const numQuotaId = Number(quotaId)
    const reason = String(payload?.reason || '').trim()
    const mode = payload?.mode === 'set' ? 'set' : 'delta'

    if (!reason) {
      throw new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: LEAVE_QUOTA_ERROR_MESSAGES.VALIDATION_ERROR,
        errors: { reason: ['กรุณาระบุเหตุผลในการปรับยอดวันลา'] },
      })
    }

    // ค้นหารายการโควตาในทุกปีที่เคยโหลดไว้ (หรือปีปัจจุบัน)
    let targetEntry = null
    let targetIndex = -1
    for (const entry of mockQuotaStore.values()) {
      if (entry.employee_id === numEmpId) {
        const idx = entry.quotas.findIndex((q) => q.id === numQuotaId)
        if (idx !== -1) {
          targetEntry = entry
          targetIndex = idx
          break
        }
      }
    }

    if (!targetEntry) {
      const seeded = getOrSeedMockQuotas(numEmpId, MOCK_SERVER_YEAR)
      const idx = seeded.quotas.findIndex((q) => q.id === numQuotaId)
      if (idx !== -1) {
        targetEntry = mockQuotaStore.get(`${numEmpId}:${MOCK_SERVER_YEAR}`)
        targetIndex = idx
      }
    }

    if (!targetEntry || targetIndex === -1) {
      throw new ApiError({
        status: 404,
        code: 'QUOTA_NOT_FOUND',
        message: LEAVE_QUOTA_ERROR_MESSAGES.QUOTA_NOT_FOUND,
      })
    }

    const current = targetEntry.quotas[targetIndex]
    let nextEntitled = current.entitled_days

    if (mode === 'set') {
      const parsed = Number(payload?.new_entitled_days)
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new ApiError({
          status: 422,
          code: 'VALIDATION_ERROR',
          message: LEAVE_QUOTA_ERROR_MESSAGES.VALIDATION_ERROR,
          errors: { new_entitled_days: ['กรุณาระบุสิทธิ์ต่อปีใหม่ตั้งแต่ 0 ขึ้นไป'] },
        })
      }
      nextEntitled = roundHalfDay(parsed)
    } else {
      const parsed = Number(payload?.delta_days)
      if (!Number.isFinite(parsed) || parsed === 0) {
        throw new ApiError({
          status: 422,
          code: 'VALIDATION_ERROR',
          message: LEAVE_QUOTA_ERROR_MESSAGES.VALIDATION_ERROR,
          errors: { delta_days: ['กรุณาระบุจำนวนวันที่ต้องการปรับเพิ่มหรือลด (ต้องไม่เป็น 0)'] },
        })
      }
      nextEntitled = roundHalfDay(current.entitled_days + parsed)
    }

    const nextRemaining = roundHalfDay(nextEntitled + current.carried_days - current.used_days)
    if (nextEntitled < 0 || nextRemaining < 0) {
      throw new ApiError({
        status: 422,
        code: 'QUOTA_NEGATIVE_NOT_ALLOWED',
        message: LEAVE_QUOTA_ERROR_MESSAGES.QUOTA_NEGATIVE_NOT_ALLOWED,
      })
    }

    const updated = {
      ...current,
      entitled_days: nextEntitled,
      remaining_days: nextRemaining,
      source: 'manual',
      updated_at: '2026-04-17T10:30:00+07:00',
    }
    targetEntry.quotas[targetIndex] = updated

    return {
      data: normalizeQuotaItem(updated),
      message: 'ปรับยอดโควตาวันลาเรียบร้อยแล้ว',
    }
  }

  const body =
    payload?.mode === 'set'
      ? {
          mode: 'set',
          new_entitled_days: roundHalfDay(payload.new_entitled_days),
          reason: String(payload.reason || '').trim(),
        }
      : {
          mode: 'delta',
          delta_days: roundHalfDay(payload.delta_days),
          reason: String(payload.reason || '').trim(),
        }

  const response = await api.post(
    `/v1/employees/${Number(employeeId)}/leave-quotas/${Number(quotaId)}/adjust`,
    body,
  )
  return {
    data: normalizeQuotaItem(response?.data),
    message: response?.message || 'ปรับยอดโควตาวันลาเรียบร้อยแล้ว',
  }
}

export async function getLeaveQuotaSummary({ year, company_id, team_id } = {}) {
  if (isDevMockEnabled) {
    await delay()
    const targetYear = year ? Number(year) : MOCK_SERVER_YEAR
    const sampleEmployees = [
      { employee_id: 1, employee_code: 'YES001', full_name_th: 'สมชาย บริหาร (ตัวอย่าง)' },
      { employee_id: 2, employee_code: 'YES002', full_name_th: 'สุดา อำนวยการ (ตัวอย่าง)' },
      { employee_id: 6, employee_code: 'YES006', full_name_th: 'ธนากร รอยืนยัน (ตัวอย่าง)' },
    ]
    return {
      data: {
        year: targetYear,
        current_year: MOCK_SERVER_YEAR,
        available_years: [...MOCK_AVAILABLE_YEARS],
        items: sampleEmployees.map((emp) => {
          const entry = getOrSeedMockQuotas(emp.employee_id, targetYear)
          return {
            ...emp,
            is_probation: entry.is_probation,
            quotas: entry.quotas.map(normalizeQuotaItem),
          }
        }),
      },
    }
  }

  const params = new URLSearchParams()
  if (year) params.set('year', String(year))
  if (company_id) params.set('company_id', String(company_id))
  if (team_id) params.set('team_id', String(team_id))
  const qs = params.toString()
  const response = await api.get(`/v1/leave-quotas/summary${qs ? `?${qs}` : ''}`)
  const payload = response?.data ?? response ?? {}
  return {
    data: {
      year: Number(payload.year ?? payload.current_year ?? 0) || null,
      current_year: Number(payload.current_year ?? payload.year ?? 0) || null,
      available_years: Array.isArray(payload.available_years) ? payload.available_years : [],
      items: (payload.items || []).map((emp) => ({
        ...emp,
        is_probation: Boolean(emp.is_probation),
        quotas: (emp.quotas || []).map(normalizeQuotaItem).filter(Boolean),
      })),
    },
  }
}
