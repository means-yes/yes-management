// Feature 10 · ทรัพย์สิน (Assets) — API Client + In-memory Dev Mock Adapter
import { mockApproval } from '../utils/approvalStep.js'
import { api, ApiError } from './client.js'

export function isDevMockEnabled() {
  return import.meta.env.VITE_USE_DEV_MOCK === 'true'
}

export const ASSET_TYPES = [
  { value: 'laptop', label: 'คอมพิวเตอร์พกพา' },
  { value: 'monitor', label: 'จอมอนิเตอร์' },
  { value: 'tablet', label: 'แท็บเล็ต' },
  { value: 'accessory', label: 'อุปกรณ์เสริม' },
]

export const ASSET_STATUSES = [
  { value: 'available', label: 'พร้อมใช้งาน (คลัง)', variant: 'success' },
  { value: 'borrowed', label: 'ถูกยืมอยู่', variant: 'info' },
  { value: 'repair', label: 'ส่งซ่อม', variant: 'warning' },
  { value: 'retired', label: 'ปลดระวาง', variant: 'neutral' },
]

export const ASSET_REQUEST_TYPES = {
  borrow: 'ขอยืม',
  return: 'ขอคืน',
  replace: 'ขอเปลี่ยน',
}

export const MOCK_COMPANIES = [
  { id: 1, code: 'C1', name: 'บริษัท1' },
  { id: 2, code: 'C2', name: 'บริษัท2' },
]

const MOCK_TODAY = '2026-12-10'
const MOCK_NOW_LABEL = '2026-12-10 10:30'

let nextAssetId = 200
let nextAssetCodeSeq = 4001
let nextRequestId = 310

let mockAssets = [
  {
    id: 101,
    asset_code: 'AST-1001',
    company_id: 1,
    company_name: 'บริษัท1',
    name: 'MacBook Pro 16" M3 Max',
    type: 'laptop',
    status: 'borrowed',
    holder_employee_code: 'YES001',
    holder_name: 'ธนพล วงศ์ใหญ่',
    condition: 'สภาพดีมาก (98%)',
    assigned_at: '2026-01-15',
    warranty_expires_at: '2028-01-10',
    warranty_expiring_soon: false,
  },
  {
    id: 102,
    asset_code: 'AST-1042',
    company_id: 1,
    company_name: 'บริษัท1',
    name: 'MacBook Pro 14" M3 (16GB / 512GB)',
    type: 'laptop',
    status: 'borrowed',
    holder_employee_code: 'YES012',
    holder_name: 'สมหญิง ใจดี',
    condition: 'สภาพดี (95%)',
    assigned_at: '2026-02-01',
    warranty_expires_at: '2027-08-15',
    warranty_expiring_soon: false,
  },
  {
    id: 103,
    asset_code: 'AST-1071',
    company_id: 1,
    company_name: 'บริษัท1',
    name: 'ThinkPad X1 Carbon Gen 12',
    type: 'laptop',
    status: 'borrowed',
    holder_employee_code: 'YES218',
    holder_name: 'สมชาย ตัวอย่าง',
    condition: 'สภาพดี (92%)',
    assigned_at: '2026-03-10',
    warranty_expires_at: '2027-06-30',
    warranty_expiring_soon: false,
  },
  {
    id: 104,
    asset_code: 'AST-1089',
    company_id: 1,
    company_name: 'บริษัท1',
    name: 'MacBook Air 13" M3 (สำรองคลัง)',
    type: 'laptop',
    status: 'available',
    holder_employee_code: null,
    holder_name: null,
    condition: 'พร้อมใช้งาน (99%)',
    assigned_at: null,
    warranty_expires_at: '2027-10-15',
    warranty_expiring_soon: false,
  },
  {
    id: 105,
    asset_code: 'AST-2019',
    company_id: 1,
    company_name: 'บริษัท1',
    name: 'Dell UltraSharp 27" 4K Monitor',
    type: 'monitor',
    status: 'borrowed',
    holder_employee_code: 'YES218',
    holder_name: 'สมชาย ตัวอย่าง',
    condition: 'มีจุดสีเพี้ยนมุมซ้าย',
    assigned_at: '2026-03-10',
    warranty_expires_at: '2026-12-20',
    warranty_expiring_soon: true,
  },
  {
    id: 106,
    asset_code: 'AST-2045',
    company_id: 1,
    company_name: 'บริษัท1',
    name: 'Dell UltraSharp 27" 4K Monitor (สำรอง #1)',
    type: 'monitor',
    status: 'available',
    holder_employee_code: null,
    holder_name: null,
    condition: 'พร้อมใช้งาน (100%)',
    assigned_at: null,
    warranty_expires_at: '2027-11-15',
    warranty_expiring_soon: false,
  },
  {
    id: 107,
    asset_code: 'AST-2003',
    company_id: 1,
    company_name: 'บริษัท1',
    name: 'LG 27" IPS Monitor',
    type: 'monitor',
    status: 'repair',
    holder_employee_code: null,
    holder_name: null,
    condition: 'ส่งศูนย์ซ่อมแผงไฟ',
    assigned_at: null,
    warranty_expires_at: '2026-12-18',
    warranty_expiring_soon: true,
  },
  {
    id: 108,
    asset_code: 'AST-1095',
    company_id: 1,
    company_name: 'บริษัท1',
    name: 'iPad Air M2 (11" · ทดสอบงาน)',
    type: 'tablet',
    status: 'available',
    holder_employee_code: null,
    holder_name: null,
    condition: 'สภาพดี (96%)',
    assigned_at: null,
    warranty_expires_at: '2027-09-20',
    warranty_expiring_soon: false,
  },
  {
    id: 109,
    asset_code: 'AST-3048',
    company_id: 1,
    company_name: 'บริษัท1',
    name: 'Keychron K2 Pro Mechanical Keyboard',
    type: 'accessory',
    status: 'available',
    holder_employee_code: null,
    holder_name: null,
    condition: 'ของใหม่ (100%)',
    assigned_at: null,
    warranty_expires_at: '2027-12-01',
    warranty_expiring_soon: false,
  },
  {
    id: 110,
    asset_code: 'AST-0912',
    company_id: 1,
    company_name: 'บริษัท1',
    name: 'MacBook Pro 13" Intel (2019)',
    type: 'laptop',
    status: 'retired',
    holder_employee_code: null,
    holder_name: null,
    condition: 'แบตเสื่อม · ปลดระวางแล้ว',
    assigned_at: null,
    warranty_expires_at: '2023-05-01',
    warranty_expiring_soon: false,
  },
  {
    id: 111,
    asset_code: 'AST-7001',
    company_id: 2,
    company_name: 'บริษัท2',
    name: 'MacBook Pro 14" M3 (บริษัท2)',
    type: 'laptop',
    status: 'borrowed',
    holder_employee_code: 'YES701',
    holder_name: 'ปิยะวัฒน์ เจริญศรี',
    condition: 'สภาพดี (96%)',
    assigned_at: '2026-04-01',
    warranty_expires_at: '2028-03-01',
    warranty_expiring_soon: false,
  },
  {
    id: 112,
    asset_code: 'AST-7009',
    company_id: 2,
    company_name: 'บริษัท2',
    name: 'iPad Pro 11" (เครื่องทดสอบ)',
    type: 'tablet',
    status: 'borrowed',
    holder_employee_code: 'YES788',
    holder_name: 'Alex Nguyen',
    condition: 'สภาพปกติ',
    assigned_at: '2026-05-12',
    warranty_expires_at: '2026-12-28',
    warranty_expiring_soon: true,
  },
  {
    id: 113,
    asset_code: 'AST-7012',
    company_id: 2,
    company_name: 'บริษัท2',
    name: 'MacBook Pro 14" M3 (สำรอง บริษัท2)',
    type: 'laptop',
    status: 'available',
    holder_employee_code: null,
    holder_name: null,
    condition: 'พร้อมใช้งาน (100%)',
    assigned_at: null,
    warranty_expires_at: '2028-08-15',
    warranty_expiring_soon: false,
  },
]

/**
 * Dev Mock: นับคำขอทรัพย์สินรออนุมัติแยกตามประเภท (borrow / return / replace)
 * ให้ Dashboard mock สร้างรายการ pending-asset-requests จากข้อมูลชุดเดียวกับหน้าทรัพย์สิน
 */
export function countMockPendingAssetRequests(companyId) {
  const counts = { borrow: 0, return: 0, replace: 0 }
  mockAssetRequests
    .filter((r) => r.status === 'pending' && (!companyId || r.company_id === Number(companyId)))
    .forEach((r) => {
      if (counts[r.type] !== undefined) counts[r.type] += 1
    })
  return counts
}

let mockAssetRequests = [
  {
    id: 301,
    request_code: 'AR-301',
    type: 'replace',
    company_id: 1,
    company_name: 'บริษัท1',
    employee_code: 'YES218',
    employee_name: 'สมชาย ตัวอย่าง',
    team_name: 'ทีม Dev',
    asset_id: 105,
    asset_code: 'AST-2019',
    asset_name: 'Dell UltraSharp 27" 4K Monitor',
    asset_condition: 'มีจุดสีเพี้ยนมุมซ้าย',
    replacement_asset_id: 106,
    replacement_asset_code: 'AST-2045',
    replacement_asset_name: 'Dell UltraSharp 27" 4K Monitor (สำรอง #1)',
    reason: 'หน้าจอมีจุดสีเพี้ยนมุมซ้ายเวลาทำงาน ขอเปลี่ยนเครื่องสำรองแทน',
    status: 'pending',
    submitted_at: '2026-12-08 13:20',
    history: [
      {
        id: 1,
        action: 'submitted',
        actor: 'สมชาย ตัวอย่าง',
        acted_at: '2026-12-08 13:20',
        comment: 'ยื่นคำขอเปลี่ยนทรัพย์สิน AST-2019',
      },
    ],
  },
  {
    id: 302,
    request_code: 'AR-302',
    type: 'borrow',
    company_id: 1,
    company_name: 'บริษัท1',
    employee_code: 'YES520',
    employee_name: 'Kenji Tanaka',
    team_name: 'ทีม Dev',
    asset_id: 109,
    asset_code: 'AST-3048',
    asset_name: 'Keychron K2 Pro Mechanical Keyboard',
    asset_condition: 'ของใหม่ (100%)',
    replacement_asset_id: null,
    replacement_asset_code: null,
    replacement_asset_name: null,
    reason: 'ขอยืมคีย์บอร์ดสำหรับใช้งานประจำโต๊ะทำงาน',
    status: 'pending',
    submitted_at: '2026-12-09 09:15',
    history: [
      {
        id: 2,
        action: 'submitted',
        actor: 'Kenji Tanaka',
        acted_at: '2026-12-09 09:15',
        comment: 'ยื่นคำขอยืมทรัพย์สิน AST-3048',
      },
    ],
  },
  {
    id: 303,
    request_code: 'AR-303',
    type: 'return',
    company_id: 2,
    company_name: 'บริษัท2',
    employee_code: 'YES788',
    employee_name: 'Alex Nguyen',
    team_name: 'ทีม Dev',
    asset_id: 112,
    asset_code: 'AST-7009',
    asset_name: 'iPad Pro 11" (เครื่องทดสอบ)',
    asset_condition: 'สภาพปกติ',
    replacement_asset_id: null,
    replacement_asset_code: null,
    replacement_asset_name: null,
    reason: 'ทดสอบงานโปรเจกต์ Mobile เสร็จสิ้นแล้ว ขอส่งคืนเข้าคลัง',
    status: 'pending',
    submitted_at: '2026-12-09 16:05',
    history: [
      {
        id: 3,
        action: 'submitted',
        actor: 'Alex Nguyen',
        acted_at: '2026-12-09 16:05',
        comment: 'ยื่นคำขอคืนทรัพย์สิน AST-7009',
      },
    ],
  },
]

const qs = (params = {}) => {
  const entries = Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)
  return entries.length ? `?${new URLSearchParams(entries)}` : ''
}

function companyNameById(companyId) {
  return MOCK_COMPANIES.find((c) => c.id === Number(companyId))?.name || 'บริษัท1'
}

export function mapAssetError(err) {
  const code = err?.code || 'UNKNOWN_ERROR'
  const map = {
    ASSET_NOT_AVAILABLE: 'ทรัพย์สินรายการนี้ไม่พร้อมให้ยืมในขณะนี้',
    ASSET_DUPLICATE_PENDING_REQUEST: 'มีคำขอสำหรับทรัพย์สินรายการนี้รออนุมัติอยู่แล้ว',
    ASSET_NOT_FOUND: 'ไม่พบข้อมูลทรัพย์สินตามรหัสที่ระบุ',
    ASSET_CODE_DUPLICATE: 'รหัสทรัพย์สินนี้มีอยู่ในระบบแล้ว กรุณาระบุรหัสใหม่',
    FORBIDDEN_ROLE: 'บทบาทของท่านไม่มีสิทธิ์ดำเนินการในส่วนนี้',
    VALIDATION_ERROR: err?.message || 'ข้อมูลที่กรอกไม่ครบถ้วนหรือไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
    UNAUTHENTICATED: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
    NETWORK_ERROR: 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง',
  }
  return {
    code,
    message: map[code] || err?.message || 'เกิดข้อผิดพลาดในการดำเนินการ กรุณาลองใหม่อีกครั้ง',
  }
}

export async function listMyAssets({ actorEmployeeCode } = {}) {
  if (!isDevMockEnabled()) {
    return api.get('/v1/assets/my')
  }
  const code = actorEmployeeCode || 'YES218'
  const items = mockAssets.filter((a) => a.holder_employee_code === code)
  return { data: items.map((a) => ({ ...a })) }
}

export async function listAvailableAssets({ company_id } = {}) {
  if (!isDevMockEnabled()) {
    return api.get(`/v1/assets/available${qs({ company_id })}`)
  }
  const items = mockAssets.filter((a) => {
    if (a.status !== 'available') return false
    if (mockAssetRequests.some((r) => r.status === 'pending' && (r.asset_id === a.id || r.replacement_asset_id === a.id))) return false
    if (company_id && Number(company_id) !== a.company_id) return false
    return true
  })
  return { data: items.map((a) => ({ ...a })) }
}

export async function scanAssetByCode(code) {
  const cleaned = String(code || '').trim().toUpperCase()
  if (!cleaned) {
    throw new ApiError({ status: 422, code: 'VALIDATION_ERROR', message: 'กรุณาระบุรหัสทรัพย์สิน' })
  }
  if (!isDevMockEnabled()) {
    return api.get(`/v1/assets/scan/${encodeURIComponent(cleaned)}`)
  }
  const found = mockAssets.find((a) => a.asset_code.toUpperCase() === cleaned)
  if (!found) {
    throw new ApiError({ status: 404, code: 'ASSET_NOT_FOUND', message: 'ไม่พบทรัพย์สินตามรหัสที่ระบุ' })
  }
  return { data: { ...found } }
}

export async function listMyAssetRequests({ actorEmployeeCode } = {}) {
  if (!isDevMockEnabled()) {
    return api.get('/v1/asset-requests/my')
  }
  const code = actorEmployeeCode || 'YES218'
  const items = mockAssetRequests.filter((r) => r.employee_code === code)
  return { data: items.map((r) => ({ ...r })) }
}

export async function createAssetRequest({
  type,
  asset_id,
  replacement_asset_id = null,
  reason,
  actor = {},
}) {
  if (!isDevMockEnabled()) {
    return api.post('/v1/asset-requests', {
      type,
      asset_id,
      replacement_asset_id,
      reason,
    })
  }

  const trimmedReason = String(reason || '').trim()
  if (!trimmedReason) {
    throw new ApiError({ status: 422, code: 'VALIDATION_ERROR', message: 'กรุณาระบุเหตุผลในการยื่นคำขอ' })
  }

  const asset = mockAssets.find((a) => a.id === Number(asset_id))
  if (!asset) {
    throw new ApiError({ status: 404, code: 'ASSET_NOT_FOUND', message: 'ไม่พบทรัพย์สินที่เลือก' })
  }
  if (type === 'borrow' && asset.status !== 'available') {
    throw new ApiError({ status: 409, code: 'ASSET_NOT_AVAILABLE', message: 'ทรัพย์สินนี้ไม่พร้อมให้ยืม' })
  }

  const hasPending = mockAssetRequests.some(
    (r) => r.asset_id === asset.id && r.status === 'pending',
  )
  if (hasPending) {
    throw new ApiError({
      status: 409,
      code: 'ASSET_DUPLICATE_PENDING_REQUEST',
      message: 'มีคำขอสำหรับทรัพย์สินรายการนี้รออนุมัติอยู่แล้ว',
    })
  }

  const replacement = replacement_asset_id
    ? mockAssets.find((a) => a.id === Number(replacement_asset_id))
    : null

  const id = nextRequestId++
  const empCode = actor.employee_code || 'YES218'
  const empName = actor.name || 'สมชาย ตัวอย่าง'
  const newReq = {
    id,
    request_code: `AR-${id}`,
    type,
    company_id: asset.company_id,
    company_name: asset.company_name,
    employee_code: empCode,
    employee_name: empName,
    team_name: actor.team_name || 'ทีม Dev',
    asset_id: asset.id,
    asset_code: asset.asset_code,
    asset_name: asset.name,
    asset_condition: asset.condition,
    replacement_asset_id: replacement ? replacement.id : null,
    replacement_asset_code: replacement ? replacement.asset_code : null,
    replacement_asset_name: replacement ? replacement.name : null,
    reason: trimmedReason,
    status: 'pending',
    submitted_at: MOCK_NOW_LABEL,
    history: [
      {
        id: id * 10,
        action: 'submitted',
        actor: empName,
        acted_at: MOCK_NOW_LABEL,
        comment: `ยื่นคำขอ${ASSET_REQUEST_TYPES[type] || type} ${asset.asset_code}`,
      },
    ],
  }

  mockAssetRequests = [newReq, ...mockAssetRequests]
  return { data: { ...newReq }, message: 'ส่งคำขอทรัพย์สินเรียบร้อยแล้ว' }
}

export async function listAdminAssets({
  company_id,
  type,
  status,
  search,
  warranty_soon,
} = {}) {
  if (!isDevMockEnabled()) {
    return api.get(`/v1/assets${qs({ company_id, type, status, search, warranty_soon })}`)
  }

  const scoped = mockAssets.filter((a) =>
    company_id ? a.company_id === Number(company_id) : true,
  )

  const q = String(search || '').trim().toLowerCase()
  const filtered = scoped.filter((a) => {
    if (type && type !== 'ALL' && a.type !== type) return false
    if (status && status !== 'ALL' && a.status !== status) return false
    if (warranty_soon && !a.warranty_expiring_soon) return false
    if (q) {
      const hay = `${a.asset_code} ${a.serial_number || ''} ${a.name} ${a.holder_name || ''} ${a.holder_employee_code || ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  const pendingRequests = mockAssetRequests.filter(
    (r) => r.status === 'pending' && (!company_id || r.company_id === Number(company_id)),
  ).length

  const summary = {
    total: scoped.length,
    available: scoped.filter((a) => a.status === 'available').length,
    borrowed: scoped.filter((a) => a.status === 'borrowed').length,
    repair: scoped.filter((a) => a.status === 'repair').length,
    retired: scoped.filter((a) => a.status === 'retired').length,
    warranty_expiring_soon: scoped.filter((a) => a.warranty_expiring_soon).length,
    pending_requests: pendingRequests,
    by_type: ASSET_TYPES.map((t) => {
      const active = scoped.filter((a) => a.type === t.value && a.status !== 'retired')
      return {
        type: t.value,
        label: t.label,
        total: active.length,
        borrowed: active.filter((a) => a.status === 'borrowed').length,
        available: active.filter((a) => a.status === 'available').length,
        repair: active.filter((a) => a.status === 'repair').length,
      }
    }),
  }

  return {
    data: filtered.map((a) => ({ ...a })),
    meta: { summary },
  }
}

export async function createAsset(payload) {
  if (!isDevMockEnabled()) {
    return api.post('/v1/assets', payload)
  }

  const name = String(payload?.name || '').trim()
  const condition = String(payload?.condition || '').trim()
  if (!name || !condition) {
    throw new ApiError({
      status: 422,
      code: 'VALIDATION_ERROR',
      message: 'กรุณากรอกชื่อทรัพย์สินและสภาพอุปกรณ์ให้ครบถ้วน',
    })
  }

  const code = String(payload?.asset_code || `AST-${nextAssetCodeSeq++}`).trim().toUpperCase()
  if (mockAssets.some((a) => a.asset_code.toUpperCase() === code)) {
    throw new ApiError({
      status: 409,
      code: 'ASSET_CODE_DUPLICATE',
      message: `รหัสทรัพย์สิน ${code} ซ้ำในระบบ`,
    })
  }

  const companyId = Number(payload?.company_id || 1)
  const status = payload?.status || 'available'
  const holderName = status === 'borrowed' ? String(payload?.holder_name || '').trim() || null : null
  const holderCode =
    status === 'borrowed' ? String(payload?.holder_employee_code || '').trim() || null : null

  const created = {
    id: nextAssetId++,
    asset_code: code,
    serial_number: String(payload?.serial_number || '').trim() || null,
    company_id: companyId,
    company_name: companyNameById(companyId),
    name,
    type: payload?.type || 'laptop',
    status,
    holder_employee_code: holderCode,
    holder_name: holderName,
    condition,
    assigned_at: status === 'borrowed' ? MOCK_TODAY : null,
    warranty_expires_at: payload?.warranty_expires_at || null,
    warranty_expiring_soon: false,
  }

  mockAssets = [created, ...mockAssets]
  return { data: { ...created }, message: `เพิ่มทรัพย์สิน ${code} และสร้าง QR Code เรียบร้อยแล้ว` }
}

export async function updateAsset(id, payload) {
  if (!isDevMockEnabled()) {
    return api.patch(`/v1/assets/${id}`, payload)
  }
  const idx = mockAssets.findIndex((a) => a.id === Number(id))
  if (idx === -1) {
    throw new ApiError({ status: 404, code: 'ASSET_NOT_FOUND', message: 'ไม่พบทรัพย์สินที่ต้องการแก้ไข' })
  }

  const current = mockAssets[idx]
  const nextStatus = payload?.status || current.status
  const updated = {
    ...current,
    name: String(payload?.name || current.name).trim(),
    serial_number:
    payload?.serial_number !== undefined
      ? String(payload.serial_number || '').trim() || null
      : current.serial_number ?? null,
    type: payload?.type || current.type,
    status: nextStatus,
    condition: String(payload?.condition || current.condition).trim(),
    warranty_expires_at:
      payload?.warranty_expires_at !== undefined
        ? payload.warranty_expires_at
        : current.warranty_expires_at,
    holder_name:
      nextStatus === 'borrowed'
        ? String(payload?.holder_name ?? current.holder_name ?? '').trim() || null
        : null,
    holder_employee_code:
      nextStatus === 'borrowed'
        ? String(payload?.holder_employee_code ?? current.holder_employee_code ?? '').trim() || null
        : null,
    assigned_at: nextStatus === 'borrowed' ? current.assigned_at || MOCK_TODAY : null,
  }

  mockAssets = mockAssets.map((a, i) => (i === idx ? updated : a))
  return { data: { ...updated }, message: `อัปเดตข้อมูลทรัพย์สิน ${updated.asset_code} เรียบร้อยแล้ว` }
}

// ลบทรัพย์สินรายชิ้น (17 ธ.ค. 2569) · กติกาเดียวกับ AssetController::destroy
// ลบไม่ได้เมื่อยังถูกยืม หรือมีคำขอรออนุมัติ · ประวัติคำขอที่ตัดสินแล้วของชิ้นนี้ลบไปด้วย
export async function deleteAsset(id) {
  if (!isDevMockEnabled()) {
    return api.delete(`/v1/assets/${id}`)
  }
  const asset = mockAssets.find((a) => a.id === Number(id))
  if (!asset) {
    throw new ApiError({ status: 404, code: 'ASSET_NOT_FOUND', message: 'ไม่พบทรัพย์สินที่ต้องการลบ' })
  }
  if (asset.status === 'borrowed') {
    throw new ApiError({
      status: 409,
      code: 'ASSET_IN_USE',
      message: `ทรัพย์สิน ${asset.asset_code} ยังถูกยืมอยู่ กรุณารับคืนก่อนลบ`,
    })
  }
  const hasPending = mockAssetRequests.some(
    (r) => r.status === 'pending' && (r.asset_id === asset.id || r.replacement_asset_id === asset.id),
  )
  if (hasPending) {
    throw new ApiError({
      status: 409,
      code: 'ASSET_HAS_PENDING_REQUEST',
      message: `ทรัพย์สิน ${asset.asset_code} มีคำขอที่รออนุมัติอยู่ กรุณาอนุมัติหรือปฏิเสธคำขอก่อนลบ`,
    })
  }
  mockAssetRequests = mockAssetRequests
    .filter((r) => r.asset_id !== asset.id)
    .map((r) => (r.replacement_asset_id === asset.id ? { ...r, replacement_asset_id: null } : r))
  mockAssets = mockAssets.filter((a) => a.id !== asset.id)
  return { message: `ลบทรัพย์สิน ${asset.asset_code} เรียบร้อยแล้ว` }
}

export async function listAllAssetRequests({ company_id, status } = {}) {
  if (!isDevMockEnabled()) {
    return api.get(`/v1/asset-requests${qs({ company_id, status })}`)
  }
  const items = mockAssetRequests.filter((r) => {
    if (company_id && r.company_id !== Number(company_id)) return false
    if (status && status !== 'all' && r.status !== status) return false
    return true
  })
  return {
    data: items.map((r) => ({
      ...r,
      replacement_asset_status: mockAssets.find((a) => a.id === r.replacement_asset_id)?.status ?? null,
      approval: mockApproval(r.status),
    })),
  }
}

export async function approveAssetRequest(
  id,
  { comment = '', returned_status = 'available', returned_condition = '', replacement_asset_id = null, actorName = 'ผู้อนุมัติ' } = {},
) {
  if (!isDevMockEnabled()) {
    return api.post(`/v1/approvals/asset/${id}/approve`, {
      comment: comment || null,
      returned_status,
      returned_condition: returned_condition || null,
      replacement_asset_id: replacement_asset_id || null,
    })
  }

  const req = mockAssetRequests.find((r) => r.id === Number(id))
  if (!req) {
    throw new ApiError({ status: 404, code: 'ASSET_NOT_FOUND', message: 'ไม่พบคำขอทรัพย์สิน' })
  }

  let note = 'อนุมัติคำขอทรัพย์สินแล้ว'
  if (req.type === 'borrow') {
    mockAssets = mockAssets.map((a) =>
      a.id === req.asset_id
        ? {
            ...a,
            status: 'borrowed',
            holder_employee_code: req.employee_code,
            holder_name: req.employee_name,
            assigned_at: MOCK_TODAY,
          }
        : a,
    )
    note = `อนุมัติโอนผู้ถือครอง ${req.asset_code} ให้ ${req.employee_name}`
  } else if (req.type === 'return') {
    mockAssets = mockAssets.map((a) =>
      a.id === req.asset_id
        ? {
            ...a,
            status: returned_status || 'available',
            condition: returned_condition || a.condition,
            holder_employee_code: null,
            holder_name: null,
            assigned_at: null,
          }
        : a,
    )
    note = `อนุมัติรับคืน ${req.asset_code} (${returned_status})`
  } else if (req.type === 'replace') {
    const repId = Number(replacement_asset_id || req.replacement_asset_id)
    const repAsset = mockAssets.find((a) => a.id === repId)
    mockAssets = mockAssets.map((a) => {
      if (a.id === req.asset_id) {
        return {
          ...a,
          status: returned_status || 'repair',
          condition: returned_condition || a.condition,
          holder_employee_code: null,
          holder_name: null,
          assigned_at: null,
        }
      }
      if (repAsset && a.id === repAsset.id) {
        return {
          ...a,
          status: 'borrowed',
          holder_employee_code: req.employee_code,
          holder_name: req.employee_name,
          assigned_at: MOCK_TODAY,
        }
      }
      return a
    })
    note = repAsset
      ? `อนุมัติเปลี่ยนเป็น ${repAsset.asset_code} และปรับ ${req.asset_code} เป็น ${returned_status}`
      : `อนุมัติรับคืน ${req.asset_code} (${returned_status})`
  }

  const updatedReq = {
    ...req,
    status: 'approved',
    history: [
      ...req.history,
      {
        id: req.history.length + 1,
        action: 'approve',
        actor: actorName,
        acted_at: MOCK_NOW_LABEL,
        comment: comment ? `${note} — ${comment}` : note,
      },
    ],
  }

  mockAssetRequests = mockAssetRequests.map((r) => (r.id === req.id ? updatedReq : r))
  return { data: updatedReq, message: 'อนุมัติคำขอทรัพย์สินเรียบร้อยแล้ว' }
}

export async function rejectAssetRequest(id, { comment, actorName = 'ผู้อนุมัติ' } = {}) {
  if (!isDevMockEnabled()) {
    return api.post(`/v1/approvals/asset/${id}/reject`, { comment })
  }
  const req = mockAssetRequests.find((r) => r.id === Number(id))
  if (!req) {
    throw new ApiError({ status: 404, code: 'ASSET_NOT_FOUND', message: 'ไม่พบคำขอทรัพย์สิน' })
  }
  const updatedReq = {
    ...req,
    status: 'rejected',
    history: [
      ...req.history,
      {
        id: req.history.length + 1,
        action: 'reject',
        actor: actorName,
        acted_at: MOCK_NOW_LABEL,
        comment: comment || 'ปฏิเสธคำขอ',
      },
    ],
  }
  mockAssetRequests = mockAssetRequests.map((r) => (r.id === req.id ? updatedReq : r))
  return { data: updatedReq, message: 'ปฏิเสธคำขอทรัพย์สินเรียบร้อยแล้ว' }
}

export async function cancelAssetRequest(id) {
  if (!isDevMockEnabled()) {
    // เดิมเรียก /v1/me/asset-requests/{id}/cancel ซึ่ง Backend ไม่มี จึงยกเลิกไม่ได้ (บัค 22 ธ.ค. 2569 · test-plan AC1)
    return api.post(`/v1/asset-requests/${Number(id)}/cancel`)
  }
  const req = mockAssetRequests.find((r) => r.id === Number(id))
  if (!req) {
    throw new ApiError({ status: 404, code: 'ASSET_NOT_FOUND', message: 'ไม่พบคำขอทรัพย์สิน' })
  }
  if (req.status !== 'pending') {
    throw new ApiError({ status: 422, code: 'INVALID_STATUS', message: 'ยกเลิกได้เฉพาะคำขอที่รออนุมัติ' })
  }
  const updatedReq = { ...req, status: 'cancelled' }
  mockAssetRequests = mockAssetRequests.map((r) => (r.id === req.id ? updatedReq : r))
  return { data: updatedReq, message: 'ยกเลิกคำขอเรียบร้อยแล้ว' }
}
