import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import CalendarIcon from './CalendarIcon.jsx'
import { EVENT_ICONS, EVENT_LABEL_KEYS, eventDetail, eventKey, UPCOMING_ALERTS_ENABLED } from './useCalendarEvents.js'
import './calendar-events.css'

/**
 * แถบแจ้งเตือนเหตุการณ์ใกล้ถึง (Feature 9 · ปฏิทินรวม) ใช้ร่วมกันทุกหน้าที่มีปฏิทิน
 * alertDays = SYSTEM_SETTING.upcoming_alert_days · ไม่มีเหตุการณ์ หรือบริษัทยังไม่ตั้งค่า (null) จะไม่แสดงแถบ
 * พักไว้ก่อนด้วย UPCOMING_ALERTS_ENABLED จนกว่าจะทำระบบ notification
 */
export default function UpcomingEventsBanner({ upcoming = [], alertDays = null }) {
  const { t } = useLang()
  if (!UPCOMING_ALERTS_ENABLED || alertDays === null || upcoming.length === 0) return null

  function whenLabel(days) {
    if (days === 0) return t('calendarEvents.today')
    if (days === 1) return t('calendarEvents.tomorrow')
    return t('calendarEvents.inDays', { days })
  }

  return (
    <section className="cal-upcoming" role="status" aria-label={t('calendarEvents.upcomingTitle', { days: alertDays })}>
      <strong className="cal-upcoming__title">{t('calendarEvents.upcomingTitle', { days: alertDays })}</strong>
      <ul className="cal-upcoming__list">
        {upcoming.map((e) => {
          const detail = eventDetail(e, t)
          return (
            <li key={eventKey(e)} className="cal-upcoming__item">
              <span className={`cal-event-chip cal-event-chip--${e.type}`}>
                <CalendarIcon type={EVENT_ICONS[e.type]} />
                {t(EVENT_LABEL_KEYS[e.type])}
              </span>
              <span className="cal-upcoming__name">{e.name}</span>
              {detail && <span className="cal-upcoming__detail">{detail}</span>}
              <span className="cal-upcoming__when">
                {whenLabel(e.days_until)} · {formatDate(e.date)}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
