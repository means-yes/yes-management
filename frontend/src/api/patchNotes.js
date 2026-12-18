import { api, ApiError } from './client.js'

// อัปเดตระบบ (Feature 16 · Patch Notes) · เชื่อม /api/v1/patch-notes พร้อม Dev Mock fallback
// scope: personal = อัปเดตส่วนตัว (ทุก role) · all = ส่วนตัว + ผู้ดูแล (SA, Admin, HR · Backend ตรวจสิทธิ์)

const USE_MOCK = import.meta.env.VITE_USE_DEV_MOCK === 'true'

export const PATCH_NOTE_AUDIENCES = ['personal', 'admin']
export const PATCH_NOTE_TYPES = ['feature', 'improvement', 'fix']
// ตรงกับ PatchNote::MENUS ฝั่ง Backend (อิงเลข Feature)
export const PATCH_NOTE_MENUS = [
  'general',
  'accounts',
  'organization',
  'employees',
  'attendance',
  'leave',
  'leave_quota',
  'approvals',
  'probation',
  'holidays',
  'assets',
  'notifications',
  'dashboard',
  'reports',
  'settings',
  'feedback',
  'patch_notes',
]

// role ที่เห็นอัปเดตของผู้ดูแล / role ที่เพิ่ม แก้ ลบได้ (ตรงกับ PatchNote::STAFF_ROLES / MANAGER_ROLES)
export const PATCH_NOTE_STAFF_ROLES = ['SA', 'ADMIN', 'HR']
export const PATCH_NOTE_MANAGER_ROLES = ['SA']

// ─── Dev Mock Store (ใช้เมื่อ VITE_USE_DEV_MOCK=true เท่านั้น) ────────────────

let nextMockId = 4
let mockNotes = [
  {
    id: 3,
    audience: 'admin',
    type: 'feature',
    menu: 'organization',
    title: 'อีเมลบริษัทและฟอร์มแบบ pop up ในหน้าองค์กร',
    body: 'เพิ่มช่องอีเมลบริษัท\nฟอร์มเพิ่มและแก้ไขเปิดเป็น pop up',
    published_at: '2026-12-18T14:50:00+07:00',
  },
  {
    id: 2,
    audience: 'personal',
    type: 'feature',
    menu: 'patch_notes',
    title: 'หน้าอัปเดตระบบ',
    body: 'เพิ่มเมนูอัปเดตระบบ\nตัวเลขบนเมนูบอกจำนวนอัปเดตที่ยังไม่ได้เปิดดู',
    published_at: '2026-12-18T15:30:00+07:00',
  },
  {
    id: 1,
    audience: 'personal',
    type: 'feature',
    menu: 'feedback',
    title: 'กระดานข้อเสนอแนะ',
    body: 'เพิ่มเมนูกระดานข้อเสนอแนะ',
    published_at: '2026-12-17T13:36:00+07:00',
  },
]
const mockReadIds = new Set()

function mockDelay(ms = 150) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function splitItems(body) {
  return String(body || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim())
    .filter(Boolean)
}

function presentMock(note) {
  const publishedMs = new Date(note.published_at).getTime()
  return {
    ...note,
    items: splitItems(note.body),
    is_scheduled: publishedMs > Date.now(),
    is_read: mockReadIds.has(note.id),
    is_seeded: false,
  }
}

function mockVisible(scope) {
  const now = Date.now()
  return mockNotes.filter(
    (n) => (scope === 'all' || n.audience === 'personal') && new Date(n.published_at).getTime() <= now,
  )
}

function mockUnread(role) {
  const isStaff = PATCH_NOTE_STAFF_ROLES.includes(role)
  return {
    personal: mockVisible('personal').filter((n) => !mockReadIds.has(n.id)).length,
    all: isStaff ? mockVisible('all').filter((n) => !mockReadIds.has(n.id)).length : null,
  }
}

function mockForbidden() {
  return new ApiError({ status: 403, code: 'FORBIDDEN', message: 'ท่านไม่มีสิทธิ์ดำเนินการกับรายการนี้' })
}

// ─── API Functions ────────────────────────────────────────────────────────────

export async function listPatchNotes(
  { scope = 'personal', audience = '', type = '', menu = '', page = 1, per_page = 20 } = {},
  role = null,
) {
  if (USE_MOCK) {
    await mockDelay()
    if (scope === 'all' && !PATCH_NOTE_STAFF_ROLES.includes(role)) throw mockForbidden()
    const isManager = PATCH_NOTE_MANAGER_ROLES.includes(role)
    const now = Date.now()
    let base = mockNotes.filter(
      (n) =>
        (scope === 'all' || n.audience === 'personal') &&
        (isManager && scope === 'all' ? true : new Date(n.published_at).getTime() <= now),
    )
    if (audience) base = base.filter((n) => n.audience === audience)
    if (menu) base = base.filter((n) => n.menu === menu)
    const counts = { all: base.length, feature: 0, improvement: 0, fix: 0 }
    base.forEach((n) => {
      counts[n.type] += 1
    })
    const filtered = (type ? base.filter((n) => n.type === type) : base).sort(
      (a, b) => new Date(b.published_at).getTime() - new Date(a.published_at).getTime() || b.id - a.id,
    )
    const perPage = Math.min(Math.max(Number(per_page) || 20, 1), 50)
    const total = filtered.length
    const lastPage = Math.max(1, Math.ceil(total / perPage))
    const currentPage = Math.min(Math.max(Number(page) || 1, 1), lastPage)
    const start = (currentPage - 1) * perPage
    const unread = mockUnread(role)
    return {
      data: filtered.slice(start, start + perPage).map(presentMock),
      meta: {
        current_page: currentPage,
        last_page: lastPage,
        per_page: perPage,
        total,
        counts,
        unread: scope === 'all' ? unread.all : unread.personal,
        can_manage: isManager,
      },
    }
  }

  const params = new URLSearchParams()
  params.set('scope', scope)
  if (audience) params.set('audience', audience)
  if (type) params.set('type', type)
  if (menu) params.set('menu', menu)
  params.set('page', String(page))
  params.set('per_page', String(per_page))
  return api.get(`/v1/patch-notes?${params.toString()}`)
}

/** { data: { personal, all } } · all เป็น null สำหรับ role ที่ไม่เห็นอัปเดตของผู้ดูแล */
export async function getPatchNoteUnreadCount(role = null) {
  if (USE_MOCK) {
    await mockDelay(60)
    return { data: mockUnread(role) }
  }
  return api.get('/v1/patch-notes/unread-count')
}

/** ทำเครื่องหมายว่าอ่านแล้วทุกรายการที่เผยแพร่แล้วในขอบเขตที่เปิดดู · คืนตัวเลขล่าสุดแบบเดียวกับ unread-count */
export async function markPatchNotesRead(scope = 'personal', role = null) {
  if (USE_MOCK) {
    await mockDelay(60)
    if (scope === 'all' && !PATCH_NOTE_STAFF_ROLES.includes(role)) throw mockForbidden()
    mockVisible(scope).forEach((n) => mockReadIds.add(n.id))
    return { data: mockUnread(role) }
  }
  return api.post('/v1/patch-notes/read', { scope })
}

function toPayload(form) {
  return {
    audience: form.audience,
    type: form.type,
    menu: form.menu,
    title: String(form.title || '').trim(),
    body: String(form.body || '').trim(),
    // datetime-local (YYYY-MM-DDTHH:mm) ตีความเป็นเวลา Asia/Bangkok ที่ Backend · ว่าง = เผยแพร่ทันที
    published_at: form.published_at || null,
  }
}

export async function createPatchNote(form) {
  const payload = toPayload(form)
  if (USE_MOCK) {
    await mockDelay()
    const note = {
      id: nextMockId++,
      ...payload,
      published_at: payload.published_at ? `${payload.published_at}:00+07:00` : new Date().toISOString(),
    }
    mockNotes = [note, ...mockNotes]
    return { data: presentMock(note) }
  }
  return api.post('/v1/patch-notes', payload)
}

export async function updatePatchNote(id, form) {
  const payload = toPayload(form)
  if (USE_MOCK) {
    await mockDelay()
    const note = mockNotes.find((n) => Number(n.id) === Number(id))
    if (!note) {
      throw new ApiError({ status: 404, code: 'PATCH_NOTE_NOT_FOUND', message: 'ไม่พบรายการอัปเดตที่ต้องการ' })
    }
    Object.assign(note, payload, {
      published_at: payload.published_at ? `${payload.published_at}:00+07:00` : note.published_at,
    })
    return { data: presentMock(note) }
  }
  return api.put(`/v1/patch-notes/${id}`, payload)
}

export async function deletePatchNote(id) {
  if (USE_MOCK) {
    await mockDelay()
    mockNotes = mockNotes.filter((n) => Number(n.id) !== Number(id))
    mockReadIds.delete(Number(id))
    return null
  }
  return api.delete(`/v1/patch-notes/${id}`)
}

/** แปลง ApiError ตามรหัส error.code (ADR-0004) */
export function toPatchNoteError(err, t) {
  const code = err?.code || 'UNKNOWN_ERROR'
  const key = `patchNotes.errors.${code}`
  const translated = typeof t === 'function' ? t(key) : key
  return {
    code,
    message: translated !== key ? translated : err?.message || t?.('common.errorGeneric') || 'เกิดข้อผิดพลาด',
    errors: err?.errors || {},
  }
}
