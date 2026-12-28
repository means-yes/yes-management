import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { listAdminAttendance } from '../../api/attendance.js'
import { getAdminDashboard, mapDashboardError } from '../../api/dashboard.js'
import { DataTable, DateInput, EmployeeAvatar, ErrorMessage, InternTag, LoadingState, StatusBadge, SelectDropdown } from '../../components/common/index.js'
import { ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useAutoRefresh from '../../hooks/useAutoRefresh.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { matchesEmployeeSearch } from '../../utils/employeeName.js'
import { formatDate } from '../attendanceFormat.js'
import './dashboard.css'

const PERIOD_OPTIONS = [1, 3, 6, 9, 12]
// กราฟที่มีจุดมากกว่านี้ (รายวัน) แสดงป้ายบางจุดเพื่อไม่ให้ตัวอักษรซ้อนกัน
const CHART_MAX_FULL_LABELS = 12
const CHART_THIN_LABELS = 8
// ความกว้างต่อ 1 ป้าย (px) จอแคบจึงแสดงป้ายน้อยลง
const CHART_LABEL_WIDTH = 44
const PAGE_SIZE = 5
// เฝ้าระวังการสายแสดงหน้าละ 3 คน เพื่อไม่ให้รายการยาวดันส่วนด้านล่าง (ผู้ใช้สั่ง 23 ธ.ค. 2569)
const WATCHLIST_PAGE_SIZE = 3
// ช่วงของสรุปอันดับการเข้างาน ตรงกับคีย์ data.attendance_ranking ของ Backend (DashboardData::attendanceRanking)
const RANKING_PERIODS = [
  { id: 'day', labelKey: 'dashboard.rankingDay' },
  { id: 'week', labelKey: 'dashboard.rankingWeek' },
  { id: 'month', labelKey: 'dashboard.rankingMonth' },
]

// สีวงของแท่นอันดับ 1–3 (ทอง เงิน ส้ม)
const RANKING_MEDALS = ['gold', 'silver', 'bronze']
// สีป้ายช่วงเวลาและจำนวนครั้งของการ์ดอันดับ: ห้ามใช้เขียว เหลือง หรือเทา เพราะซ้ำกับกรอบทองและเงิน (ผู้ใช้สั่ง 18 ธ.ค. 2569)
const RANKING_EARLY_VARIANT = 'info'
const RANKING_LATE_VARIANT = 'danger'

// เห็น 6 อันดับแรกพร้อมกัน = แท่น 3 + รายการ 3 แถว ที่เหลือเลื่อนดู · ต้องตรงกับความสูงของ .dash-ranking-list
const RANKING_VISIBLE_ROWS = 3

/** แท่น 3 อันดับแรก: อันดับ 2 ซ้าย · อันดับ 1 กลาง · อันดับ 3 ขวา (จัดตำแหน่งด้วย CSS order) */
function RankingPodium({ items, isDaily, onSelectEmployee, t }) {
  return (
    <ol className="dash-podium">
      {items.slice(0, RANKING_MEDALS.length).map((item, idx) => (
        <li key={item.employee_id || idx} className={`dash-podium__item dash-podium__item--${RANKING_MEDALS[idx]}`}>
          <button
            type="button"
            className="dash-ranking-person-btn dash-ranking-person-btn--podium"
            onClick={() => onSelectEmployee?.(item)}
            aria-label={t('dashboard.rankingViewHistoryAria', { name: item.full_name })}
          >
            <div className="dash-podium__avatar">
              <EmployeeAvatar employeeId={item.employee_id} name={item.full_name} size="fill" />
              <span className="dash-podium__rank" aria-label={t('dashboard.rankingRankLabel', { rank: idx + 1 })}>
                {idx + 1}
              </span>
            </div>
            <span className="dash-podium__name">{item.full_name}</span>
          </button>
          {item.is_intern && <span className="intern-tag">{t('common.internLabel')}</span>}
          {!isDaily && (
            <span className="dash-podium__value">{t('dashboard.rankingTimesCount', { count: item.count ?? 0 })}</span>
          )}
          <span className={isDaily ? 'dash-podium__value' : 'dash-podium__sub'}>
            {!isDaily && `${t('dashboard.rankingAvgCheckInLabel')} `}
            {t('dashboard.rankingCheckInAt', { time: (isDaily && item.check_in_at) || item.avg_check_in || '-' })}
          </span>
        </li>
      ))}
    </ol>
  )
}

/**
 * รายการอันดับการเข้างาน 1 การ์ด (มาเช้าหรือมาสาย): แท่น 3 อันดับแรก และรายการอันดับ 4–10 ที่เลื่อนดูได้
 * เวลาเข้างานแสดงเด่นด้านขวาของแต่ละคน: รายวัน = เวลา check in ของวันนั้น · รายสัปดาห์/รายเดือน = เวลาเข้าเฉลี่ย พร้อมจำนวนครั้ง
 */
function RankingList({ items, variant, isDaily, label, onSelectEmployee, t }) {
  if (!items?.length) {
    return <p className="dash-muted">{t('dashboard.rankingEmpty')}</p>
  }

  return (
    <>
      <RankingPodium items={items} isDaily={isDaily} onSelectEmployee={onSelectEmployee} t={t} />
      {items.length > RANKING_MEDALS.length && (
        <RankingRows
          items={items.slice(RANKING_MEDALS.length)}
          variant={variant}
          isDaily={isDaily}
          label={label}
          onSelectEmployee={onSelectEmployee}
          t={t}
        />
      )}
    </>
  )
}

function RankingRows({ items, variant, isDaily, label, onSelectEmployee, t }) {
  return (
    <ol
      className="dash-ranking-list"
      aria-label={label}
      tabIndex={items.length > RANKING_VISIBLE_ROWS ? 0 : undefined}
    >
      {items.map((item, idx) => {
        const rank = RANKING_MEDALS.length + idx + 1
        const time = (isDaily ? item.check_in_at : item.avg_check_in) || item.avg_check_in || '-'
        return (
          <li
            key={item.employee_id || `${item.employee_code}-${idx}`}
            className="dash-ranking-row"
          >
            <div className="dash-ranking-row__left">
              <span className="dash-ranking-rank" aria-label={t('dashboard.rankingRankLabel', { rank })}>
                {rank}
              </span>
              <button
                type="button"
                className="dash-ranking-person-btn dash-ranking-person-btn--row"
                onClick={() => onSelectEmployee?.(item)}
                aria-label={t('dashboard.rankingViewHistoryAria', { name: item.full_name })}
              >
                <span className="dash-ranking-avatar">
                  <EmployeeAvatar employeeId={item.employee_id} name={item.full_name} size="fill" />
                </span>
                <div className="dash-ranking-row__meta">
                  <span className="dash-ranking-row__name">{item.full_name}</span>
                  {item.is_intern && <span className="intern-tag">{t('common.internLabel')}</span>}
                  <span className="dash-ranking-row__sub">
                    {[item.employee_code, item.company_name, item.team_name].filter(Boolean).join(' · ')}
                  </span>
                </div>
              </button>
            </div>
            <div className="dash-ranking-row__right">
              <div className="dash-ranking-time">
                <span className="dash-ranking-time__label">
                  {t(isDaily ? 'dashboard.rankingCheckInLabel' : 'dashboard.rankingAvgCheckInLabel')}
                </span>
                <span className="dash-ranking-time__value">
                  {t('dashboard.rankingCheckInAt', { time })}
                </span>
              </div>
              {!isDaily && (
                <StatusBadge
                  variant={variant}
                  label={t('dashboard.rankingTimesCount', { count: item.count ?? 0 })}
                  showDot={false}
                />
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/**
 * ภาพรวมการสายของพนักงาน 1 คนในหน้าต่างตรวจสอบ: ยอดสายสะสมทั้งปี ขาดครึ่งเช้าที่แปลงจากสาย และจำนวนครั้งที่เหลือก่อนถูกนับเพิ่ม
 * เกณฑ์ใช้ late_count_limit ของบริษัทพนักงานที่ Backend ส่งมา (fallbackLimit ใช้เมื่อไม่มีค่า)
 */
function LateOverview({ item, fallbackLimit, t }) {
  const limit = item.late_count_limit || fallbackLimit
  const converted = item.converted_absences ?? Math.floor(item.late_count / limit)
  const remainder = item.remainder ?? item.late_count % limit
  const exempted = (item.records || []).filter((rec) => rec.is_exempted).length

  return (
    <div className="dash-late-overview">
      <div className="dash-late-overview__stats">
        <div className="dash-late-overview__stat">
          <span className="dash-muted">{t('dashboard.inspectLateTotal')}</span>
          <strong className="dash-late-overview__val">
            {t('dashboard.watchlistTimes', { count: item.late_count })}
          </strong>
        </div>
        <div className="dash-late-overview__stat">
          <span className="dash-muted">{t('dashboard.inspectConverted')}</span>
          <strong className={`dash-late-overview__val${converted > 0 ? ' dash-text--danger' : ''}`}>
            {t('dashboard.watchlistTimes', { count: converted })}
          </strong>
        </div>
      </div>
      <p className="dash-late-overview__next">
        <strong className="dash-text--danger">
          {t('dashboard.inspectNextStrong', { count: limit - remainder })}
        </strong>{' '}
        {t('dashboard.inspectNextRest')}
      </p>
      <p className="dash-muted">
        {t('dashboard.inspectRule', { threshold: limit })}
        {exempted > 0 && ` · ${t('dashboard.inspectExempted', { count: exempted })}`}
      </p>
    </div>
  )
}

// ป้ายจำนวนวันของเหตุการณ์ใกล้ถึง: วันนี้ = แดง · ไม่เกิน 3 วัน = ส้ม · นอกนั้น = น้ำเงิน
const UPCOMING_SOON_DAYS = 3

function UpcomingIcon({ type, size }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {type === 'birthday' ? (
        <>
          <path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8" />
          <path d="M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1" />
          <path d="M2 21h20M7 8v3M12 8v3M17 8v3M7 4h.01M12 4h.01M17 4h.01" />
        </>
      ) : (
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
function UpcomingCarousel({ items, t, lang }) {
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
                {t(ev.type === 'holiday' ? 'dashboard.upcomingHoliday' : 'dashboard.upcomingBirthday')}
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
                {ev.type === 'birthday' && <EmployeeAvatar employeeId={ev.employee_id} name={ev.title} size="sm" />}
                {ev.title}
                {ev.type === 'birthday' && <InternTag employeeId={ev.employee_id} />}
              </div>
              <div className="dash-muted">{lang === 'th' ? ev.date_label : formatDate(ev.date)}</div>
            </div>
          </li>
        ))}
      </ul>
      {renderArrow(1, canNext)}
    </div>
  )
}

const ELIGIBILITY_VARIANTS = {
  active: 'success',
  probation_15: 'warning',
  probation_119: 'warning',
}

function uniqueSorted(values) {
  return Array.from(new Set(values.filter(Boolean))).sort((a, b) =>
    String(a).localeCompare(String(b), 'th'),
  )
}

// ชื่อทั้งไทยและอังกฤษ ชื่อเล่น และรหัสพนักงาน (test-plan NS2)
function matchesKeyword(item, keyword) {
  return matchesEmployeeSearch(keyword, item, [item.employee_code])
}

function paginate(rows, page, pageSize = PAGE_SIZE) {
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize))
  const current = Math.min(Math.max(1, page), totalPages)
  return {
    rows: rows.slice((current - 1) * pageSize, current * pageSize),
    page: current,
    totalPages,
    total: rows.length,
  }
}

function DonutChart({ segments, total, centerValue, centerLabel }) {
  const radius = 54
  const cx = 72
  const cy = 72
  const circumference = 2 * Math.PI * radius

  const arcs = useMemo(() => {
    const valid = segments.filter((s) => s.value > 0)
    return valid.map((seg, idx) => {
      const prevSum = valid.slice(0, idx).reduce((sum, item) => sum + item.value, 0)
      const offset = total > 0 ? (prevSum / total) * circumference : 0
      const fraction = total > 0 ? seg.value / total : 0
      const len = Math.max(0, fraction * circumference - 2.5)
      return {
        ...seg,
        dashArray: `${len.toFixed(2)} ${circumference.toFixed(2)}`,
        dashOffset: (-offset).toFixed(2),
        pct: Math.round(fraction * 100),
      }
    })
  }, [segments, total, circumference])

  return (
    <div className="dash-donut-layout">
      <div className="dash-donut-wrap">
        <svg viewBox="0 0 144 144" role="img" aria-label={`${centerLabel}: ${centerValue}`}>
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            className="dash-donut-track"
            strokeWidth="18"
          />
          {arcs.map((arc) => (
            <circle
              key={arc.key}
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              className={`dash-donut-arc dash-donut-arc--${arc.tone}`}
              strokeWidth="18"
              strokeDasharray={arc.dashArray}
              strokeDashoffset={arc.dashOffset}
              strokeLinecap="butt"
            >
              <title>
                {arc.label}: {arc.value} ({arc.pct}%)
              </title>
            </circle>
          ))}
        </svg>
        <div className="dash-donut-center">
          <span className="dash-donut-big">{centerValue}</span>
          <span className="dash-donut-cap">{centerLabel}</span>
        </div>
      </div>

      <div className="dash-donut-legend">
        {segments.map((seg) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0
          return (
            <div key={seg.key} className="dash-donut-row">
              <span className="dash-donut-row__left">
                <span className={`dash-legend-dot dash-tone-bg--${seg.tone}`} />
                {seg.label}
              </span>
              <span className="dash-donut-row__right">
                <strong>{seg.value}</strong>
                <span className="dash-donut-pct">{pct}%</span>
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function QuotaProgressCell({ quota, t }) {
  const entitled = quota?.entitled ?? 0
  const used = quota?.used ?? 0
  if (entitled <= 0) {
    return (
      <div className="dash-q-cell">
        <div className="dash-q-nums">
          <span className="dash-muted">-</span>
          <span className="dash-muted">0</span>
        </div>
        <div className="dash-q-track">
          <div className="dash-q-fill dash-tone-bg--neutral" style={{ width: '0%' }} />
        </div>
      </div>
    )
  }

  // ตัวเลขหลักคือวันรับค่าจ้าง · ลารายชั่วโมงทำให้มีเศษของวัน จึงปัดที่ทศนิยม 3 ตำแหน่ง
  const remaining = Number((quota?.remaining ?? entitled - used).toFixed(3))
  const remPct = Math.max(0, Math.min(100, Math.round((remaining / entitled) * 100)))
  const tone = remaining <= 1 ? 'danger' : remPct <= 40 ? 'warning' : 'success'
  // ลาไม่รับค่าจ้าง (11 ธ.ค. 2569): max = null คือไม่จำกัด
  const unpaidUsed = Number(quota?.unpaid_used ?? 0)
  const unpaidNote = quota?.allows_unpaid
    ? `${quota.max === null ? t('dashboard.quotaUnpaidUnlimited') : t('dashboard.quotaUnpaidMax', { max: quota.max })}${
        unpaidUsed > 0 ? t('dashboard.quotaUnpaidUsed', { days: unpaidUsed }) : ''
      }`
    : null
  const maxRemainingNote =
    quota?.allows_unpaid && quota?.max_remaining != null
      ? t('dashboard.quotaMaxRemaining', { days: quota.max_remaining })
      : ''

  return (
    <div
      className="dash-q-cell"
      title={`${t('dashboard.quotaTooltip', { used, remaining, entitled })}${unpaidNote ? ` · ${unpaidNote}` : ''}${maxRemainingNote}`}
    >
      <div className="dash-q-nums">
        <strong className={`dash-text--${tone}`}>{remaining}</strong>
        <span className="dash-muted">/ {entitled}</span>
      </div>
      <div className="dash-q-track">
        <div className={`dash-q-fill dash-tone-bg--${tone}`} style={{ width: `${remPct}%` }} />
      </div>
      {unpaidNote && <span className="dash-muted">{unpaidNote}</span>}
    </div>
  )
}

/**
 * ข้อความศูนย์รวมงานที่ต้องจัดการ (Action required today) ตามภาษาที่เลือก · สร้างจาก id + params ของ Backend
 * รายการที่ไม่รู้จักหรือไม่มี params (ข้อมูลจำลอง) คืน null แล้วใช้ title / subtitle / count_label เดิม
 */
function adminActionText(item, t) {
  const p = item.params
  if (!p) return null
  switch (item.id) {
    case 'pending-approvals':
      return {
        title: t('dashboard.actions.pendingApprovalsTitle'),
        subtitle: t('dashboard.actions.pendingApprovalsSub', { leaves: p.leaves, corrections: p.corrections }),
        countLabel: t('dashboard.actions.requestsCount', { count: item.count }),
      }
    case 'probation-due':
      return {
        title: t('dashboard.actions.probationDueTitle'),
        subtitle: (p.rounds || []).map((r) => t('dashboard.actions.probationRound', r)).join(' · '),
        countLabel: t('dashboard.actions.peopleCount', { count: item.count }),
      }
    case 'internship-due':
      // นักศึกษาฝึกงานใกล้ครบกำหนดฝึกงาน (21 ธ.ค. 2569) กลไกเดียวกับทดลองงานใกล้ครบ
      return {
        title: t('dashboard.actions.internshipDueTitle'),
        subtitle: t('dashboard.actions.internshipDueSub', { count: p.count }),
        countLabel: t('dashboard.actions.peopleCount', { count: item.count }),
      }
    case 'pending-asset-requests':
      return {
        title: t('dashboard.actions.assetRequestsTitle'),
        subtitle: t('dashboard.actions.assetRequestsSub', {
          parts: Object.entries(p)
            .filter(([, count]) => count > 0)
            .map(([type, count]) => `${t(`assets.requestTypes.${type}`)} ${count}`)
            .join(' · '),
        }),
        countLabel: t('dashboard.actions.itemsCount', { count: item.count }),
      }
    case 'pending-resignations':
      return {
        title: t('dashboard.actions.pendingResignationsTitle'),
        subtitle: t('dashboard.actions.pendingResignationsSub', { count: p.count }),
        countLabel: t('dashboard.actions.itemsCount', { count: item.count }),
      }
    case 'pending-setup':
      return {
        title: t('dashboard.actions.pendingSetupTitle'),
        subtitle: t('dashboard.actions.pendingSetupSub', { count: p.accounts }),
        countLabel: t('dashboard.actions.accountsCount', { count: item.count }),
      }
    default:
      return null
  }
}

/** ชื่อบริษัทตามภาษา (ข้อมูลสมมติใน seed ใช้ชื่อ บริษัท1 / บริษัท2) */
function companyDisplayName(company, lang) {
  if (lang === 'en' && company.name === 'บริษัท1') return 'Company 1'
  if (lang === 'en' && company.name === 'บริษัท2') return 'Company 2'
  return company.name
}

/**
 * ตัวเลือกบริษัทแบบ dropdown (เฉพาะ Super admin) · เลือกได้หลายบริษัทเหมือนเดิม ไม่เลือกเลย = ทุกบริษัท
 * ปิดเมื่อคลิกนอกกรอบหรือกด Esc (คืนโฟกัสให้ปุ่ม)
 */
function CompanyDropdown({ companies, selected, onSelectAll, onToggle, label, t, lang }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  const buttonRef = useRef(null)
  const panelId = useId()

  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false)
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const summary =
    selected.length === 0
      ? t('dashboard.allCompanies')
      : selected.length === 1
        ? companyDisplayName(companies.find((c) => c.id === selected[0]) || { name: '' }, lang)
        : t('dashboard.companiesSelected', { count: selected.length })

  return (
    <div className="dash-company-dd" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`dash-company-dd__btn${open ? ' dash-company-dd__btn--open' : ''}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`${label}: ${summary}`}
        onClick={() => setOpen((v) => !v)}
      >
        <svg className="dash-company-dd__icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 21h18" />
          <path d="M5 21V7l7-4v18" />
          <path d="M19 21V11l-7-4" />
          <path d="M9 9h.01M9 13h.01M9 17h.01" />
        </svg>
        <span className="dash-company-dd__text">{summary}</span>
        <svg className="dash-company-dd__chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div id={panelId} className="dash-company-dd__panel" role="listbox" aria-label={label}>
          <button
            type="button"
            role="option"
            aria-selected={selected.length === 0}
            className={`dash-company-dd__opt${selected.length === 0 ? ' dash-company-dd__opt--on' : ''}`}
            onClick={() => {
              onSelectAll()
              setOpen(false)
            }}
          >
            <span>{t('dashboard.allCompanies')}</span>
            {selected.length === 0 && (
              <svg className="dash-company-dd__check" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
          </button>
          <div className="dash-company-dd__sep" aria-hidden="true" />
          {companies.map((c) => {
            const isSelected = selected.includes(c.id)
            return (
              <button
                key={c.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`dash-company-dd__opt${isSelected ? ' dash-company-dd__opt--on' : ''}`}
                onClick={() => {
                  onToggle(c.id)
                  setOpen(false)
                }}
              >
                <span>{companyDisplayName(c, lang)}</span>
                {isSelected && (
                  <svg className="dash-company-dd__check" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function AttendanceAreaChart({ history, ariaLabel }) {
  const gradId = useId()
  const wrapRef = useRef(null)
  // วาดตามขนาดจริงของกรอบ กราฟจึงเต็มพื้นที่การ์ดและตัวอักษรไม่ย่อขยายตาม
  const [{ width: vbW, height: vbH }, setSize] = useState({ width: 560, height: 240 })
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setSize({ width: Math.round(width), height: Math.round(height) })
    })
    observer.observe(wrapRef.current)
    return () => observer.disconnect()
  }, [])

  const padL = 44
  const padR = 8
  const padT = 26
  const padB = 28
  const plotPadX = 18
  const chartW = vbW - padL - padR - plotPadX * 2
  const chartH = vbH - padT - padB
  const yTicks = [100, 80, 60, 40, 20, 0]

  const pts = history.map((item, idx) => {
    const rate = Math.max(0, Math.min(100, Number(item.attendance_rate) || 0))
    const x =
      history.length === 1
        ? padL + plotPadX + chartW / 2
        : padL + plotPadX + (idx / (history.length - 1)) * chartW
    const y = padT + ((100 - rate) / 100) * chartH
    return { x, y, rate, label: item.month_label }
  })

  // นับจากจุดล่าสุดย้อนกลับ วันล่าสุดจึงมีป้ายเสมอ · จุดที่ไม่มีป้ายดูค่าได้จาก title ตอนชี้
  const fitLabels = Math.max(2, Math.floor(chartW / CHART_LABEL_WIDTH))
  const labelStep =
    pts.length > Math.min(CHART_MAX_FULL_LABELS, fitLabels)
      ? Math.ceil(pts.length / Math.min(CHART_THIN_LABELS, fitLabels))
      : 1
  const hasLabel = (idx) => (pts.length - 1 - idx) % labelStep === 0

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + chartH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + chartH).toFixed(1)} Z`

  return (
    <div className="dash-area-wrap" ref={wrapRef}>
      <svg
        className="dash-area-svg"
        viewBox={`0 0 ${vbW} ${vbH}`}
        role="img"
        aria-label={ariaLabel}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {yTicks.map((tick) => {
          const y = padT + ((100 - tick) / 100) * chartH
          return (
            <g key={tick}>
              <line
                x1={padL}
                y1={y}
                x2={vbW - padR}
                y2={y}
                className="dash-area-grid"
              />
              <text x={padL - 8} y={y + 4} textAnchor="end" className="dash-area-ylabel">
                {tick}%
              </text>
            </g>
          )
        })}

        <path d={areaPath} fill={`url(#${gradId})`} />
        <path d={linePath} fill="none" className="dash-area-line" />

        {pts.map((p, idx) => (
          <g key={`${p.label}-${p.x}`}>
            <circle cx={p.x} cy={p.y} r="4.5" className="dash-area-dot">
              <title>{`${p.label}: ${p.rate}%`}</title>
            </circle>
            {hasLabel(idx) && (
              <>
                <text x={p.x} y={Math.max(13, p.y - 11)} textAnchor="middle" className="dash-area-val">
                  {p.rate}%
                </text>
                <text x={p.x} y={vbH - 8} textAnchor="middle" className="dash-area-xlabel">
                  {p.label}
                </text>
              </>
            )}
          </g>
        ))}
      </svg>
    </div>
  )
}

const ALL_TEAMS = { id: '', name: '' }

/** ตัวกรองทีมของแต่ละการ์ด · ทีมที่เลือกไว้ยังอยู่ในรายการแม้วันที่หรือกลุ่มพนักงานใหม่ไม่มีคนของทีมนั้น */
function TeamFilter({ value, options, onChange, label, allLabel }) {
  const items = value.id && !options.some((o) => o.id === value.id) ? [...options, value] : options
  if (items.length < 2 && !value.id) return null
  return (
    <div className="dash-team-filter">
      <SelectDropdown
        value={value.id}
        aria-label={label}
        onChange={(e) => onChange(items.find((o) => o.id === String(e.target.value)) || ALL_TEAMS)}
      >
        <option value="">{allLabel}</option>
        {items.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </SelectDropdown>
    </div>
  )
}

function ActionItemIcon({ id }) {
  if (id === 'approvals') {
    return (
      <span className="dash-action-item__icon dash-action-item__icon--danger" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      </span>
    )
  }
  if (id === 'assets') {
    return (
      <span className="dash-action-item__icon dash-action-item__icon--warning" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
          <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
          <line x1="12" y1="22.08" x2="12" y2="12" />
        </svg>
      </span>
    )
  }
  if (id === 'pending-setup') {
    return (
      <span className="dash-action-item__icon dash-action-item__icon--info" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <circle cx="12" cy="11" r="2.5" />
        </svg>
      </span>
    )
  }
  return (
    <span className="dash-action-item__icon dash-action-item__icon--warning" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    </span>
  )
}

export default function DashboardPage() {
  const { user, role } = useAuth()
  const { t, lang } = useLang()
  const outletCtx = useOutletContext()
  const updateNavBadge = outletCtx?.updateNavBadge
  const isSA = role === ROLES.SA
  const isLead = role === ROLES.LEAD
  const canViewWorkforce = [ROLES.SA, ROLES.ADMIN, ROLES.HR].includes(role)

  const dateInputId = useId()
  const quotaTeamId = useId()
  const quotaEligibilityId = useId()
  const quotaRoleId = useId()

  const [selectedCompanies, setSelectedCompanies] = useState([])
  const [selectedDate, setSelectedDate] = useState('')
  const [employeeGroup, setEmployeeGroup] = useState('all')
  const [periodMonths, setPeriodMonths] = useState(1)
  // ตัวกรองทีมของกราฟและเฝ้าระวังการสาย แยกกันคนละการ์ด (ผู้ใช้สั่ง 23 ธ.ค. 2569)
  const [chartTeam, setChartTeam] = useState(ALL_TEAMS)
  const [watchTeam, setWatchTeam] = useState(ALL_TEAMS)
  const [showRateHelp, setShowRateHelp] = useState(false)
  const [activeKpiFilter, setActiveKpiFilter] = useState('ALL')
  const [rankingPeriod, setRankingPeriod] = useState('day')

  const [quotaSearch, setQuotaSearch] = useState('')
  const [quotaTeamFilter, setQuotaTeamFilter] = useState('')
  const [quotaEligibilityFilter, setQuotaEligibilityFilter] = useState('')
  const [quotaRoleFilter, setQuotaRoleFilter] = useState('')
  const [quotaPage, setQuotaPage] = useState(1)
  const [watchPage, setWatchPage] = useState(1)

  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [inspectTarget, setInspectTarget] = useState(null)
  // หน้าต่างรายชื่อพนักงานของทีมตามสถานะที่กดในตารางสถานะรายทีม: { companyId, teamId, teamName, statusKey, label }
  const [teamStatusTarget, setTeamStatusTarget] = useState(null)
  const [rankingHistoryTarget, setRankingHistoryTarget] = useState(null)
  const [rankingHistoryRows, setRankingHistoryRows] = useState([])
  const [rankingHistoryLoading, setRankingHistoryLoading] = useState(false)
  const [rankingHistoryError, setRankingHistoryError] = useState(null)
  useBodyScrollLock(Boolean(showRateHelp || inspectTarget || teamStatusTarget || rankingHistoryTarget))

  // ประวัติของคนที่กดในช่วงเดียวกับอันดับที่ดูอยู่ (from–to ของวัน สัปดาห์ หรือเดือนที่ Backend ใช้จัดอันดับ)
  const rankingRange = data?.attendance_ranking?.[rankingPeriod]
  const rankingFrom = rankingRange?.from || ''
  const rankingTo = rankingRange?.to || ''
  const rankingHistorySeqRef = useRef(0)
  const handleOpenRankingHistory = useCallback(
    async (item) => {
      if (!item) return
      // seq: ทิ้งผลของคนก่อนหน้าที่กลับมาช้ากว่าคนที่กดล่าสุด
      const seq = ++rankingHistorySeqRef.current
      const isStale = () => seq !== rankingHistorySeqRef.current
      setRankingHistoryTarget(item)
      setRankingHistoryRows([])
      setRankingHistoryError(null)
      setRankingHistoryLoading(true)
      try {
        const res = await listAdminAttendance({
          employee_id: item.employee_id,
          date_from: rankingFrom,
          date_to: rankingTo,
          all: true,
          actorRole: role,
          actorCompanyId: user?.company_id || null,
        })
        if (!isStale()) setRankingHistoryRows(res?.data || [])
      } catch (err) {
        if (!isStale()) setRankingHistoryError(mapDashboardError(err))
      } finally {
        if (!isStale()) setRankingHistoryLoading(false)
      }
    },
    [role, user, rankingFrom, rankingTo],
  )

  const loadDashboard = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true)
      setError(null)
      try {
        const res = await getAdminDashboard({
          company_ids: isSA ? selectedCompanies : [],
          date: selectedDate,
          employee_group: employeeGroup,
          period_months: periodMonths,
          chart_team_id: chartTeam.id,
          actorRole: role,
          actorCompanyId: user?.company_id ?? 1,
          actorTeamId: user?.team_id ?? 1,
        })
        setData(res?.data || null)
      } catch (err) {
        setError(mapDashboardError(err))
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [
      isSA,
      selectedCompanies,
      selectedDate,
      employeeGroup,
      periodMonths,
      chartTeam.id,
      role,
      user,
    ],
  )

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (cancelled) return
      await loadDashboard()
    })()
    return () => {
      cancelled = true
    }
  }, [loadDashboard])

  useEffect(() => {
    if (!inspectTarget) return undefined
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setInspectTarget(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [inspectTarget])

  useEffect(() => {
    if (!teamStatusTarget) return undefined
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setTeamStatusTarget(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [teamStatusTarget])

  useEffect(() => {
    if (!showRateHelp) return undefined
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setShowRateHelp(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showRateHelp])

  useAutoRefresh(() => loadDashboard({ silent: true }))

  const toggleKpiFilter = useCallback((key) => {
    setActiveKpiFilter((prev) => (prev === key ? 'ALL' : key))
  }, [])

  const rules = data?.rules || {}
  const lateThreshold = rules.late_threshold_count || 3
  const kpi = data?.today_status?.kpi || {
    total: 0,
    on_time: 0,
    late: 0,
    absent_half_morning: 0,
    on_leave: 0,
    not_checked_in: 0,
    not_required: 0,
  }
  const teams = useMemo(() => data?.today_status?.teams ?? [], [data])
  const attendanceRanking = data?.attendance_ranking?.[rankingPeriod] || { early: [], late: [] }
  const isDailyRanking = rankingPeriod === 'day'
  const rankingPeriodLabel = t(RANKING_PERIODS.find((p) => p.id === rankingPeriod)?.labelKey || 'dashboard.rankingWeek')
  const history = data?.history || []
  // 1 เดือน = กราฟรายวันของเดือนของวันที่ดู ช่วงอื่นเป็นรายเดือน
  const isDailyHistory = periodMonths === 1
  const historyTitle = t(isDailyHistory ? 'dashboard.historyDailyTitle' : 'dashboard.historyTitle')
  const watchlist = (data?.watchlist || []).filter((w) => !watchTeam.id || String(w.team_id) === watchTeam.id)
  const watchPaged = paginate(watchlist, watchPage, WATCHLIST_PAGE_SIZE)
  // แถวว่างในหน้าสุดท้ายที่มีไม่ครบ ให้ความสูงของตารางและตำแหน่งปุ่มเลื่อนคงที่
  const watchFillerCount = watchPaged.totalPages > 1 ? WATCHLIST_PAGE_SIZE - watchPaged.rows.length : 0
  const actionCenter = useMemo(() => data?.action_center || [], [data])

  useEffect(() => {
    if (!updateNavBadge || !data) return
    // ป้ายบนเมนูต้องเป็นยอดของขอบเขตเต็มของผู้ใช้ ไม่เขียนทับตอนกรองบริษัท (Super admin) หรือกรองทีม
    const scope = data.scope || {}
    if ((isSA && scope.all_companies === false) || scope.team_id) return
    // ซิงก์เฉพาะ /admin/probation และ /admin/assets ที่สูตรตรงกับ action_center
    // ไม่เขียนทับ /admin/approvals (ต้องรวม need_reason + ออกก่อนเวลา) และ /admin/users (ยึด unverified)
    const byId = Object.fromEntries(
      actionCenter.map((item) => [item.id, Number(item.count) || 0]),
    )
    updateNavBadge('/admin/probation', byId['probation-due'] || 0)
    updateNavBadge('/admin/assets', byId['pending-asset-requests'] || 0)
  }, [actionCenter, data, isSA, updateNavBadge])
  const workforce = data?.workforce || null

  const filteredTeams = useMemo(() => {
    // คนที่ไม่ต้องลงเวลาแยกเป็นแถวของตนเองท้ายตาราง (23 ธ.ค. 2569) ทีมที่ไม่มีใครต้องลงเวลาจึงไม่มีแถว
    if (activeKpiFilter === 'not_required') return []
    if (activeKpiFilter === 'ALL') return teams.filter((team) => (team.total || 0) > 0)
    return teams.filter((team) => (team[activeKpiFilter] || 0) > 0)
  }, [teams, activeKpiFilter])

  const teamDisplayName = (name) => (name === 'ไม่ระบุทีม' && lang === 'en' ? 'Unassigned Team' : name)

  // รายชื่อของทีมและสถานะที่กด: กรองจาก today_status.employees ชุดเดียวกับที่ใช้นับจำนวนในตาราง จึงได้จำนวนตรงกัน
  // (ทีม = บริษัท + ทีม · พนักงานไม่มีทีมอยู่กลุ่ม "ไม่ระบุทีม" ของบริษัทตน) · ข้อมูลรีเฟรชแล้วรายชื่อเปลี่ยนตาม
  const teamStatusMembers = useMemo(() => {
    if (!teamStatusTarget) return []
    const { companyId, teamId, statusKey } = teamStatusTarget
    // แถว "ไม่ต้องลงเวลา" รวมทุกทีม
    const inTarget = (e) =>
      statusKey === 'not_required' || (e.company_id === companyId && (e.team_id ?? null) === teamId)
    return (data?.today_status?.employees || [])
      .filter((e) => e.status === statusKey && inTarget(e))
      .sort(
        (a, b) =>
          String(a.check_in_at || '99:99').localeCompare(String(b.check_in_at || '99:99')) ||
          String(a.employee_code).localeCompare(String(b.employee_code)),
      )
  }, [data, teamStatusTarget])

  const teamOptions = useMemo(
    () => uniqueSorted((data?.leave_quotas || []).map((i) => i.team_name)),
    [data],
  )

  const roleOptions = useMemo(
    () => uniqueSorted((data?.leave_quotas || []).map((i) => i.role)),
    [data],
  )

  const filteredQuotas = useMemo(() => {
    return (data?.leave_quotas || []).filter((item) => {
      if (quotaTeamFilter && item.team_name !== quotaTeamFilter) return false
      if (quotaRoleFilter && item.role !== quotaRoleFilter) return false
      if (quotaEligibilityFilter && item.eligibility_status !== quotaEligibilityFilter) return false
      return matchesKeyword(item, quotaSearch)
    })
  }, [data, quotaSearch, quotaTeamFilter, quotaRoleFilter, quotaEligibilityFilter])

  const quotaPaged = paginate(filteredQuotas, quotaPage)

  const kpiFilterLabels = useMemo(
    () => ({
      ALL: t('dashboard.allFilter'),
      on_time: t('attendance.status.on_time'),
      late: t('attendance.status.late'),
      absent_half_morning: t('attendance.status.absent_half_morning'),
      absent: t('attendance.status.absent'),
      on_leave: t('attendance.status.on_leave'),
      not_checked_in: t('attendance.status.not_checked_in'),
      not_required: t('attendance.status.not_required'),
    }),
    [t],
  )

  const quotaColumns = useMemo(() => {
    const cols = [
      {
        key: 'employee',
        label: t('dashboard.colEmp'),
        render: (row) => (
          <div className="person-cell">
            <EmployeeAvatar employeeId={row.employee_id} name={row.full_name} />
            <div className="dash-cell-stack">
              {canViewWorkforce ? (
                <Link
                  to={`/admin/employees?q=${encodeURIComponent(row.employee_code)}`}
                  className="dash-emp-link"
                >
                  {row.full_name}
                </Link>
              ) : (
                <strong>{row.full_name}</strong>
              )}
              {/* คำว่า "นักศึกษาฝึกงาน" กำกับชื่อทุกรายการรายคนของ Dashboard (ผู้ใช้สั่ง 22 ธ.ค. 2569) */}
              {row.is_intern && <span className="intern-tag">{t('common.internLabel')}</span>}
              <span className="dash-cell-sub">{row.employee_code}</span>
            </div>
          </div>
        ),
      },
      {
        key: 'team_role',
        label: t('dashboard.colPositionRole'),
        render: (row) => (
          <span>
            {row.position_name || row.team_name || '-'} <StatusBadge variant="neutral" label={row.role} />
          </span>
        ),
      },
      {
        key: 'annual',
        label: t('dashboard.colAnnual'),
        render: (row) => <QuotaProgressCell quota={row.annual} t={t} />,
      },
      {
        key: 'personal',
        label: t('dashboard.colPersonal'),
        render: (row) => <QuotaProgressCell quota={row.personal} t={t} />,
      },
      {
        key: 'sick',
        label: t('dashboard.colSick'),
        render: (row) => <QuotaProgressCell quota={row.sick} t={t} />,
      },
      {
        key: 'maternity',
        label: t('dashboard.colMaternity'),
        render: (row) => <QuotaProgressCell quota={row.maternity} t={t} />,
      },
      {
        key: 'eligibility_status',
        label: t('dashboard.colEligibility'),
        render: (row) => {
          const key = ELIGIBILITY_VARIANTS[row.eligibility_status]
            ? row.eligibility_status
            : 'active'
          return (
            <StatusBadge
              variant={ELIGIBILITY_VARIANTS[key]}
              label={t(`dashboard.eligibility.${key}`)}
            />
          )
        },
      },
    ]

    if (canViewWorkforce) {
      cols.push({
        key: 'actions',
        label: t('approvals.colAction'),
        align: 'right',
        render: (row) => (
          <Link
            to={`/admin/employees?q=${encodeURIComponent(row.employee_code)}`}
            className="dash-btn dash-btn--secondary dash-btn--sm"
          >
            {t('dashboard.adjustQuotaBtn')}
          </Link>
        ),
      })
    }

    return cols
  }, [canViewWorkforce, t])

  const isToday = data?.is_today !== false
  const dayWord = isToday ? t('dashboard.dayToday') : t('dashboard.daySelected')

  const kpiCards = [
    {
      key: 'on_time',
      label: t('dashboard.kpiOnTime'),
      value: `${kpi.on_time} / ${kpi.total}`,
      sub: rules.work_in_time
        ? t('dashboard.kpiOnTimeSubTime', { time: rules.work_in_time })
        : t('dashboard.kpiOnTimeSubDefault'),
      tone: 'success',
    },
    {
      key: 'late',
      label: t('dashboard.kpiLate', { day: dayWord }),
      value: String(kpi.late),
      sub: t('dashboard.kpiLateSub'),
      tone: 'warning',
    },
    {
      key: 'absent_half_morning',
      label: t('dashboard.kpiHalfDay'),
      value: String(kpi.absent_half_morning),
      sub: rules.late_cutoff_time
        ? t('dashboard.kpiHalfDaySubTime', { time: rules.late_cutoff_time })
        : t('dashboard.kpiHalfDaySubDefault'),
      tone: 'danger',
    },
    {
      key: 'on_leave',
      label: t('dashboard.kpiLeave', { day: dayWord }),
      value: String(kpi.on_leave),
      sub: t('dashboard.kpiLeaveSub'),
      tone: 'info',
    },
    {
      key: 'not_checked_in',
      label: t('dashboard.kpiNotCheckedIn'),
      value: String(kpi.not_checked_in),
      sub: t('dashboard.kpiNotCheckedInSub'),
      tone: 'neutral',
    },
    {
      key: 'not_required',
      label: t('dashboard.kpiNotRequired'),
      value: String(kpi.not_required ?? 0),
      sub: t('dashboard.kpiNotRequiredSub'),
      tone: 'off',
    },
  ]

  const segDefs = [
    { key: 'on_time', label: t('dashboard.segOnTime'), tone: 'success' },
    { key: 'late', label: t('dashboard.segLate'), tone: 'warning' },
    { key: 'absent_half_morning', label: t('dashboard.segHalfDay'), tone: 'danger' },
    { key: 'on_leave', label: t('dashboard.segLeave'), tone: 'info' },
    { key: 'not_checked_in', label: t('dashboard.segNotIn'), tone: 'neutral' },
    { key: 'not_required', label: t('dashboard.segNotRequired'), tone: 'off' },
  ]
  // แถวทีมนับเฉพาะคนที่ต้องลงเวลา (team.total) · ไม่ต้องลงเวลาแยกเป็นแถวท้ายตาราง (ผู้ใช้สั่ง 23 ธ.ค. 2569)
  const teamSegDefs = segDefs.filter((s) => s.key !== 'not_required')
  const notRequiredCount = kpi.not_required || 0
  const showNotRequiredRow = notRequiredCount > 0 && ['ALL', 'not_required'].includes(activeKpiFilter)

  const updatedAt = String(data?.generated_at || '').slice(11, 19)
  const companies = data?.companies || []

  // เปลี่ยนบริษัทแล้วทีมที่เลือกไว้อาจไม่อยู่ในบริษัทใหม่
  const resetTeamFilters = () => {
    setChartTeam(ALL_TEAMS)
    setWatchTeam(ALL_TEAMS)
    setWatchPage(1)
  }

  const toggleCompany = (id) => {
    setSelectedCompanies((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].sort((a, b) => a - b),
    )
    resetTeamFilters()
  }

  // ตัวเลือกทีมมาจากบริษัทที่เลือกด้านบน · มีหลายบริษัทต่อท้ายด้วยชื่อบริษัท เพราะชื่อทีมซ้ำกันได้
  const companyTeams = teams.filter((team) => team.team_id)
  const multiCompany = new Set(companyTeams.map((team) => team.company_id)).size > 1
  const cardTeamOptions = companyTeams.map((team) => ({
    id: String(team.team_id),
    name: multiCompany ? `${team.team_name} · ${team.company_name}` : team.team_name,
  }))

  // ข้อความใต้ชื่อกราฟ เช่น "ภาพรวมบริษัท (ทุกบริษัท)"
  const selectedCompanyName =
    selectedCompanies.length === 0
      ? t('dashboard.allCompanies')
      : selectedCompanies.length === 1
        ? companyDisplayName(companies.find((c) => c.id === selectedCompanies[0]) || { name: '' }, lang)
        : t('dashboard.companiesSelected', { count: selectedCompanies.length })
  const overviewLabel = isLead
    ? t('dashboard.scopeMyTeams')
    : isSA
      ? `${t('dashboard.scopeAll')} (${selectedCompanyName})`
      : t('dashboard.scopeAll')

  return (
    <div className="dash-page">
      {actionCenter.length > 0 && (
        <section className="dash-action-banner" aria-label={t('dashboard.actionCenterTitle')}>
          <div className="dash-action-banner__head">
            <div className="dash-action-banner__head-left">
              <span className="dash-action-banner__icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
              </span>
              <h2 className="dash-action-banner__title">{t('dashboard.actionCenterTitle')}</h2>
            </div>
            <Link to="/admin/approvals" className="dash-btn dash-btn--primary dash-btn--sm">
              <span>{t('dashboard.goToApprovals')}</span>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="5" y1="12" x2="19" y2="12" />
                <polyline points="12 5 19 12 12 19" />
              </svg>
            </Link>
          </div>
          <div className="dash-action-grid">
            {actionCenter.map((item) => {
              const localized = adminActionText(item, t)
              return (
                <Link key={item.id} to={item.to} className="dash-action-item">
                  <div className="dash-action-item__top">
                    <ActionItemIcon id={item.id} />
                    <StatusBadge
                      variant={item.variant}
                      label={localized ? localized.countLabel : item.count_label}
                    />
                  </div>
                  <div className="dash-action-item__title">{localized ? localized.title : item.title}</div>
                </Link>
              )
            })}
          </div>
        </section>
      )}

      <header className="dash-header dash-header--bar">
        {/* ฝั่งซ้าย: วันที่ของข้อมูล (เด่น) และเวลาอัปเดตล่าสุด (บรรทัดรอง) */}
        <div className="dash-header__info" role="status" aria-live="polite">
          <span className="dash-header__icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="18" rx="2" />
              <line x1="16" y1="2" x2="16" y2="6" />
              <line x1="8" y1="2" x2="8" y2="6" />
              <line x1="3" y1="10" x2="21" y2="10" />
            </svg>
          </span>
          <div className="dash-header__text">
            <p className="dash-header__date">
              <span>
                {data?.as_of_date
                  ? t('dashboard.asOfDate', { date: formatDate(data.as_of_date) })
                  : t('common.loading')}
              </span>
              {data && !isToday && (
                <StatusBadge variant="warning" label={t('dashboard.historicalBadge')} />
              )}
            </p>
            {updatedAt && (
              <p className="dash-header__subtitle">
                {t('dashboard.updatedAtShort', { time: updatedAt })}
              </p>
            )}
          </div>
        </div>
        {/* แถบตัวกรอง: วันที่ที่ดู และบริษัท (เฉพาะ Super admin) · ป้ายอยู่เหนือช่อง ความสูงช่องเท่ากัน */}
        <div className="dash-header__actions dash-filterbar">
          <div className="dash-filterbar__field">
            <label htmlFor={dateInputId} className="dash-filterbar__label">
              {t('dashboard.viewDateLabel')}
            </label>
            <div className="dash-filterbar__control">
              <DateInput
                id={dateInputId}
                className="dash-filterbar__date"
                value={selectedDate || data?.as_of_date || ''}
                max={data?.server_date || undefined}
                onChange={(e) => {
                  const value = e.target.value
                  setSelectedDate(value && value !== data?.server_date ? value : '')
                  setWatchPage(1)
                }}
              />
              {selectedDate && (
                <button
                  type="button"
                  className="dash-filterbar__today"
                  onClick={() => {
                    setSelectedDate('')
                    setWatchPage(1)
                  }}
                >
                  {t('dashboard.backToToday')}
                </button>
              )}
              <SelectDropdown
                className="dash-select"
                value={employeeGroup}
                aria-label={t('dashboard.employeeGroupAria')}
                onChange={(e) => {
                  setEmployeeGroup(e.target.value)
                  setWatchPage(1)
                }}
              >
                <option value="all">{t('dashboard.employeeGroupAll')}</option>
                <option value="permanent">{t('dashboard.employeeGroupPermanent')}</option>
                <option value="intern">{t('dashboard.employeeGroupIntern')}</option>
              </SelectDropdown>
            </div>
          </div>
          {isSA && companies.length > 0 && (
            <div className="dash-filterbar__field">
              <span className="dash-filterbar__label" aria-hidden="true">
                {t('dashboard.companyLabel')}
              </span>
              <CompanyDropdown
                companies={companies}
                selected={selectedCompanies}
                onSelectAll={() => {
                  setSelectedCompanies([])
                  resetTeamFilters()
                }}
                onToggle={toggleCompany}
                label={t('dashboard.companyLabel')}
                t={t}
                lang={lang}
              />
            </div>
          )}
        </div>
      </header>

      {error && <ErrorMessage error={error} onRetry={loadDashboard} showCode />}

      <section className="dash-kpi-grid dash-kpi-grid--six" aria-label={t('dashboard.teamStatusTitle', { day: dayWord })}>
        {kpiCards.map((card) => {
          const isActive = activeKpiFilter === card.key
          return (
            <button
              key={card.key}
              type="button"
              className={`dash-kpi-card dash-kpi-card--${card.tone} ${isActive ? 'dash-kpi-card--active' : ''}`}
              aria-pressed={isActive}
              onClick={() => toggleKpiFilter(card.key)}
            >
              <span className="dash-kpi-card__label">{card.label}</span>
              <span className={`dash-kpi-card__val dash-text--${card.tone}`}>{card.value}</span>
              <span className="dash-kpi-card__sub">{card.sub}</span>
            </button>
          )
        })}
      </section>

      <section className="dash-card" aria-label={t('dashboard.teamStatusTitle', { day: dayWord })}>
        <div className="dash-card__head">
          <div>
            <h2 className="dash-card__title">{t('dashboard.teamStatusTitle', { day: dayWord })}</h2>
            <p className="dash-muted">{t('dashboard.teamStatusSub')}</p>
          </div>
          <div className="dash-card__head-right">
            <div className="dash-legend-row">
              {segDefs.map((s) => (
                <span key={s.key} className="dash-legend-item">
                  <span className={`dash-legend-dot dash-tone-bg--${s.tone}`} />
                  {s.label}
                </span>
              ))}
            </div>
            <StatusBadge
              variant="info"
              label={t('dashboard.showingFilter', { label: kpiFilterLabels[activeKpiFilter] })}
            />
            {activeKpiFilter !== 'ALL' && (
              <button
                type="button"
                className="dash-btn dash-btn--secondary dash-btn--sm"
                onClick={() => setActiveKpiFilter('ALL')}
              >
                {t('dashboard.clearFilter')}
              </button>
            )}
          </div>
        </div>

        <div className="dash-table-scroll">
          <table className="dash-table">
            <thead>
              <tr>
                <th>{t('dashboard.colTeamLead')}</th>
                <th>{t('dashboard.colProportion')}</th>
                <th>{t('dashboard.colSummary')}</th>
                <th className="dash-th--right">{t('dashboard.colTotal')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredTeams.length === 0 && !showNotRequiredRow ? (
                <tr>
                  <td colSpan={4} className="dash-empty-cell">
                    {loading ? (
                      <LoadingState compact message={t('dashboard.loadingTeams')} />
                    ) : (
                      t('dashboard.emptyTeams')
                    )}
                  </td>
                </tr>
              ) : (
                filteredTeams.map((team) => (
                  <tr key={`${team.company_id}-${team.team_id ?? 'none'}`}>
                    <td>
                      <strong>{teamDisplayName(team.team_name)}</strong>
                      <div className="dash-muted">
                        {team.company_name}
                        {team.company_name && team.lead_name && ' · '}
                        {team.lead_name && (
                          <>
                            <EmployeeAvatar employeeId={team.lead_employee_id} name={team.lead_name} size="sm" />
                            {team.lead_name}
                          </>
                        )}
                      </div>
                    </td>
                    <td>
                      <div className="dash-stack-bar">
                        {teamSegDefs
                          .filter((s) => (team[s.key] || 0) > 0)
                          .map((s) => {
                            const count = team[s.key] || 0
                            const pct = team.total > 0 ? ((count / team.total) * 100).toFixed(1) : '0'
                            const dim = activeKpiFilter !== 'ALL' && activeKpiFilter !== s.key
                            return (
                              <div
                                key={s.key}
                                className={`dash-stack-seg dash-tone-bg--${s.tone} ${dim ? 'dash-stack-seg--dim' : ''}`}
                                style={{ width: `${pct}%` }}
                                title={`${team.team_name} · ${s.label}: ${count} (${Math.round(Number(pct))}%)`}
                              />
                            )
                          })}
                      </div>
                    </td>
                    <td>
                      <div className="dash-chip-row">
                        {teamSegDefs
                          .filter((s) => (team[s.key] || 0) > 0)
                          .map((s) => (
                            <button
                              key={s.key}
                              type="button"
                              className={`dash-mini-chip dash-mini-chip--btn dash-mini-chip--${s.tone} ${activeKpiFilter !== 'ALL' && activeKpiFilter !== s.key ? 'dash-mini-chip--dim' : ''}`}
                              aria-haspopup="dialog"
                              title={t('dashboard.teamChipHint')}
                              aria-label={t('dashboard.teamChipAria', {
                                status: s.label,
                                count: team[s.key],
                                team: teamDisplayName(team.team_name),
                              })}
                              onClick={() =>
                                setTeamStatusTarget({
                                  companyId: team.company_id,
                                  teamId: team.team_id ?? null,
                                  teamName: teamDisplayName(team.team_name),
                                  statusKey: s.key,
                                  label: s.label,
                                })
                              }
                            >
                              <span>
                                {s.label} {team[s.key]}
                              </span>
                              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <polyline points="9 18 15 12 9 6" />
                              </svg>
                            </button>
                          ))}
                      </div>
                    </td>
                    <td className="dash-td--right">
                      <strong>{t('dashboard.peopleUnit', { count: team.total || 0 })}</strong>
                    </td>
                  </tr>
                ))
              )}
              {showNotRequiredRow && (
                <tr>
                  <td>
                    <strong>{t('dashboard.kpiNotRequired')}</strong>
                  </td>
                  <td>
                    <div className="dash-stack-bar">
                      <div className="dash-stack-seg dash-tone-bg--off" style={{ width: '100%' }} />
                    </div>
                  </td>
                  <td>
                    <div className="dash-chip-row">
                      <button
                        type="button"
                        className="dash-mini-chip dash-mini-chip--btn dash-mini-chip--off"
                        aria-haspopup="dialog"
                        title={t('dashboard.teamChipHint')}
                        onClick={() =>
                          setTeamStatusTarget({ statusKey: 'not_required', label: t('dashboard.kpiNotRequired') })
                        }
                      >
                        <span>
                          {t('dashboard.segNotRequired')} {notRequiredCount}
                        </span>
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <polyline points="9 18 15 12 9 6" />
                        </svg>
                      </button>
                    </div>
                  </td>
                  <td className="dash-td--right">
                    <strong>{t('dashboard.peopleUnit', { count: notRequiredCount })}</strong>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="dash-sub-section">
          <div className="dash-ranking-head">
            <div>
              <h3 className="dash-sub-title">{t('dashboard.rankingTitle')}</h3>
              <p className="dash-muted">{t('dashboard.rankingSub')}</p>
            </div>
            <div className="dash-ctrl-row" role="group" aria-label={t('dashboard.rankingTitle')}>
              {RANKING_PERIODS.map((period) => (
                <button
                  key={period.id}
                  type="button"
                  className={`dash-pill ${rankingPeriod === period.id ? 'dash-pill--active' : ''}`}
                  aria-pressed={rankingPeriod === period.id}
                  onClick={() => setRankingPeriod(period.id)}
                >
                  {t(period.labelKey)}
                </button>
              ))}
            </div>
          </div>

          <div className="dash-ranking-grid">
            <div className="dash-ranking-card dash-ranking-card--early">
              <h4 className="dash-ranking-card__title">
                <span className="dash-ranking-card__title-main">
                  <span className="dash-ranking-card__icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="9" />
                      <polyline points="12 7 12 12 15.5 14" />
                    </svg>
                  </span>
                  <span>{t(isDailyRanking ? 'dashboard.topEarlyDayTitle' : 'dashboard.topEarlyTitle')}</span>
                </span>
                <StatusBadge variant={RANKING_EARLY_VARIANT} label={rankingPeriodLabel} showDot={false} />
              </h4>
              <RankingList
                key={rankingPeriod}
                items={attendanceRanking.early}
                variant={RANKING_EARLY_VARIANT}
                isDaily={isDailyRanking}
                label={t(isDailyRanking ? 'dashboard.topEarlyDayTitle' : 'dashboard.topEarlyTitle')}
                onSelectEmployee={handleOpenRankingHistory}
                t={t}
              />
            </div>

            <div className="dash-ranking-card dash-ranking-card--late">
              <h4 className="dash-ranking-card__title">
                <span className="dash-ranking-card__title-main">
                  <span className="dash-ranking-card__icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                      <line x1="12" y1="9" x2="12" y2="13" />
                      <line x1="12" y1="17" x2="12.01" y2="17" />
                    </svg>
                  </span>
                  <span>{t(isDailyRanking ? 'dashboard.topLateDayTitle' : 'dashboard.topLateTitle')}</span>
                </span>
                <StatusBadge variant={RANKING_LATE_VARIANT} label={rankingPeriodLabel} showDot={false} />
              </h4>
              <RankingList
                key={rankingPeriod}
                items={attendanceRanking.late}
                variant={RANKING_LATE_VARIANT}
                isDaily={isDailyRanking}
                label={t(isDailyRanking ? 'dashboard.topLateDayTitle' : 'dashboard.topLateTitle')}
                onSelectEmployee={handleOpenRankingHistory}
                t={t}
              />
            </div>
          </div>
        </div>
      </section>

      <section className="dash-grid-split" aria-label={historyTitle}>
        <div className="dash-card">
          <div className="dash-card__head dash-history-head">
            <div>
              <div className="dash-title-group">
                <h2 className="dash-card__title">{historyTitle}</h2>
                <button
                  type="button"
                  className="dash-info-btn"
                  onClick={() => setShowRateHelp(true)}
                  aria-label={t('dashboard.historyHelpBtn')}
                  title={t('dashboard.historyHelpBtn')}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="9.5" />
                    <line x1="12" y1="11" x2="12" y2="16" />
                    <circle cx="12" cy="7.75" r="1" fill="currentColor" stroke="none" />
                  </svg>
                </button>
              </div>
              <p className="dash-muted">{chartTeam.name || overviewLabel}</p>
            </div>

            <div className="dash-history-controls">
              <div className="dash-ctrl-row dash-range-group" role="group" aria-label={historyTitle}>
                {PERIOD_OPTIONS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`dash-range-btn ${periodMonths === m ? 'dash-range-btn--active' : ''}`}
                    aria-pressed={periodMonths === m}
                    onClick={() => setPeriodMonths(m)}
                  >
                    {t('dashboard.monthsUnit', { m })}
                  </button>
                ))}
              </div>
              <TeamFilter
                value={chartTeam}
                options={cardTeamOptions}
                onChange={setChartTeam}
                label={`${historyTitle} · ${t('dashboard.colTeam')}`}
                allLabel={t('dashboard.allTeams')}
              />
            </div>
          </div>

          {history.length > 0 && <AttendanceAreaChart history={history} ariaLabel={historyTitle} />}
          {isDailyHistory && !loading && !error && history.length === 0 && (
            <p className="dash-empty-cell">{t('dashboard.historyEmpty')}</p>
          )}
        </div>

        <div className="dash-card dash-card--watchlist">
          <div className="dash-card__head dash-watch-head">
            <div className="dash-watch-head__row">
              <div className="dash-title-group">
                <h2 className="dash-card__title">{t('dashboard.watchlistTitle')}</h2>
                <StatusBadge
                  variant="danger"
                  label={t('dashboard.peopleUnit', { count: watchlist.length })}
                />
              </div>
              <TeamFilter
                value={watchTeam}
                options={cardTeamOptions}
                onChange={(team) => {
                  setWatchTeam(team)
                  setWatchPage(1)
                }}
                label={`${t('dashboard.watchlistTitle')} · ${t('dashboard.colTeam')}`}
                allLabel={t('dashboard.allTeams')}
              />
            </div>
            <p className="dash-muted">
              {t('dashboard.watchlistSub')}
            </p>
          </div>

          <div className="dash-table-scroll dash-watch-desktop">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>{t('approvals.colEmployee')}</th>
                  <th>{t('dashboard.colTeam')}</th>
                  <th>{t('dashboard.colAccumulated')}</th>
                  <th className="dash-th--right">{t('approvals.colAction')}</th>
                </tr>
              </thead>
              <tbody>
                {watchlist.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="dash-empty-cell">
                      {t('dashboard.watchlistEmpty')}
                    </td>
                  </tr>
                ) : (
                  // แสดงเฉพาะยอดสายสะสม ส่วนขาดครึ่งเช้าดูในหน้าต่างตรวจสอบ (ผู้ใช้สั่ง 23 ธ.ค. 2569)
                  watchPaged.rows.map((w) => (
                    <tr key={w.employee_id}>
                      <td>
                        <EmployeeAvatar employeeId={w.employee_id} name={w.full_name} size="sm" />
                        <strong>{w.full_name}</strong>
                        {w.is_intern && <span className="intern-tag">{t('common.internLabel')}</span>}
                      </td>
                      <td className="dash-muted">{w.team_name}</td>
                      <td>
                        <span className="dash-watch-count">
                          {t('dashboard.watchlistTimes', { count: w.late_count })}
                        </span>
                      </td>
                      <td className="dash-td--right">
                        <button
                          type="button"
                          className="dash-btn dash-btn--secondary dash-btn--sm"
                          onClick={() => setInspectTarget(w)}
                        >
                          {t('dashboard.inspectBtn')}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
                {Array.from({ length: watchFillerCount }, (_, idx) => (
                  <tr key={`filler-${idx}`} className="dash-watch-filler" aria-hidden="true">
                    <td colSpan={4} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="dash-watch-mobile">
            {watchlist.length === 0 ? (
              <p className="dash-empty-cell">{t('dashboard.watchlistEmpty')}</p>
            ) : (
              watchPaged.rows.map((w) => (
                <article key={w.employee_id} className="dash-watch-card">
                  <div className="dash-watch-card__top">
                    <div className="dash-watch-card__info">
                      <strong className="dash-watch-card__name">
                        <EmployeeAvatar employeeId={w.employee_id} name={w.full_name} size="sm" />
                        {w.full_name}
                      </strong>
                      {w.is_intern && <span className="intern-tag">{t('common.internLabel')}</span>}
                      {w.team_name && (
                        <span className="dash-watch-card__team">{w.team_name}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="dash-watch-card__btn"
                      onClick={() => setInspectTarget(w)}
                    >
                      {t('dashboard.inspectBtn')}
                    </button>
                  </div>
                  <div className="dash-watch-card__foot">
                    <span className="dash-muted">{t('dashboard.colAccumulated')}</span>
                    <span className="dash-watch-count">
                      {t('dashboard.watchlistTimes', { count: w.late_count })}
                    </span>
                  </div>
                </article>
              ))
            )}
          </div>

          {watchPaged.totalPages > 1 && (
            <div className="dash-watch-pager" role="group" aria-label={t('dashboard.watchlistTitle')}>
              <span aria-live="polite">
                {t('common.pageInfo', { page: watchPaged.page, totalPages: watchPaged.totalPages })}
              </span>
              <div className="data-table__page-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm dash-watch-arrow"
                  disabled={watchPaged.page <= 1}
                  aria-label={t('common.previous')}
                  title={t('common.previous')}
                  onClick={() => setWatchPage(watchPaged.page - 1)}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm dash-watch-arrow"
                  disabled={watchPaged.page >= watchPaged.totalPages}
                  aria-label={t('common.next')}
                  title={t('common.next')}
                  onClick={() => setWatchPage(watchPaged.page + 1)}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {(data?.upcoming_items?.length || 0) > 0 && (
        <section className="dash-action-banner dash-upcoming" aria-label={t('dashboard.upcomingTitle')}>
          <div className="dash-action-banner__head">
            <div className="dash-action-banner__head-left">
              <span className="dash-action-banner__icon" aria-hidden="true">
                <UpcomingIcon type="holiday" size={18} />
              </span>
              <h2 className="dash-action-banner__title">{t('dashboard.upcomingTitle')}</h2>
            </div>
          </div>
          <UpcomingCarousel items={data.upcoming_items} t={t} lang={lang} />
        </section>
      )}

      <section className="dash-card" aria-label={t('dashboard.quotaTableTitle')}>
        <div className="dash-card__head">
          <div>
            <h2 className="dash-card__title">
              {t('dashboard.quotaTableTitle')}
              {data?.calendar_year ? ` (${data.calendar_year})` : ''}
            </h2>
            <p className="dash-muted">{t('dashboard.quotaTableSub')}</p>
          </div>
          <Link to="/leave" className="dash-btn dash-btn--secondary dash-btn--sm">
            {t('dashboard.viewLeavePolicy')}
          </Link>
        </div>

        <DataTable
          columns={quotaColumns}
          rows={quotaPaged.rows}
          keepHeight
          loading={loading}
          emptyMessage={t('dashboard.emptyQuotas')}
          searchValue={quotaSearch}
          onSearchChange={(value) => {
            setQuotaSearch(value)
            setQuotaPage(1)
          }}
          searchPlaceholder={t('dashboard.searchEmpPlaceholder')}
          filters={
            <div className="dash-ctrl-row">
              {teamOptions.length > 1 && (
                <>
                  <label className="sr-only" htmlFor={quotaTeamId}>
                    {t('dashboard.colTeam')}
                  </label>
                  <SelectDropdown
                    id={quotaTeamId}
                    className="dash-select"
                    value={quotaTeamFilter}
                    onChange={(e) => {
                      setQuotaTeamFilter(e.target.value)
                      setQuotaPage(1)
                    }}
                  >
                    <option value="">{t('dashboard.allTeams')}</option>
                    {teamOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </SelectDropdown>
                </>
              )}
              <label className="sr-only" htmlFor={quotaRoleId}>
                Role
              </label>
              <SelectDropdown
                id={quotaRoleId}
                className="dash-select"
                value={quotaRoleFilter}
                onChange={(e) => {
                  setQuotaRoleFilter(e.target.value)
                  setQuotaPage(1)
                }}
              >
                <option value="">{t('dashboard.allRoles')}</option>
                {roleOptions.map((code) => (
                  <option key={code} value={code}>
                    {t(`roles.${code}`)}
                  </option>
                ))}
              </SelectDropdown>
              <label className="sr-only" htmlFor={quotaEligibilityId}>
                {t('dashboard.colEligibility')}
              </label>
              <SelectDropdown
                id={quotaEligibilityId}
                className="dash-select"
                value={quotaEligibilityFilter}
                onChange={(e) => {
                  setQuotaEligibilityFilter(e.target.value)
                  setQuotaPage(1)
                }}
              >
                <option value="">{t('dashboard.allEligibility')}</option>
                {Object.keys(ELIGIBILITY_VARIANTS).map((key) => (
                  <option key={key} value={key}>
                    {t(`dashboard.eligibility.${key}`)}
                  </option>
                ))}
              </SelectDropdown>
            </div>
          }
          pagination={{
            page: quotaPaged.page,
            totalPages: quotaPaged.totalPages,
            total: quotaPaged.total,
            onPageChange: setQuotaPage,
          }}
        />
      </section>

      {canViewWorkforce && workforce && (
        <section className="dash-grid-eq" aria-label={t('dashboard.workforceTitle')}>
          <div className="dash-card">
            <div className="dash-card__head">
              <div>
                <h2 className="dash-card__title">{t('dashboard.workforceTitle')}</h2>
                <p className="dash-muted">{t('dashboard.workforceSub')}</p>
              </div>
              <StatusBadge
                variant="info"
                label={t('dashboard.activeBadge', { count: workforce.active })}
              />
            </div>

            <DonutChart
              total={workforce.active}
              centerValue={workforce.active}
              centerLabel={t('dashboard.activeCenter')}
              segments={[
                {
                  key: 'permanent',
                  label: t('dashboard.permanent'),
                  value: workforce.permanent,
                  tone: 'info',
                },
                {
                  key: 'probation',
                  label: t('dashboard.probation'),
                  value: workforce.probation,
                  tone: 'warning',
                },
                {
                  key: 'other',
                  label: t('dashboard.otherEmp'),
                  value: workforce.other,
                  tone: 'neutral',
                },
              ]}
            />

            <div className="dash-nat-box">
              <div className="dash-nat-head">
                <span>
                  {t('dashboard.nationalitySummary', {
                    thai: workforce.thai,
                    foreign: workforce.foreign,
                  })}
                </span>
                <span className="dash-muted">
                  {t('dashboard.resignedCount', { count: workforce.resigned })}
                </span>
              </div>
              <div className="dash-nat-bar">
                <div
                  className="dash-tone-bg--neutral"
                  style={{
                    width: `${workforce.active > 0 ? Math.round((workforce.thai / workforce.active) * 100) : 0}%`,
                  }}
                />
                <div
                  className="dash-tone-bg--info"
                  style={{
                    width: `${workforce.active > 0 ? 100 - Math.round((workforce.thai / workforce.active) * 100) : 0}%`,
                  }}
                />
              </div>
            </div>
          </div>

          {workforce.assets && (
            <div className="dash-card">
              <div className="dash-card__head">
                <div>
                  <h2 className="dash-card__title">{t('dashboard.assetsTitle')}</h2>
                  <p className="dash-muted">{t('dashboard.assetsSub')}</p>
                </div>
                <Link to="/admin/assets" className="dash-btn dash-btn--secondary dash-btn--sm">
                  {t('dashboard.viewAll')}
                </Link>
              </div>

              <DonutChart
                total={workforce.assets.total}
                centerValue={workforce.assets.total}
                centerLabel={t('dashboard.totalItemsCenter')}
                segments={[
                  {
                    key: 'in_use',
                    label: t('dashboard.inUse'),
                    value: workforce.assets.in_use,
                    tone: 'info',
                  },
                  {
                    key: 'available',
                    label: t('dashboard.available'),
                    value: workforce.assets.available,
                    tone: 'success',
                  },
                  {
                    key: 'repair',
                    label: t('dashboard.repair'),
                    value: workforce.assets.repair,
                    tone: 'danger',
                  },
                  {
                    key: 'retired',
                    label: t('dashboard.retired'),
                    value: workforce.assets.retired,
                    tone: 'neutral',
                  },
                ]}
              />

              <div className="dash-warranty-pill">
                <span>{t('dashboard.warrantySoon')}</span>
                <strong>
                  {t('dashboard.itemsCount', { count: workforce.assets.warranty_soon })}
                </strong>
              </div>
            </div>
          )}
        </section>
      )}

      {showRateHelp && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowRateHelp(false)
          }}
        >
          <div className="dialog-panel" role="dialog" aria-modal="true" aria-label={t('dashboard.historyHelpBtn')}>
            <div className="dialog-panel__head">
              <h2 className="dialog-panel__title">{t('dashboard.historyHelpBtn')}</h2>
              <button
                type="button"
                className="dialog-panel__close"
                autoFocus
                onClick={() => setShowRateHelp(false)}
                aria-label={t('common.close')}
              >
                ×
              </button>
            </div>
            <p className="dialog-panel__description">{t('dashboard.historyHelp')}</p>
          </div>
        </div>
      )}

      {inspectTarget && (
        <div
          className="dash-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dash-inspect-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectTarget(null)
          }}
        >
          <div className="dash-modal">
            <div className="dash-modal__head">
              <div>
                <h2 id="dash-inspect-title" className="dash-card__title">
                  <EmployeeAvatar employeeId={inspectTarget.employee_id} name={inspectTarget.full_name} size="sm" />
                  {t('dashboard.inspectTitle', { name: inspectTarget.full_name })}
                </h2>
                <InternTag employeeId={inspectTarget.employee_id} />
                <p className="dash-muted">
                  {inspectTarget.employee_code} · {inspectTarget.team_name}
                </p>
              </div>
              <button
                type="button"
                className="dialog-panel__close"
                onClick={() => setInspectTarget(null)}
                aria-label={t('common.close')}
              >
                ×
              </button>
            </div>

            <LateOverview item={inspectTarget} fallbackLimit={lateThreshold} t={t} />

            <h3 className="dash-sub-title">{t('dashboard.inspectRecordsTitle')}</h3>
            <div className="dash-inspect-list">
              {(inspectTarget.records || []).map((rec) => (
                <div key={rec.id} className="dash-inspect-item">
                  <div>
                    <strong>{rec.date_label}</strong> ·{' '}
                    <span className="dash-text--danger">
                      {t('dashboard.checkInPrefix', { time: rec.check_in_at })}
                    </span>
                    <div className="dash-muted">{rec.location_label}</div>
                  </div>
                  <StatusBadge
                    variant={rec.is_exempted ? 'info' : 'warning'}
                    label={
                      rec.is_exempted
                        ? t('attendance.status.exempted')
                        : t('attendance.status.late')
                    }
                  />
                </div>
              ))}
            </div>

            {canViewWorkforce && (
              <div className="dash-modal__foot">
                <Link
                  to="/admin/attendance"
                  className="dash-btn dash-btn--secondary dash-btn--sm"
                  onClick={() => setInspectTarget(null)}
                >
                  {t('dashboard.goToExemptions')}
                </Link>
              </div>
            )}
          </div>
        </div>
      )}

      {teamStatusTarget && (
        <div
          className="dash-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dash-team-status-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTeamStatusTarget(null)
          }}
        >
          <div className="dash-modal">
            <div className="dash-modal__head">
              <div>
                <h2 id="dash-team-status-title" className="dash-card__title">
                  {teamStatusTarget.teamName
                    ? t('dashboard.teamStatusModalTitle', { status: teamStatusTarget.label, team: teamStatusTarget.teamName })
                    : teamStatusTarget.label}
                </h2>
                <p className="dash-muted">
                  {t('dashboard.teamStatusModalSub', {
                    count: teamStatusMembers.length,
                    date: data?.as_of_date_label || '',
                  })}
                </p>
              </div>
              <button
                type="button"
                className="dialog-panel__close"
                onClick={() => setTeamStatusTarget(null)}
                autoFocus
                aria-label={t('common.close')}
              >
                ×
              </button>
            </div>

            {teamStatusMembers.length === 0 ? (
              <p className="dash-muted">{t('dashboard.teamStatusEmpty')}</p>
            ) : (
              <ul className="dash-inspect-list dash-team-members">
                {teamStatusMembers.map((member) => (
                  <li key={member.id} className="dash-inspect-item">
                    <div className="person-cell">
                      <EmployeeAvatar employeeId={member.id} name={member.full_name} />
                      <div className="dash-cell-stack">
                        {canViewWorkforce ? (
                          <Link
                            to={`/admin/employees?q=${encodeURIComponent(member.employee_code)}`}
                            className="dash-emp-link"
                            onClick={() => setTeamStatusTarget(null)}
                          >
                            {member.full_name}
                          </Link>
                        ) : (
                          <strong>{member.full_name}</strong>
                        )}
                        {member.is_intern && <span className="intern-tag">{t('common.internLabel')}</span>}
                        <span className="dash-cell-sub">
                          {member.status === 'not_required'
                            ? [member.employee_code, member.team_name, multiCompany && member.company_name].filter(Boolean).join(' · ')
                            : member.employee_code}
                        </span>
                      </div>
                    </div>
                    <div className="dash-team-members__right">
                      {member.is_exempted && (
                        <StatusBadge variant="info" label={t('attendance.status.exempted')} showDot={false} />
                      )}
                      {member.status === 'not_required' ? (
                        // ไม่ต้องลงเวลา: บอกตำแหน่ง และป้าย Work From Home (ผู้ใช้สั่ง 23 ธ.ค. 2569)
                        <>
                          <StatusBadge variant="neutral" label={member.position_name || '-'} showDot={false} />
                          {member.is_wfh && <StatusBadge variant="purple" label="Work From Home" showDot={false} />}
                        </>
                      ) : member.check_in_at ? (
                        <span className="dash-team-members__time">
                          {t('dashboard.checkInPrefix', { time: member.check_in_at })}
                        </span>
                      ) : (
                        <StatusBadge
                          variant={member.status === 'on_leave' ? 'info' : 'neutral'}
                          label={t(`attendance.status.${member.status}`)}
                          showDot={false}
                        />
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="dash-modal__foot">
              <button
                type="button"
                className="dash-btn dash-btn--primary dash-btn--sm"
                onClick={() => setTeamStatusTarget(null)}
              >
                {t('dashboard.closeModal')}
              </button>
            </div>
          </div>
        </div>
      )}

      {rankingHistoryTarget && (
        <div
          className="dash-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dash-ranking-history-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRankingHistoryTarget(null)
          }}
        >
          <div className="dash-modal">
            <div className="dash-modal__head">
              <div>
                <h2 id="dash-ranking-history-title" className="dash-card__title">
                  <EmployeeAvatar
                    employeeId={rankingHistoryTarget.employee_id}
                    name={rankingHistoryTarget.full_name}
                    size="sm"
                  />
                  {t('dashboard.rankingHistoryTitle', { name: rankingHistoryTarget.full_name })}
                </h2>
                <p className="dash-muted">
                  {[
                    rankingHistoryTarget.employee_code,
                    rankingHistoryTarget.company_name,
                    rankingHistoryTarget.team_name,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <button
                type="button"
                className="dialog-panel__close"
                onClick={() => setRankingHistoryTarget(null)}
                aria-label={t('common.close')}
              >
                ×
              </button>
            </div>

            {rankingHistoryError && <ErrorMessage error={rankingHistoryError} showCode />}

            {rankingHistoryLoading ? (
              <LoadingState compact />
            ) : rankingHistoryRows.length === 0 ? (
              <p className="dash-muted">{t('dashboard.rankingHistoryEmpty')}</p>
            ) : (
              <div className="dash-inspect-list">
                {rankingHistoryRows.map((rec) => {
                  const statusVariant =
                    rec.status === 'on_time'
                      ? 'success'
                      : rec.status === 'late'
                        ? 'warning'
                        : rec.status === 'absent'
                          ? 'danger'
                          : 'info'
                  return (
                    <div key={rec.id || rec.work_date} className="dash-inspect-item">
                      <div>
                        <strong>{formatDate(rec.work_date)}</strong> ·{' '}
                        <span>{rec.check_in_at || '-'}</span>
                        {rec.check_out_at && <span> – {rec.check_out_at}</span>}
                        {(rec.location_label || rec.wifi_ip_masked) && (
                          <div className="dash-muted">
                            {[rec.location_label, rec.wifi_ip_masked].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </div>
                      <StatusBadge
                        variant={statusVariant}
                        label={t(`attendance.status.${rec.status || 'on_time'}`)}
                      />
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
