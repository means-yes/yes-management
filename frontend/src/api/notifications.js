import { isDevMockEnabled } from './auth.js'
import { api, ApiError } from './client.js'

/**
 * การแจ้งเตือน (Feature 11 · ADR-0008)
 * - ประวัติและกติกา: Super admin ทุกบริษัท · Admin และ HR เฉพาะบริษัทตน
 * - การเชื่อมต่อ Slack: Super admin เท่านั้น · Backend ไม่ส่ง token กลับ ส่งเฉพาะ has_token
 */

export const NOTIFICATION_EVENTS = [
  'check_in_reminder',
  'pending_approval',
  'request_result',
  'approval_deadline',
  'pre_probation_due',
  'probation_due',
  'internship_due',
  'birthday',
]
export const NOTIFICATION_CHANNELS = ['email', 'slack']
export const NOTIFICATION_STATUSES = ['queued', 'sent', 'failed']

/** ส่งเหตุการณ์นี้ทาง Slack ได้หรือไม่ · เรื่องส่วนตัวไม่ส่งเข้าช่องของบริษัท (บังคับที่ Backend ด้วย) */
export function canUseSlack(slack, rule) {
  if (!slack?.enabled || !slack.has_token) return false
  return slack.target === 'group' ? Boolean(slack.destination_id) && !rule.personal : true
}

// ================= Dev mock (in-memory · ข้อมูลสมมติ) =================
const APPROVER_ROLES = ['SA', 'ADMIN', 'HR']

function mockRule(event, roles, selectable, lead, personal = false) {
  return { event, enabled: true, channels: ['email'], recipient_roles: roles, selectable_roles: selectable, excluded_user_ids: [], personal, lead }
}

const mockRecipients = [
  ['SA', 'ผู้บริหาร ทดสอบ', 'ceo@example.com'],
  ['HR', 'ฝ่ายบุคคล ทดสอบ', 'hr@example.com'],
  ['LEAD', 'หัวหน้าทีม ทดสอบ', 'lead@example.com'],
  ['EMP', 'สมมติ ทดสอบ', 'employee@example.com'],
].map(([role, name, email], index) => ({
  id: index + 1, name, employee_code: `YES50${index + 1}`, email, company_name: 'บริษัท ตัวอย่าง หนึ่ง', roles: [role],
}))

const mockSettings = {
  company: { id: 1, name: 'บริษัท ตัวอย่าง หนึ่ง' },
  rules: [
    mockRule('check_in_reminder', [], [], { value: 10, unit: 'minutes', editable: false }, true),
    mockRule('pending_approval', [...APPROVER_ROLES, 'LEAD'], [...APPROVER_ROLES, 'LEAD'], null),
    mockRule('request_result', [], [], null, true),
    mockRule('approval_deadline', [...APPROVER_ROLES, 'LEAD'], [...APPROVER_ROLES, 'LEAD'],{ value: 3, unit: 'days', editable: false }),
    mockRule('pre_probation_due', ['HR'], APPROVER_ROLES, { value: 5, unit: 'days', editable: false }),
    mockRule('probation_due', ['HR'], APPROVER_ROLES, { value: 20, unit: 'days', editable: false }),
    mockRule('internship_due', ['HR'], APPROVER_ROLES, { value: 20, unit: 'days', editable: false }),
    mockRule('birthday', ['HR', 'SA'], APPROVER_ROLES, { value: 2, unit: 'days', editable: true }),
  ],
  slack: { enabled: false, target: 'group', destination_id: null, has_token: false },
}

const mockLogs = [
  {
    id: 2, event: 'pending_approval', channel: 'email', subject: 'มีใบลารอพิจารณา', status: 'sent', error: null,
    recipient: { name: 'ฝ่ายบุคคล ทดสอบ', email: 'hr@example.com' }, company: mockSettings.company,
    created_at: '2027-03-01T10:00:00+07:00', sent_at: '2027-03-01T10:00:05+07:00',
  },
  {
    id: 1, event: 'birthday', channel: 'slack', subject: 'วันเกิดพนักงาน', status: 'failed', error: 'not_in_channel',
    recipient: null, company: mockSettings.company, created_at: '2027-03-01T08:10:00+07:00', sent_at: null,
  },
]

const mockDetails = {
  2: [
    { key: 'employee', value: 'YES501 นายสมมติ ทดสอบ' },
    { key: 'leave_type', value: 'ลาพักร้อน' },
    { key: 'start_date', value: '2027-03-02' },
    { key: 'end_date', value: '2027-03-02' },
    { key: 'period', value: 'full' },
    { key: 'request_status', value: 'pending' },
  ],
  1: [
    { key: 'employee', value: 'YES501 นายสมมติ ทดสอบ' },
    { key: 'birthday', value: '03/03' },
  ],
}

const mockSnapshot =() => JSON.parse(JSON.stringify(mockSettings))

// ================= API =================

export async function listNotifications(filters = {}) {
  if (isDevMockEnabled) {
    const data = mockLogs.filter((row) => ['event', 'channel', 'status'].every((key) => !filters[key] || row[key] === filters[key]))
    return { data, meta: { current_page: 1, last_page: 1, per_page: 25, total: data.length } }
  }
  const params = new URLSearchParams()
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== '' && value !== null && value !== undefined) params.set(key, value)
  })
  return api.get(`/v1/notifications?${params.toString()}`)
}

/** รายละเอียด 1 รายการ · details = ข้อมูลปัจจุบันของเรื่องที่แจ้ง [{ key, value }] (ว่าง = ไม่มีเรื่องอ้างอิงหรือถูกลบแล้ว) */
export async function getNotification(id) {
  if (isDevMockEnabled) {
    return { data: { ...mockLogs.find((row) => row.id === id), details: mockDetails[id] ?? [] } }
  }
  return api.get(`/v1/notifications/${Number(id)}`)
}

export async function getNotificationSettings(companyId) {
  if (isDevMockEnabled) return { data: mockSnapshot() }
  return api.get(`/v1/notification-settings/${Number(companyId)}`)
}

/** บัญชีที่รับแจ้งเตือนของบริษัทได้ [{ id, name, employee_code, email, company_name, roles }] · roles มี LEAD เมื่อเป็นหัวหน้าทีม */
export async function getNotificationRecipients(companyId) {
  if (isDevMockEnabled) return { data: mockRecipients }
  return api.get(`/v1/notification-settings/${Number(companyId)}/recipients`)
}

/** excluded_user_ids = ผู้ที่ไม่ส่งเรื่องนี้ให้ · ไม่ส่งช่องนี้ = คงค่าเดิม */
export async function updateNotificationRule(companyId, event, payload) {
  if (isDevMockEnabled) {
    const { lead_time: leadTime, ...fields } = payload
    const rule = mockSettings.rules.find((item) => item.event === event)
    Object.assign(rule, fields)
    if (leadTime !== undefined) rule.lead.value = leadTime
    return { data: mockSnapshot() }
  }
  return api.put(`/v1/notification-settings/${Number(companyId)}/${event}`, payload)
}

export async function updateSlackChannel(companyId, payload) {
  if (isDevMockEnabled) {
    const { access_token: token, remove_token: removeToken, ...fields } = payload
    Object.assign(mockSettings.slack, fields)
    if (token) mockSettings.slack.has_token = true
    if (removeToken) mockSettings.slack.has_token = false
    return { data: mockSnapshot() }
  }
  return api.put(`/v1/notification-channels/${Number(companyId)}/slack`, payload)
}

export async function testSlackChannel(companyId) {
  if (isDevMockEnabled) {
    if (!mockSettings.slack.has_token) {
      throw new ApiError({ status: 422, code: 'SLACK_NOT_CONFIGURED', message: 'กรุณาบันทึกการเชื่อมต่อ Slack ให้ครบก่อนทดสอบส่ง' })
    }
    return { message: '' }
  }
  return api.post(`/v1/notification-channels/${Number(companyId)}/slack/test`)
}
