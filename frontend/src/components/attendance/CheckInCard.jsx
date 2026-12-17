import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  checkIn,
  checkOut,
  formatServerClock,
  getCurrentGpsPosition,
  getServerTime,
  parseServerIsoTime,
  tickServerTime,
  toMappedError,
} from '../../api/attendance.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { ConfirmDialog, StatusBadge, Toast } from '../common/index.js'

/** 'HH:MM' หรือ 'HH:MM:SS' → วินาทีนับจากเที่ยงคืน · ใช้เทียบกับนาฬิกาเซิร์ฟเวอร์เพื่อเปิดปิดปุ่มตามกติกาบริษัท */
function toSeconds(time) {
  const match = String(time || '').match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/)
  if (!match) return null
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] || 0)
}

/** ระยะทางระหว่างพิกัด 2 จุด (เมตร) สูตร haversine แบบเดียวกับ Backend (GeoDistance) ใช้แสดงผลก่อน check in เท่านั้น */
function distanceMeters(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

/** จุด check in ที่ใกล้ที่สุดจากพิกัดปัจจุบัน และอยู่ในรัศมีหรือไม่ */
function nearestLocation(pos, locations) {
  if (!pos || !Array.isArray(locations) || locations.length === 0) return null
  return locations
    .map((loc) => {
      const distance = Math.round(distanceMeters(pos.latitude, pos.longitude, loc.latitude, loc.longitude))
      return { ...loc, distance, inside: distance <= loc.radius_m }
    })
    .sort((a, b) => Number(b.inside) - Number(a.inside) || a.distance - b.distance)[0]
}

// ชื่อสถานะอ่านจาก i18n attendance.status.<key>
const STATUS_VARIANTS = {
  on_time: 'success',
  late: 'warning',
  absent_half_morning: 'danger',
  absent: 'danger',
  exempted: 'info',
  on_leave: 'info',
  not_checked_in: 'neutral',
}

/** เวลา 'HH:MM' จากค่า ISO หรือ 'HH:MM(:SS)' · ใช้แสดงในสรุปเวลาเข้า-ออก (UI ใหม่จาก feat/phase1-attendance-profile-frontend) */
function extractHm(value) {
  if (!value) return null
  const str = String(value).trim()
  const iso = str.match(/[T ](\d{2}):(\d{2})/)
  if (iso) return `${iso[1]}:${iso[2]}`
  const hm = str.match(/^(\d{2}):(\d{2})/)
  return hm ? `${hm[1]}:${hm[2]}` : null
}

function hmToMinutes(hm) {
  if (!hm) return null
  const [h, m] = hm.split(':').map(Number)
  return Number.isNaN(h) || Number.isNaN(m) ? null : h * 60 + m
}

export default function CheckInCard({
  today,
  rules,
  initialServerTime,
  onAttendanceUpdated,
  onRequestCorrection,
}) {
  const { t } = useLang()
  const [clock, setClock] = useState(() => parseServerIsoTime(initialServerTime))
  const [submitting, setSubmitting] = useState(false)
  const [checkingSignal, setCheckingSignal] = useState(false)
  // ข้อ 2 · GPS ก่อน check in: idle / checking / ready (มีพิกัด) / error · หลัง check in ใช้ผลที่ Backend ตรวจแล้ว
  // ยังไม่ check in: เริ่มที่ "กำลังตรวจสอบ" แล้ว effect ด้านล่างอ่านพิกัดให้อัตโนมัติ
  // Work From Home: Backend ไม่ตรวจ Wi-Fi และ GPS จึงไม่ต้องขอตำแหน่ง
  const isWfh = rules?.work_place === 'wfh'
  // วันหยุดตามปฏิทิน: ระบบปิด check in / check out (Backend ตรวจซ้ำ) จึงไม่ต้องขอตำแหน่ง
  const holidayName = today?.holiday_name || rules?.holiday_name || ''
  const isHoliday = Boolean(today?.is_holiday || today?.holiday_name || rules?.is_holiday)
  const needsGpsCheck = !today?.check_in_at && !isWfh && !isHoliday
  const [gpsState, setGpsState] = useState(() => ({
    status: needsGpsCheck ? 'checking' : 'idle',
    pos: null,
    errorMessage: null,
  }))
  const [actionError, setActionError] = useState(null)
  // เงื่อนไข check in แสดงในหน้าต่าง popup (UI ใหม่)
  const [showConditionsModal, setShowConditionsModal] = useState(false)
  const [showCheckOutConfirm, setShowCheckOutConfirm] = useState(false)
  const [successMsg, setSuccessMsg] = useState('')

  // ซิงก์เวลาเซิร์ฟเวอร์จาก /api/v1/health (Asia/Bangkok) โดยไม่อิงเวลาเครื่องผู้ใช้
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await getServerTime()
        if (!cancelled && res?.time) {
          const parsed = parseServerIsoTime(res.time)
          if (parsed) setClock(parsed)
        }
      } catch {
        // คงค่า initialServerTime หากเรียก health ไม่สำเร็จ
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // เดินนาฬิกาด้วยคณิตศาสตร์จำนวนเต็มทุก 1 วินาที (Display Only)
  useEffect(() => {
    const timer = setInterval(() => {
      setClock((prev) => tickServerTime(prev))
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  // ปิด popup เงื่อนไขด้วย Escape
  useEffect(() => {
    if (!showConditionsModal) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setShowConditionsModal(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showConditionsModal])

  // อ่านพิกัดเพื่อแสดงระยะห่างจากจุด check in · showError: แสดงกล่องแจ้งปัญหาด้วย (เฉพาะเมื่อผู้ใช้กดเอง)
  const checkGps = useCallback(async ({ showError = false } = {}) => {
    setCheckingSignal(true)
    setGpsState((prev) => ({ ...prev, status: 'checking' }))
    if (showError) setActionError(null)
    try {
      const pos = await getCurrentGpsPosition()
      setGpsState({ status: 'ready', pos, errorMessage: null })
    } catch (err) {
      const mapped = toMappedError(err)
      setGpsState({ status: 'error', pos: null, errorMessage: mapped.message })
      if (showError) setActionError(mapped)
    } finally {
      setCheckingSignal(false)
    }
  }, [])

  const handleCheckSignal = useCallback(() => checkGps({ showError: true }), [checkGps])

  // ยังไม่ check in: อ่านตำแหน่งให้อัตโนมัติเมื่อเปิดการ์ด เพื่อให้เห็นสถานะข้อ 2 ก่อนกดปุ่ม
  // ตั้งค่าเฉพาะตอนได้ผลจาก GPS (ระบบภายนอก) และไม่แสดงกล่องแจ้งปัญหา เพราะผู้ใช้ยังไม่ได้กดอะไร
  useEffect(() => {
    if (!needsGpsCheck) return undefined
    let cancelled = false
    getCurrentGpsPosition()
      .then((pos) => {
        if (!cancelled) setGpsState({ status: 'ready', pos, errorMessage: null })
      })
      .catch((err) => {
        if (!cancelled) setGpsState({ status: 'error', pos: null, errorMessage: toMappedError(err).message })
      })
    return () => {
      cancelled = true
    }
  }, [needsGpsCheck])

  const handleCheckIn = useCallback(async () => {
    setSubmitting(true)
    setActionError(null)
    setSuccessMsg('')
    try {
      let pos = {}
      if (!isWfh) {
        pos = await getCurrentGpsPosition()
        setGpsState({ status: 'ready', pos, errorMessage: null })
      }
      const res = await checkIn(pos)
      setSuccessMsg(t('checkInCard.checkInSuccess'))
      onAttendanceUpdated?.(res)
    } catch (err) {
      if (['GPS_PERMISSION_DENIED', 'GPS_UNAVAILABLE', 'GPS_TIMEOUT'].includes(err?.code)) {
        setGpsState({ status: 'error', pos: null, errorMessage: toMappedError(err).message })
      }
      setActionError(toMappedError(err))
    } finally {
      setSubmitting(false)
    }
  }, [onAttendanceUpdated, isWfh, t])

  const handleCheckOut = useCallback(async () => {
    setSubmitting(true)
    setActionError(null)
    setSuccessMsg('')
    try {
      // check out ไม่ตรวจ Wi-Fi และ GPS (ยืนยัน 10 ธ.ค. 2569) จึงไม่ขอตำแหน่ง ผู้ใช้ที่ปิดสิทธิ์ GPS หรืออยู่นอกบริษัทก็ check out ได้
      const res = await checkOut()
      setShowCheckOutConfirm(false)
      setSuccessMsg(t('checkInCard.checkOutSuccess'))
      onAttendanceUpdated?.(res)
    } catch (err) {
      setShowCheckOutConfirm(false)
      setActionError(toMappedError(err))
    } finally {
      setSubmitting(false)
    }
  }, [onAttendanceUpdated, t])

  // เปิดปุ่มตามเวลาเปิดรับที่ Super admin ตั้ง (Backend ตรวจซ้ำเสมอ ปุ่มนี้ช่วยให้ผู้ใช้ไม่กดก่อนเวลา)
  const nowSec = clock ? clock.hours * 3600 + clock.minutes * 60 + clock.seconds : null
  const checkinOpenSec = toSeconds(rules?.checkin_open_time)
  const checkoutOpenSec = toSeconds(rules?.checkout_open_time)
  const beforeCheckinOpen = nowSec !== null && checkinOpenSec !== null && nowSec < checkinOpenSec
  const beforeCheckoutOpen = nowSec !== null && checkoutOpenSec !== null && nowSec < checkoutOpenSec

  const hasCheckedIn = Boolean(today?.check_in_at)
  const hasCheckedOut = Boolean(today?.check_out_at)
  const statusKey = STATUS_VARIANTS[today?.status] ? today.status : 'not_checked_in'
  const dateDisplay = formatDate(today?.work_date || clock?.dateIso)

  const workScheduleText =
    rules?.work_in_time && rules?.work_out_time
      ? t('checkInCard.scheduleWithTime', { in: rules.work_in_time, out: rules.work_out_time })
      : t('checkInCard.scheduleDefault')

  const radiusText =
    typeof rules?.radius_m === 'number'
      ? t('checkInCard.radiusSet', { m: rules.radius_m })
      : t('checkInCard.radiusDefault')

  // สถานะข้อ 2: check in แล้ว = ผ่าน (Backend ตรวจพิกัดและรัศมีแล้ว) · ก่อน check in คำนวณจากพิกัดปัจจุบันกับจุด check in
  const nearest = nearestLocation(gpsState.pos, rules?.checkin_locations)
  const accuracyText = gpsState.pos?.accuracy_m ? t('checkInCard.accuracyPart', { m: gpsState.pos.accuracy_m }) : ''
  const gpsCondition = (() => {
    if (isWfh) {
      return { variant: 'success', label: t('checkInCard.notRequired'), detail: t('checkInCard.wfhGpsDetail') }
    }
    if (today?.check_in_at) {
      return { variant: 'success', label: t('checkInCard.passed'), detail: t('checkInCard.gpsPassedDetail', { radius: radiusText }) }
    }
    if (gpsState.status === 'checking') {
      return { variant: 'neutral', label: t('checkInCard.gpsChecking'), detail: t('checkInCard.gpsReadingDetail') }
    }
    if (gpsState.status === 'error') {
      return { variant: 'danger', label: t('checkInCard.failed'), detail: gpsState.errorMessage || t('checkInCard.gpsErrorDetail') }
    }
    if (gpsState.status === 'ready' && nearest) {
      return nearest.inside
        ? { variant: 'success', label: t('checkInCard.gpsInside'), detail: t('checkInCard.gpsInsideDetail', { name: nearest.name, distance: nearest.distance, radius: nearest.radius_m, accuracy: accuracyText }) }
        : { variant: 'danger', label: t('checkInCard.gpsOutside'), detail: t('checkInCard.gpsOutsideDetail', { name: nearest.name, distance: nearest.distance, radius: nearest.radius_m, accuracy: accuracyText }) }
    }
    if (gpsState.status === 'ready') {
      return { variant: 'info', label: t('checkInCard.gpsReadOk'), detail: t('checkInCard.gpsReadOkDetail', { radius: radiusText, accuracy: accuracyText }) }
    }
    return { variant: 'neutral', label: t('checkInCard.pendingCheck'), detail: radiusText }
  })()

  // สรุปเวลาเข้า-ออกและชั่วโมงทำงานรวม (ยังไม่ check out นับถึงเวลาเซิร์ฟเวอร์ปัจจุบัน)
  const checkInHm = extractHm(today?.check_in_at)
  const checkOutHm = extractHm(today?.check_out_at)
  const totalWorkingText = useMemo(() => {
    const start = hmToMinutes(checkInHm)
    if (start === null) return '-'
    const end = hmToMinutes(checkOutHm) ?? (clock ? clock.hours * 60 + clock.minutes : null)
    if (end === null || end < start) return '-'
    return t('checkInCard.duration', { h: Math.floor((end - start) / 60), m: String((end - start) % 60).padStart(2, '0') })
  }, [checkInHm, checkOutHm, clock, t])

  return (
    <section className="att-card att-card--checkin" aria-label={t('checkInCard.ariaLabel')}>
      <div className="att-card__header">
        <div>
          <h2 className="att-card__title">{t('checkInCard.title')}</h2>
          <p className="att-card__desc">{workScheduleText}</p>
        </div>
        <div className="att-card__header-actions">
          <button
            type="button"
            className="att-btn att-btn--secondary att-btn--sm"
            onClick={() => setShowConditionsModal(true)}
          >
            {t('checkInCard.conditionsBtn')}
          </button>
        </div>
      </div>

      {isHoliday && (
        <div className="att-banner att-banner--info" role="status">
          <span>
            {holidayName
              ? t('checkInCard.holidayNoticeNamed', { name: holidayName })
              : t('checkInCard.holidayNotice')}
          </span>
        </div>
      )}

      <Toast message={successMsg} onClose={() => setSuccessMsg('')} />

      <div className="att-clock-row">
        <div className="att-clock-main-row">
          <span className="att-clock-label">{t('checkInCard.todayAttendance')}</span>
          <span className="att-clock-value" aria-live="off">
            {dateDisplay}
          </span>
        </div>

        <div className="att-clock-bottom-row">
          <div className="att-clock-box">
            <span className="att-clock-date" aria-live="off">
              {hasCheckedIn && hasCheckedOut
                ? `${checkInHm || today.check_in_at} - ${checkOutHm || today.check_out_at}`
                : hasCheckedIn
                  ? `${checkInHm || today.check_in_at} - ${t('checkInCard.nowLabel')}`
                  : formatServerClock(clock)}
            </span>
            <span className="att-clock-sub">
              {t('checkInCard.todayStatus')}{' '}
              {isHoliday ? (
                <StatusBadge variant="info" label={t('checkInCard.holidayBadge')} />
              ) : (
                <StatusBadge variant={STATUS_VARIANTS[statusKey]} label={t(`attendance.status.${statusKey}`)} />
              )}
            </span>
          </div>

          <div className="att-clock-actions">
            {isHoliday ? (
              <>
                <button type="button" className="att-btn att-btn--primary" disabled title={t('checkInCard.holidayClosed')}>
                  {t('checkInCard.holidayClosed')}
                </button>
                <button type="button" className="att-btn att-btn--secondary" disabled title={t('checkInCard.holidayClosed')}>
                  {t('checkInCard.checkOutBtn')}
                </button>
              </>
            ) : !hasCheckedIn ? (
              <>
                <button
                  type="button"
                  className="att-btn att-btn--primary"
                  disabled={submitting || beforeCheckinOpen}
                  onClick={handleCheckIn}
                  title={beforeCheckinOpen ? t('checkInCard.checkInOpensTitle', { time: rules.checkin_open_time }) : undefined}
                >
                  {submitting
                    ? t('checkInCard.saving')
                    : beforeCheckinOpen
                      ? t('checkInCard.checkInOpensAt', { time: rules.checkin_open_time })
                      : t('checkInCard.checkInBtn')}
                </button>
                <button type="button" className="att-btn att-btn--secondary" disabled>
                  {t('checkInCard.checkOutBtn')}
                </button>
              </>
            ) : !hasCheckedOut ? (
              <>
                <button type="button" className="att-btn att-btn--secondary" disabled>
                  {t('checkInCard.checkedInCompact', { time: checkInHm || today.check_in_at })}
                </button>
                <button
                  type="button"
                  className="att-btn att-btn--checkout"
                  disabled={submitting || beforeCheckoutOpen}
                  onClick={() => setShowCheckOutConfirm(true)}
                  title={beforeCheckoutOpen ? t('checkInCard.checkOutOpensTitle', { time: rules.checkout_open_time }) : undefined}
                >
                  {submitting
                    ? t('checkInCard.saving')
                    : beforeCheckoutOpen
                      ? t('checkInCard.checkOutOpensAt', { time: rules.checkout_open_time })
                      : t('checkInCard.checkOutBtn')}
                </button>
              </>
            ) : (
              <>
                <button type="button" className="att-btn att-btn--secondary" disabled>
                  {t('checkInCard.checkedInCompact', { time: checkInHm || today.check_in_at })}
                </button>
                <button type="button" className="att-btn att-btn--secondary" disabled>
                  {t('checkInCard.checkedOutCompact', { time: checkOutHm || today.check_out_at })}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* สรุปชั่วโมงทำงานรวม */}
      <div className="att-summary-kpi-grid">
        <div className="att-mini-kpi">
          <span className="att-mini-kpi__label">{t('checkInCard.totalHours')}</span>
          <span className="att-mini-kpi__value">{totalWorkingText}</span>
        </div>
      </div>

      {actionError && (
        <div className="att-recovery-box" role="alert">
          <p className="att-recovery-box__title">{t('checkInCard.errorTitle', { code: actionError.code })}</p>
          <p className="att-recovery-box__msg">{actionError.message}</p>
          <div className="att-recovery-box__actions">
            <button
              type="button"
              className="att-btn att-btn--secondary att-btn--sm"
              disabled={checkingSignal}
              onClick={handleCheckSignal}
            >
              {checkingSignal ? t('checkInCard.checkingSignal') : t('checkInCard.recheckSignal')}
            </button>
            {typeof onRequestCorrection === 'function' && (
              <button
                type="button"
                className="att-btn att-btn--primary att-btn--sm"
                onClick={() => onRequestCorrection(today)}
              >
                {t('checkInCard.requestCorrection')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* popup เงื่อนไข check in: Wi‑Fi + GPS (WFH ไม่ตรวจ) และกติกาเวลา · ข้อมูลเดิมย้ายมาจากตัวการ์ด */}
      {showConditionsModal && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowConditionsModal(false)
          }}
        >
          <div className="dialog-panel" role="dialog" aria-modal="true" aria-label={t('checkInCard.conditionsTitle')}>
            <h2 className="dialog-panel__title">{t('checkInCard.conditionsTitle')}</h2>
            <p className="dialog-panel__description">{t('checkInCard.conditionsDesc')}</p>

            <div className="att-cond-grid">
              <div className="att-cond-box">
                <div className="att-cond-box__top">
                  <span className="att-cond-box__label">{t('checkInCard.cond1Label')}</span>
                  <StatusBadge
                    variant={isWfh || today?.wifi_verified ? 'success' : 'warning'}
                    label={isWfh ? t('checkInCard.notRequired') : today?.wifi_verified ? t('checkInCard.passed') : t('checkInCard.pendingCheck')}
                  />
                </div>
                <p className="att-cond-box__detail">
                  {isWfh ? t('checkInCard.wfhNetworkDetail') : today?.office_location_name || t('checkInCard.officeNetwork')}
                  {!isWfh && today?.wifi_ip_masked ? ` (${today.wifi_ip_masked})` : ''}
                </p>
              </div>

              <div className="att-cond-box">
                <div className="att-cond-box__top">
                  <span className="att-cond-box__label">{t('checkInCard.cond2Label')}</span>
                  <StatusBadge variant={gpsCondition.variant} label={gpsCondition.label} />
                </div>
                <p className="att-cond-box__detail">{gpsCondition.detail}</p>
                {!today?.check_in_at && !isWfh && (
                  <button
                    type="button"
                    className="att-btn att-btn--secondary att-btn--sm"
                    disabled={checkingSignal}
                    onClick={handleCheckSignal}
                  >
                    {checkingSignal ? t('checkInCard.checkingSignal') : t('checkInCard.recheckLocation')}
                  </button>
                )}
              </div>
            </div>

            <p className="att-card__footer-note">
              {rules?.checkin_open_time && rules?.late_cutoff_time
                ? t('checkInCard.footerRule', {
                    open: rules.checkin_open_time,
                    cutoff: rules.late_cutoff_time,
                    checkoutPart: rules.checkout_open_time
                      ? t('checkInCard.footerCheckoutPart', { time: rules.checkout_open_time })
                      : '',
                  })
                : t('checkInCard.footerFallback')}
            </p>

            <div className="dialog-panel__actions">
              <button type="button" className="btn btn-secondary" onClick={() => setShowConditionsModal(false)}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={showCheckOutConfirm}
        title={t('checkInCard.checkOutConfirmTitle')}
        description={t('checkInCard.checkOutConfirmDesc', {
          now: formatServerClock(clock).slice(0, 5),
          checkIn: checkInHm || today?.check_in_at || '-',
        })}
        confirmLabel={t('checkInCard.checkOutConfirmBtn')}
        cancelLabel={t('checkInCard.checkOutCancelBtn')}
        variant="primary"
        loading={submitting}
        onConfirm={handleCheckOut}
        onCancel={() => setShowCheckOutConfirm(false)}
      />
    </section>
  )
}
