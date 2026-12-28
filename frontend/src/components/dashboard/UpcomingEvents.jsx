import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { EmployeeAvatar, InternTag, StatusBadge } from '../common/index.js'
import '../../pages/admin/dashboard.css'

// ป้ายจำนวนวันของเหตุการณ์ใกล้ถึง: วันนี้ = แดง · ไม่เกิน 3 วัน = ส้ม · นอกนั้น = น้ำเงิน
const UPCOMING_SOON_DAYS = 3

const TYPE_LABEL_KEYS = {
  holiday: 'dashboard.upcomingHoliday',
  birthday: 'dashboard.upcomingBirthday',
  leave: 'calendarEvents.leave',
}

function UpcomingIcon({ type, size }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {type === 'birthday' && (
        <>
          <path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8" />
          <path d="M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1" />
          <path d="M2 21h20M7 8v3M12 8v3M17 8v3M7 4h.01M12 4h.01M17 4h.01" />
        </>
      )}
      {type === 'leave' && (
        <>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
        </>
      )}
      {type === 'holiday' && (
        <>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </>
      )}
    </svg>
  )
}

/**
 * เหตุการณ์ใกล้ถึงแถวเดียว เลื่อนซ้ายขวาด้วยลูกศรด้านข้างหรือปัดบนมือถือ (ผู้ใช้สั่ง 23 ธ.ค. 2569)
 * ลูกศรแสดงเฉพาะด้านที่ยังมีรายการเหลือ · รายการพอดีจอไม่มีลูกศรและไม่เว้นที่ไว้
 */
function UpcomingCarousel({ items }) {
  const { t, lang } = useLang()
  const trackRef = useRef(null)
  const [canPrev, setCanPrev] = useState(false)
  const [canNext, setCanNext] = useState(false)

  useEffect(() => {
    const track = trackRef.current
    if (!track) return undefined
    const update = () => {
      // เผื่อ 2px สำหรับเศษพิกเซลจากการย่อขยายหน้าจอ
      setCanPrev(track.scrollLeft > 2)
      setCanNext(track.scrollLeft + track.clientWidth < track.scrollWidth - 2)
    }
    update()
    track.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(track)
    return () => {
      track.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [items])

  const move = (direction) => trackRef.current?.scrollBy({ left: direction * trackRef.current.clientWidth })

  const renderArrow = (direction, visible) => {
    if (!canPrev && !canNext) return null
    const label = t(direction < 0 ? 'common.previous' : 'common.next')
    return (
      <button
        type="button"
        className={`btn btn-secondary btn-sm dash-upcoming__arrow${visible ? '' : ' dash-upcoming__arrow--hidden'}`}
        aria-label={label}
        title={label}
        onClick={() => move(direction)}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={direction < 0 ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'} />
        </svg>
      </button>
    )
  }

  return (
    <div className="dash-upcoming__body">
      {renderArrow(-1, canPrev)}
      <ul className="dash-upcoming__list" ref={trackRef}>
        {items.map((ev, idx) => (
          <li key={`${ev.type}-${ev.date}-${idx}`} className="dash-action-item">
            <div className="dash-action-item__top">
              <span className={`dash-upcoming__type dash-upcoming__type--${ev.type}`}>
                <UpcomingIcon type={ev.type} size={20} />
                {t(TYPE_LABEL_KEYS[ev.type])}
              </span>
              <StatusBadge
                variant={ev.in_days === 0 ? 'danger' : ev.in_days <= UPCOMING_SOON_DAYS ? 'warning' : 'info'}
                label={
                  ev.in_days === 0
                    ? t('dashboard.upcomingToday')
                    : t('dashboard.upcomingInDays', { count: ev.in_days })
                }
              />
            </div>
            <div>
              <div className="dash-upcoming__title">
                {ev.employee_id && <EmployeeAvatar employeeId={ev.employee_id} name={ev.title} size="sm" />}
                {ev.title}
                {ev.employee_id && <InternTag employeeId={ev.employee_id} />}
              </div>
              <div className="dash-muted">{ev.subtitle ?? (lang === 'th' ? ev.date_label : formatDate(ev.date))}</div>
            </div>
          </li>
        ))}
      </ul>
      {renderArrow(1, canNext)}
    </div>
  )
}

/**
 * แถบ "เหตุการณ์ใกล้ถึง" ใช้ร่วมกันใน Dashboard ผู้ดูแลและหน้าแรกส่วนตัว · ไม่มีรายการไม่แสดง
 * items: { type: holiday | birthday | leave, title, date, date_label, in_days, employee_id?, subtitle? }
 */
export default function UpcomingEvents({ items }) {
  const { t } = useLang()
  if (!items || items.length === 0) return null

  return (
    <section className="dash-action-banner dash-upcoming" aria-label={t('dashboard.upcomingTitle')}>
      <div className="dash-action-banner__head">
        <div className="dash-action-banner__head-left">
          <span className="dash-action-banner__icon" aria-hidden="true">
            <UpcomingIcon type="holiday" size={18} />
          </span>
          <h2 className="dash-action-banner__title">{t('dashboard.upcomingTitle')}</h2>
        </div>
      </div>
      <UpcomingCarousel items={items} />
    </section>
  )
}
