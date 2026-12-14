import { useCallback, useEffect, useState } from 'react'
import { getCompanyCalendarEvents, getMyCalendarEvents } from '../../api/calendar.js'

const EMPTY = { events: [], upcoming: [], alertDays: null, isTeamLead: false }

/**
 * แถบ "เหตุการณ์ใกล้ถึง" และช่องตั้งค่า upcoming_alert_days ในแท็บกติกาบริษัท
 * พักไว้ก่อน (14 ธ.ค. 2569) จนกว่าจะทำระบบ notification · ตอนนี้มีเฉพาะอีเมลแจ้งการลงทะเบียน
 * API ยังส่ง meta.upcoming ตามเดิม เปลี่ยนเป็น true เพื่อเปิดใช้
 */
export const UPCOMING_ALERTS_ENABLED = false

/**
 * โหลดปฏิทินรวม (Feature 9) · ready = false ยังไม่เรียก API (เช่น ยังไม่รู้เดือน)
 * โหลดไม่สำเร็จจะคงค่าเดิม เพราะเป็นข้อมูลเสริมของหน้า ไม่ควรขัดการใช้งานหลัก
 */
function useEventsLoader(fetcher, params, ready) {
  const [state, setState] = useState(EMPTY)
  const [tick, setTick] = useState(0)
  const key = JSON.stringify(params)

  useEffect(() => {
    if (!ready) return undefined
    let cancelled = false
    fetcher(JSON.parse(key))
      .then((res) => {
        if (cancelled) return
        setState({
          events: Array.isArray(res?.data) ? res.data : [],
          upcoming: Array.isArray(res?.meta?.upcoming) ? res.meta.upcoming : [],
          alertDays: res?.meta?.upcoming_alert_days ?? null,
          isTeamLead: Boolean(res?.meta?.is_team_lead),
        })
      })
      .catch(() => {
        // คงข้อมูลเดิมไว้
      })
    return () => {
      cancelled = true
    }
  }, [fetcher, key, ready, tick])

  const reload = useCallback(() => setTick((n) => n + 1), [])
  return { ...state, reload }
}

/** หน้าลงเวลา: วันหยุดของตนเอง (หัวหน้าทีมได้ team_holiday เพิ่ม) · month 1–12 */
export function useMyCalendarEvents(year, month) {
  return useEventsLoader(getMyCalendarEvents, { year, month }, Boolean(year && month))
}

/** หน้าจัดการวันหยุด: วันเกิดและวันลาทั้งบริษัททั้งปี (ใช้ร่วมกันทั้งมุมมองเดือนและทั้งปี) และวันหยุดใกล้ถึงของปฏิทินที่เลือก */
export function useCompanyCalendarEvents(year, companyId, calendarId) {
  return useEventsLoader(
    getCompanyCalendarEvents,
    { year, scope: 'year', company_id: companyId, calendar_id: calendarId },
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
  if (e.is_team_lead) return t('calendarEvents.teamLeadOf', { team: e.team_name })
  return e.team_lead_name
    ? t('calendarEvents.teamWithLead', { team: e.team_name, lead: e.team_lead_name })
    : t('calendarEvents.teamOnly', { team: e.team_name })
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
