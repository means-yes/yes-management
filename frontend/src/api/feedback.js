import { api, ApiError } from './client.js'

// กระดานข้อเสนอแนะ (Feedback Board) · เชื่อม /api/v1/feedback พร้อม Dev Mock fallback

const USE_MOCK = import.meta.env.VITE_USE_DEV_MOCK === 'true'

export const FEEDBACK_CATEGORIES = ['bug', 'feature', 'ui', 'general']
export const FEEDBACK_STATUSES = ['open', 'in_progress', 'resolved', 'closed']

// ─── Dev Mock Store (ใช้เมื่อ VITE_USE_DEV_MOCK=true เท่านั้น) ────────────────

let nextMockPostId = 105
let nextMockReplyId = 505

let mockPosts = [
  {
    id: 101,
    category: 'general',
    status: 'open',
    is_pinned: true,
    title: 'ยินดีต้อนรับสู่กระดานข้อเสนอแนะ Yes Attendance',
    body: 'พนักงานทุกท่านสามารถแจ้งปัญหาการใช้งาน เสนอฟีเจอร์ใหม่ หรือแนะนำการปรับปรุงหน้าตาของระบบได้ที่นี่ ทีมผู้ดูแลระบบจะเข้ามาติดตามและอัปเดตสถานะให้อย่างต่อเนื่องครับ',
    author: { id: 1, full_name: 'ผู้ดูแลระบบกลาง', role: 'SA', company_name: 'บริษัท ตัวอย่าง หนึ่ง จำกัด' },
    replies_count: 2,
    created_at: '2026-12-10T09:00:00+07:00',
    updated_at: '2026-12-11T14:20:00+07:00',
  },
  {
    id: 102,
    category: 'bug',
    status: 'in_progress',
    is_pinned: false,
    title: 'ปุ่มลงเวลาออกบนมือถือแสดงช้าเมื่อเปลี่ยนเครือข่าย Wi-Fi',
    body: 'เวลาสลับจาก 5G มาเป็น Wi-Fi ออฟฟิศแล้วกดลงเวลาออก ระบบใช้เวลาโหลดประมาณ 5-8 วินาที อยากให้ช่วยตรวจสอบครับ',
    author: { id: 12, full_name: 'สมชาย ใจดี', role: 'EMP', company_name: 'บริษัท ตัวอย่าง หนึ่ง จำกัด' },
    replies_count: 1,
    created_at: '2026-12-14T10:35:00+07:00',
    updated_at: '2026-12-14T16:10:00+07:00',
  },
  {
    id: 103,
    category: 'feature',
    status: 'resolved',
    is_pinned: false,
    title: 'ขอเพิ่มตัวกรองแยกบริษัทในหน้าจัดการองค์กร',
    body: 'เวลาดูแลหลายบริษัทพร้อมกัน อยากให้มี dropdown เลือกกรองแยกบริษัทได้ในทุกแท็บของหน้า Organization ครับ',
    author: { id: 5, full_name: 'สุดา รักงาน', role: 'HR', company_name: 'บริษัท ตัวอย่าง สอง จำกัด' },
    replies_count: 1,
    created_at: '2026-12-12T13:15:00+07:00',
    updated_at: '2026-12-15T11:00:00+07:00',
  },
  {
    id: 104,
    category: 'ui',
    status: 'closed',
    is_pinned: false,
    title: 'ปรับขนาดตัวอักษรในตารางประวัติการลาบนแท็บเล็ต',
    body: 'บน iPad แนวตั้ง ตารางประวัติการลาค่อนข้างแน่น อยากให้ปรับระยะห่างให้อ่านง่ายขึ้นครับ',
    author: { id: 8, full_name: 'กิตติ พัฒนา', role: 'LEAD', company_name: 'บริษัท ตัวอย่าง หนึ่ง จำกัด' },
    replies_count: 0,
    created_at: '2026-12-08T15:40:00+07:00',
    updated_at: '2026-12-09T17:00:00+07:00',
  },
]

let mockReplies = {
  101: [
    {
      id: 501,
      feedback_id: 101,
      body: 'ขอบคุณครับ มีช่องทางแจ้งปัญหาในระบบเลยสะดวกมากครับ',
      author: { id: 12, full_name: 'สมชาย ใจดี', role: 'EMP', company_name: 'บริษัท ตัวอย่าง หนึ่ง จำกัด' },
      created_at: '2026-12-10T10:15:00+07:00',
    },
    {
      id: 502,
      feedback_id: 101,
      body: 'ยินดีครับ หากพบปัญหาหรือมีไอเดียเพิ่มเติมสามารถตั้งกระทู้ได้ตลอดเวลาเลยครับ',
      author: { id: 2, full_name: 'ผู้ดูแลระบบ', role: 'ADMIN', company_name: 'บริษัท ตัวอย่าง หนึ่ง จำกัด' },
      created_at: '2026-12-11T14:20:00+07:00',
    },
  ],
  102: [
    {
      id: 503,
      feedback_id: 102,
      body: 'รับเรื่องเรียบร้อยครับ ทีมกำลังตรวจสอบการดึงพิกัดและตรวจสอบเครือข่ายตอนสลับ Wi-Fi อยู่ครับ',
      author: { id: 2, full_name: 'ผู้ดูแลระบบ', role: 'ADMIN', company_name: 'บริษัท ตัวอย่าง หนึ่ง จำกัด' },
      created_at: '2026-12-14T16:10:00+07:00',
    },
  ],
  103: [
    {
      id: 504,
      feedback_id: 103,
      body: 'ดำเนินการเพิ่มตัวกรองแยกบริษัทครบทั้ง 4 แท็บในหน้า Organization เรียบร้อยแล้วครับ',
      author: { id: 1, full_name: 'ผู้ดูแลระบบกลาง', role: 'SA', company_name: 'บริษัท ตัวอย่าง หนึ่ง จำกัด' },
      created_at: '2026-12-15T11:00:00+07:00',
    },
  ],
}

function mockDelay(ms = 180) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function computeMockCounts(items) {
  const counts = { all: items.length, open: 0, in_progress: 0, resolved: 0, closed: 0 }
  for (const item of items) {
    if (counts[item.status] !== undefined) counts[item.status] += 1
  }
  return counts
}

function sortMockPosts(items) {
  return [...items].sort((a, b) => {
    if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  })
}

// ─── API Functions ────────────────────────────────────────────────────────────

export async function listFeedback({ q = '', category = '', status = '', page = 1, per_page = 10 } = {}) {
  if (USE_MOCK) {
    await mockDelay()
    const query = q.trim().toLowerCase()
    let base = mockPosts
    if (category) base = base.filter((p) => p.category === category)
    if (query) {
      base = base.filter(
        (p) =>
          p.title.toLowerCase().includes(query) ||
          p.body.toLowerCase().includes(query) ||
          (p.author?.full_name || p.author?.name || '').toLowerCase().includes(query),
      )
    }
    // unread: กระทู้ open ที่ยังไม่เปิดอ่าน ไม่ขึ้นกับตัวกรอง (ตรงกับ Backend · 21 ธ.ค. 2569)
    const counts = {
      ...computeMockCounts(base),
      unread: mockPosts.filter((p) => p.status === 'open' && p.is_read === false).length,
    }
    const filtered = status ? base.filter((p) => p.status === status) : base
    const sorted = sortMockPosts(filtered)
    const perPage = Math.min(Math.max(Number(per_page) || 10, 1), 50)
    const total = sorted.length
    const lastPage = Math.max(1, Math.ceil(total / perPage))
    const currentPage = Math.min(Math.max(Number(page) || 1, 1), lastPage)
    const start = (currentPage - 1) * perPage
    return {
      data: sorted.slice(start, start + perPage),
      meta: {
        current_page: currentPage,
        last_page: lastPage,
        per_page: perPage,
        total,
        counts,
      },
    }
  }

  const params = new URLSearchParams()
  if (q && q.trim()) params.set('q', q.trim())
  if (category) params.set('category', category)
  if (status) params.set('status', status)
  params.set('page', String(page))
  params.set('per_page', String(per_page))
  return api.get(`/v1/feedback?${params.toString()}`)
}

/** เปิดหน้าข้อเสนอแนะ = อ่านทุกกระทู้แล้ว ตัวเลขบนเมนูเป็น 0 (21 ธ.ค. 2569) */
export async function markFeedbackRead() {
  if (USE_MOCK) {
    mockPosts = mockPosts.map((p) => ({ ...p, is_read: true }))
    return { data: { unread: 0 } }
  }
  return api.post('/v1/feedback/read')
}

export async function createFeedback({ category, title, body }, currentUser = null) {
  if (USE_MOCK) {
    await mockDelay()
    const nowIso = new Date().toISOString()
    const post = {
      id: nextMockPostId++,
      category,
      status: 'open',
      is_pinned: false,
      title: title.trim(),
      body: body.trim(),
      author: {
        id: currentUser?.id ?? 99,
        full_name: currentUser?.full_name || currentUser?.name || 'ผู้ใช้งานทดสอบ',
        role: currentUser?.role || 'EMP',
        company_name: currentUser?.company_name || '',
      },
      is_owner: true,
      replies_count: 0,
      created_at: nowIso,
      updated_at: nowIso,
    }
    mockPosts = [post, ...mockPosts]
    mockReplies[post.id] = []
    return { data: post }
  }

  return api.post('/v1/feedback', {
    category,
    title: title.trim(),
    body: body.trim(),
  })
}

export async function getFeedbackDetail(id, { replies_page = 1, replies_per_page = 20 } = {}) {
  if (USE_MOCK) {
    await mockDelay()
    const post = mockPosts.find((p) => Number(p.id) === Number(id))
    if (!post) {
      throw new ApiError({ status: 404, code: 'NOT_FOUND', message: 'ไม่พบกระทู้ที่ต้องการ' })
    }
    const allReplies = mockReplies[post.id] || []
    const perPage = Math.min(Math.max(Number(replies_per_page) || 20, 1), 50)
    const total = allReplies.length
    const lastPage = Math.max(1, Math.ceil(total / perPage))
    const currentPage = Math.min(Math.max(Number(replies_page) || 1, 1), lastPage)
    const start = (currentPage - 1) * perPage
    return {
      data: post,
      replies: {
        data: allReplies.slice(start, start + perPage),
        meta: {
          current_page: currentPage,
          last_page: lastPage,
          per_page: perPage,
          total,
        },
      },
    }
  }

  const params = new URLSearchParams()
  params.set('replies_page', String(replies_page))
  params.set('replies_per_page', String(replies_per_page))
  return api.get(`/v1/feedback/${id}?${params.toString()}`)
}

export async function createFeedbackReply(feedbackId, { body }, currentUser = null) {
  if (USE_MOCK) {
    await mockDelay()
    const post = mockPosts.find((p) => Number(p.id) === Number(feedbackId))
    if (!post) {
      throw new ApiError({ status: 404, code: 'NOT_FOUND', message: 'ไม่พบกระทู้ที่ต้องการ' })
    }
    const isAdmin = ['SA', 'ADMIN', 'HR'].includes(currentUser?.role)
    if (post.status === 'closed' && !isAdmin) {
      throw new ApiError({
        status: 409,
        code: 'FEEDBACK_CLOSED',
        message: 'กระทู้นี้ปิดรับคำตอบแล้ว',
      })
    }
    const nowIso = new Date().toISOString()
    const reply = {
      id: nextMockReplyId++,
      feedback_id: post.id,
      body: body.trim(),
      author: {
        id: currentUser?.id ?? 99,
        full_name: currentUser?.full_name || currentUser?.name || 'ผู้ใช้งานทดสอบ',
        role: currentUser?.role || 'EMP',
        company_name: currentUser?.company_name || '',
      },
      is_owner: true,
      created_at: nowIso,
    }
    mockReplies[post.id] = [...(mockReplies[post.id] || []), reply]
    post.replies_count = mockReplies[post.id].length
    post.updated_at = nowIso
    return { data: reply }
  }

  return api.post(`/v1/feedback/${feedbackId}/replies`, { body: body.trim() })
}

export async function updateFeedback(id, payload) {
  if (USE_MOCK) {
    await mockDelay()
    const post = mockPosts.find((p) => Number(p.id) === Number(id))
    if (!post) {
      throw new ApiError({ status: 404, code: 'NOT_FOUND', message: 'ไม่พบกระทู้ที่ต้องการ' })
    }
    if (payload.status !== undefined) post.status = payload.status
    if (payload.is_pinned !== undefined) post.is_pinned = Boolean(payload.is_pinned)
    post.updated_at = new Date().toISOString()
    return { data: { ...post } }
  }

  return api.patch(`/v1/feedback/${id}`, payload)
}

export async function deleteFeedback(id) {
  if (USE_MOCK) {
    await mockDelay()
    mockPosts = mockPosts.filter((p) => Number(p.id) !== Number(id))
    delete mockReplies[id]
    return null
  }

  return api.delete(`/v1/feedback/${id}`)
}

export async function deleteFeedbackReply(replyId) {
  if (USE_MOCK) {
    await mockDelay()
    for (const postId of Object.keys(mockReplies)) {
      const before = mockReplies[postId].length
      mockReplies[postId] = mockReplies[postId].filter((r) => Number(r.id) !== Number(replyId))
      if (mockReplies[postId].length !== before) {
        const post = mockPosts.find((p) => Number(p.id) === Number(postId))
        if (post) post.replies_count = mockReplies[postId].length
      }
    }
    return null
  }

  return api.delete(`/v1/feedback/replies/${replyId}`)
}

/** แปลง ApiError ตามรหัส error.code (ADR-0004) */
export function toFeedbackError(err, t) {
  const code = err?.code || 'UNKNOWN_ERROR'
  const key = `feedback.errors.${code}`
  const translated = typeof t === 'function' ? t(key) : key
  return {
    code,
    message: translated !== key ? translated : err?.message || t?.('common.errorGeneric') || 'เกิดข้อผิดพลาด',
    errors: err?.errors || {},
  }
}
