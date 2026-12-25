import { useCallback, useEffect, useState } from 'react'
import { getCompanyCalendarEvents, getMyCalendarEvents } from '../../api/calendar.js'
import { useAuth } from '../../contexts/authContextValue.js'

const EMPTY = { events: [], upcoming: [], alertDays: null, isTeamLead: false }

/**
 * แถบ "เหตุการณ์ใกล้ถึง" และช่องตั้งค่า upcoming_alert_days ในแท็บกติกาบริษัท
 * พักไว้ก่อน (14 ธ.ค. 2569) จนกว่าจะทำระบบ notification · ตอนนี้มีเฉพาะอีเมลแจ้งการลงทะเบียน
 * API ยังส่ง meta.upcoming ตามเดิม เปลี่ยนเป็น true เพื่อเปิดใช้
 */
export const UPCOMING_ALERTS_ENABLED = false

/**
 * cache ในหน่วยความจำของหน้า (ล้างเมื่อรีเฟรชเบราว์เซอร์) · key = ชื่อ API + พารามิเตอร์
 * เปิดเดือนหรือปีที่เคยโหลดแล้วแสดงข้อมูลเดิมทันที แล้วโหลดใหม่เบื้องหลังเพื่อให้ข้อมูลเป็นปัจจุบัน (stale-while-revalidate)
 * คำขอเดียวกันที่ยังไม่เสร็จใช้ Promise เดียวกัน ไม่ยิงซ้ำ
 */
const cache = new Map()
const inflight = new Map()
const CACHE_LIMIT = 24

function toState(res) {
  return {
    events: Array.isArray(res?.data) ? res.data : [],
    upcoming: Array.isArray(res?.meta?.upcoming) ? res.meta.upcoming : [],
    alertDays: res?.meta?.upcoming_alert_days ?? null,
    isTeamLead: Boolean(res?.meta?.is_team_lead),
  }
}

function load(name, fetcher, key) {
  const cacheKey = `${name}:${key}`
  if (inflight.has(cacheKey)) return inflight.get(cacheKey)
  // _who ใช้แยก cache เท่านั้น ไม่ส่งไป API
  const { _who, ...params } = JSON.parse(key)
  const promise = fetcher(params)
    .then((res) => {
      const state = toState(res)
      cache.delete(cacheKey)
      cache.set(cacheKey, state)
      // จำกัดขนาด ลบรายการที่เก่าที่สุดก่อน
      if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value)
      return state
    })
    .finally(() => inflight.delete(cacheKey))
  inflight.set(cacheKey, promise)
  return promise
}

/**
 * โหลดปฏิทินรวม (Feature 9) · ready = false ยังไม่เรียก API (เช่น ยังไม่รู้เดือน)
 * โหลดไม่สำเร็จจะคงค่าเดิม เพราะเป็นข้อมูลเสริมของหน้า ไม่ควรขัดการใช้งานหลัก
 */
function useEventsLoader(name, fetcher, params, ready) {
  // ผู้ใช้และ role อยู่ใน key เพื่อแยก cache ตามผู้ใช้ (logout แล้ว login บัญชีอื่นในแท็บเดิมต้องไม่เห็นข้อมูลของคนก่อน)
  const { user, role } = useAuth()
  const who = `${user?.id ?? ''}|${role ?? ''}`
  const key = JSON.stringify({ ...params, _who: who })
  const [loaded, setLoaded] = useState({ key: null, who: null, state: EMPTY })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!ready) return undefined
    let cancelled = false
    load(name, fetcher, key)
      .then((state) => {
        if (!cancelled) setLoaded({ key, who, state })
      })
      .catch(() => {
        // คงข้อมูลเดิมไว้
      })
    return () => {
      cancelled = true
    }
  }, [name, fetcher, key, who, ready, tick])

  const reload = useCallback(() => {
    for (const k of cache.keys()) if (k.startsWith(`${name}:`)) cache.delete(k)
    setTick((n) => n + 1)
  }, [name])

  // ข้อมูลของ key ปัจจุบันจาก cache แสดงได้ทันที ระหว่างรอผลใหม่ · ไม่มีใน cache ใช้ผลล่าสุดเฉพาะของผู้ใช้คนเดิม
  const cached = cache.get(`${name}:${key}`)
  const state = loaded.key === key ? loaded.state : (cached ?? (loaded.who === who ? loaded.state : EMPTY))
  return { ...state, reload }
}

/** หน้าลงเวลา: วันหยุดของตนเอง (หัวหน้าทีมได้ team_holiday เพิ่ม) · month 1–12 */
export function useMyCalendarEvents(year, month) {
  return useEventsLoader('mine', getMyCalendarEvents, { year, month }, Boolean(year && month))
}

/** หน้าจัดการวันหยุด: วันเกิดและวันลาทั้งบริษัททั้งปี (ใช้ร่วมกันทั้งมุมมองเดือนและทั้งปี) และวันหยุดใกล้ถึงของปฏิทินที่เลือก */
export function useCompanyCalendarEvents(year, companyId, calendarId) {
  return useEventsLoader(
    'company',
    getCompanyCalendarEvents,
    // calendar_id ใช้เฉพาะเหตุการณ์ใกล้ถึง ตอนพักแถบไว้จึงไม่ส่ง เพื่อไม่ให้โหลดข้อมูลทั้งปีซ้ำเมื่อปฏิทินโหลดเสร็จหรือสลับปฏิทิน
    { year, scope: 'year', company_id: companyId, calendar_id: UPCOMING_ALERTS_ENABLED ? calendarId : null },
    Boolean(year && companyId),
  )
}

/** icon (CalendarIcon) และป้ายชื่อ (i18n) ของแต่ละประเภทเหตุการณ์ */
export const EVENT_ICONS = { holiday: 'holiday', team_holiday: 'team', birthday: 'birthday', leave: 'leave' }
export const EVENT_LABEL_KEYS = {
  holiday: 'calendarEvents.holiday',
  team_holiday: 'calendarEvents.teamHoliday',
  birthday: 'calendarEvents.birthday',
  leave: 'calendarEvents.leave',
}

/** key ที่ไม่ซ้ำของเหตุการณ์ (วันลาใช้เลขใบลา เพราะคนเดียวลาครึ่งเช้าและครึ่งบ่ายในวันเดียวกันได้) */
export function eventKey(e) {
  return `${e.type}-${e.date}-${e.leave_request_id ?? e.employee_id ?? e.name}`
}

function teamText(e, t) {
  if (!e.team_name) return t('calendarEvents.noTeam')
  // ชื่อทีมที่ขึ้นต้นด้วย "ทีม" หรือ "Team" อยู่แล้ว ตัดออกก่อน เพราะข้อความเติมคำนี้ให้ (ไม่ให้เป็น "ทีม ทีม Design")
  const team = e.team_name.replace(/^(ทีม\s*|team\s+)/i, '') || e.team_name
  if (e.is_team_lead) return t('calendarEvents.teamLeadOf', { team })
  return e.team_lead_name
    ? t('calendarEvents.teamWithLead', { team, lead: e.team_lead_name })
    : t('calendarEvents.teamOnly', { team })
}

/** ช่วงเวลาและสถานะของวันลา เช่น "ลากิจ · ครึ่งเช้า · รออนุมัติ" */
export function leaveText(e, t) {
  const period = e.period === 'hourly' && e.start_time && e.end_time
    ? `${e.start_time}–${e.end_time}`
    : t(`calendarEvents.leavePeriod_${e.period}`)
  return [e.leave_type, period, t(`calendarEvents.leaveStatus_${e.status}`)].filter(Boolean).join(' · ')
}

/** รายละเอียดต่อท้ายชื่อ: สมาชิกที่หยุด (วันหยุดของทีม) ทีมและหัวหน้าทีม (วันเกิด) หรือประเภทลา ช่วงเวลา สถานะ และทีม (วันลา) */
export function eventDetail(e, t) {
  if (e.type === 'team_holiday') return t('calendarEvents.membersOff', { members: (e.members || []).join(', ') })
  if (e.type === 'birthday') return teamText(e, t)
  if (e.type === 'leave') return `${leaveText(e, t)} · ${teamText(e, t)}`
  return ''
}

/** จัดกลุ่มเหตุการณ์ตามวันที่ (YYYY-MM-DD) ใช้แสดงป้ายในช่องปฏิทิน */
export function groupEventsByDate(events) {
  const map = new Map()
  for (const e of events) {
    const list = map.get(e.date) || []
    list.push(e)
    map.set(e.date, list)
  }
  return map
}
