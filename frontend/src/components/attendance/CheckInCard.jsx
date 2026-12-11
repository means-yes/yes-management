import { useCallback, useEffect, useState } from 'react'
import {
  checkIn,
  checkOut,
  formatServerClock,
  formatThaiDate,
  getCurrentGpsPosition,
  getServerTime,
  parseServerIsoTime,
  tickServerTime,
  toMappedError,
} from '../../api/attendance.js'
import { StatusBadge } from '../common/index.js'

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

const STATUS_BADGE_MAP = {
  on_time: { variant: 'success', label: 'มาตรงเวลา' },
  late: { variant: 'warning', label: 'สาย' },
  absent_half_morning: { variant: 'danger', label: 'ขาดครึ่งเช้า' },
  absent: { variant: 'danger', label: 'ขาดงาน' },
  exempted: { variant: 'info', label: 'ยกเว้นสายแล้ว' },
  on_leave: { variant: 'info', label: 'ลา' },
  not_checked_in: { variant: 'neutral', label: 'ยังไม่ลงเวลา' },
}

export default function CheckInCard({
  today,
  rules,
  initialServerTime,
  onAttendanceUpdated,
  onRequestCorrection,
}) {
  const [clock, setClock] = useState(() => parseServerIsoTime(initialServerTime))
  const [submitting, setSubmitting] = useState(false)
  const [checkingSignal, setCheckingSignal] = useState(false)
  // ข้อ 2 · GPS ก่อน check in: idle / checking / ready (มีพิกัด) / error · หลัง check in ใช้ผลที่ Backend ตรวจแล้ว
  // ยังไม่ check in: เริ่มที่ "กำลังตรวจสอบ" แล้ว effect ด้านล่างอ่านพิกัดให้อัตโนมัติ
  // Work From Home: Backend ไม่ตรวจ Wi-Fi และ GPS จึงไม่ต้องขอตำแหน่ง
  const isWfh = rules?.work_place === 'wfh'
  const needsGpsCheck = !today?.check_in_at && !isWfh
  const [gpsState, setGpsState] = useState(() => ({
    status: needsGpsCheck ? 'checking' : 'idle',
    pos: null,
    errorMessage: null,
  }))
  const [actionError, setActionError] = useState(null)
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
      setSuccessMsg('บันทึกเวลาเข้างานเรียบร้อยแล้ว')
      onAttendanceUpdated?.(res)
    } catch (err) {
      if (['GPS_PERMISSION_DENIED', 'GPS_UNAVAILABLE', 'GPS_TIMEOUT'].includes(err?.code)) {
        setGpsState({ status: 'error', pos: null, errorMessage: toMappedError(err).message })
      }
      setActionError(toMappedError(err))
    } finally {
      setSubmitting(false)
    }
  }, [onAttendanceUpdated, isWfh])

  const handleCheckOut = useCallback(async () => {
    setSubmitting(true)
    setActionError(null)
    setSuccessMsg('')
    try {
      // check out ไม่ตรวจ Wi-Fi และ GPS (ยืนยัน 10 ธ.ค. 2569) จึงไม่ขอตำแหน่ง ผู้ใช้ที่ปิดสิทธิ์ GPS หรืออยู่นอกบริษัทก็ check out ได้
      const res = await checkOut()
      setSuccessMsg('บันทึกเวลาออกงานเรียบร้อยแล้ว')
      onAttendanceUpdated?.(res)
    } catch (err) {
      setActionError(toMappedError(err))
    } finally {
      setSubmitting(false)
    }
  }, [onAttendanceUpdated])

  // เปิดปุ่มตามเวลาเปิดรับที่ Super admin ตั้ง (Backend ตรวจซ้ำเสมอ ปุ่มนี้ช่วยให้ผู้ใช้ไม่กดก่อนเวลา)
  const nowSec = clock ? clock.hours * 3600 + clock.minutes * 60 + clock.seconds : null
  const checkinOpenSec = toSeconds(rules?.checkin_open_time)
  const checkoutOpenSec = toSeconds(rules?.checkout_open_time)
  const beforeCheckinOpen = nowSec !== null && checkinOpenSec !== null && nowSec < checkinOpenSec
  const beforeCheckoutOpen = nowSec !== null && checkoutOpenSec !== null && nowSec < checkoutOpenSec

  const hasCheckedIn = Boolean(today?.check_in_at)
  const hasCheckedOut = Boolean(today?.check_out_at)
  const statusInfo = STATUS_BADGE_MAP[today?.status] || STATUS_BADGE_MAP.not_checked_in
  const dateDisplay = formatThaiDate(today?.work_date || clock?.dateIso)

  const workScheduleText =
    rules?.work_in_time && rules?.work_out_time
      ? `เวลาทำงาน ${rules.work_in_time}–${rules.work_out_time} น. (เวลาเซิร์ฟเวอร์)`
      : 'เวลาทำงานตามกติกาบริษัท (เวลาเซิร์ฟเวอร์)'

  const radiusText =
    typeof rules?.radius_m === 'number' ? `รัศมีที่กำหนด ${rules.radius_m} เมตร` : 'ตามรัศมีสำนักงานที่กำหนด'

  // สถานะข้อ 2: check in แล้ว = ผ่าน (Backend ตรวจพิกัดและรัศมีแล้ว) · ก่อน check in คำนวณจากพิกัดปัจจุบันกับจุด check in
  const nearest = nearestLocation(gpsState.pos, rules?.checkin_locations)
  const accuracyText = gpsState.pos?.accuracy_m ? ` · ความแม่นยำ ±${gpsState.pos.accuracy_m} ม.` : ''
  const gpsCondition = (() => {
    if (isWfh) {
      return { variant: 'success', label: 'ไม่ต้องตรวจ', detail: 'Work From Home · check in ได้จากทุกที่ แต่ยังคิดสายตามกติกาบริษัท' }
    }
    if (today?.check_in_at) {
      return { variant: 'success', label: 'ผ่าน', detail: `ผ่านการตรวจตำแหน่งตอน check in · ${radiusText}` }
    }
    if (gpsState.status === 'checking') {
      return { variant: 'neutral', label: 'กำลังตรวจสอบ', detail: 'กำลังอ่านตำแหน่ง GPS ของอุปกรณ์...' }
    }
    if (gpsState.status === 'error') {
      return { variant: 'danger', label: 'ไม่ผ่าน', detail: gpsState.errorMessage || 'ไม่สามารถอ่านตำแหน่ง GPS ได้' }
    }
    if (gpsState.status === 'ready' && nearest) {
      return nearest.inside
        ? { variant: 'success', label: 'อยู่ในรัศมี', detail: `ห่างจาก ${nearest.name} ประมาณ ${nearest.distance} ม. (รัศมี ${nearest.radius_m} ม.)${accuracyText}` }
        : { variant: 'danger', label: 'นอกรัศมี', detail: `ห่างจาก ${nearest.name} ประมาณ ${nearest.distance} ม. เกินรัศมี ${nearest.radius_m} ม.${accuracyText}` }
    }
    if (gpsState.status === 'ready') {
      return { variant: 'info', label: 'อ่านตำแหน่งได้', detail: `ระบบจะตรวจรัศมีตอน check in · ${radiusText}${accuracyText}` }
    }
    return { variant: 'neutral', label: 'รอตรวจสอบ', detail: radiusText }
  })()

  return (
    <section className="att-card" aria-label="การ์ดลงเวลาประจำวัน">
      <div className="att-card__header">
        <div>
          <h2 className="att-card__title">ลงเวลาประจำวัน</h2>
          <p className="att-card__desc">{workScheduleText}</p>
        </div>
        <StatusBadge variant="info" label={dateDisplay} showDot={false} />
      </div>

      {successMsg && (
        <div className="att-banner att-banner--success" role="status" aria-live="polite">
          <span>{successMsg}</span>
        </div>
      )}

      <div className="att-clock-row">
        <div className="att-clock-box">
          <span className="att-clock-label">เวลาเซิร์ฟเวอร์ปัจจุบัน (Asia/Bangkok)</span>
          <span className="att-clock-value" aria-live="off">
            {formatServerClock(clock)}
          </span>
          <span className="att-clock-sub">
            สถานะวันนี้: <StatusBadge variant={statusInfo.variant} label={statusInfo.label} />
          </span>
        </div>

        <div className="att-clock-actions">
          {!hasCheckedIn ? (
            <button
              type="button"
              className="att-btn att-btn--primary"
              disabled={submitting || beforeCheckinOpen}
              onClick={handleCheckIn}
              title={beforeCheckinOpen ? `เปิดรับ check in ตั้งแต่ ${rules.checkin_open_time} น.` : undefined}
            >
              {submitting
                ? 'กำลังบันทึก...'
                : beforeCheckinOpen
                  ? `เช็คอินได้ตั้งแต่ ${rules.checkin_open_time} น.`
                  : 'เช็คอินเข้างาน'}
            </button>
          ) : (
            <button type="button" className="att-btn att-btn--success" disabled>
              เช็คอินแล้ว ({today.check_in_at} น.)
            </button>
          )}

          <button
            type="button"
            className="att-btn att-btn--secondary"
            disabled={!hasCheckedIn || hasCheckedOut || submitting || beforeCheckoutOpen}
            onClick={handleCheckOut}
            title={beforeCheckoutOpen ? `check out ได้ตั้งแต่ ${rules.checkout_open_time} น.` : undefined}
          >
            {hasCheckedOut
              ? `เช็คเอาต์แล้ว (${today.check_out_at} น.)`
              : submitting && hasCheckedIn
                ? 'กำลังบันทึก...'
                : hasCheckedIn && beforeCheckoutOpen
                  ? `เช็คเอาต์ได้ตั้งแต่ ${rules.checkout_open_time} น.`
                  : 'เช็คเอาต์ออกงาน (ไม่บังคับ)'}
          </button>
        </div>
      </div>

      <div className="att-cond-grid">
        <div className="att-cond-box">
          <div className="att-cond-box__top">
            <span className="att-cond-box__label">เงื่อนไข check in ข้อ 1 · Wi-Fi IP บริษัท</span>
            <StatusBadge
              variant={isWfh || today?.wifi_verified ? 'success' : 'warning'}
              label={isWfh ? 'ไม่ต้องตรวจ' : today?.wifi_verified ? 'ผ่าน' : 'รอตรวจสอบ'}
            />
          </div>
          <p className="att-cond-box__detail">
            {isWfh ? 'Work From Home · ไม่ต้องเชื่อมต่อ Wi‑Fi ของบริษัท' : today?.office_location_name || 'เครือข่ายสำนักงาน'}
            {!isWfh && today?.wifi_ip_masked ? ` (${today.wifi_ip_masked})` : ''}
          </p>
        </div>

        <div className="att-cond-box">
          <div className="att-cond-box__top">
            <span className="att-cond-box__label">เงื่อนไข check in ข้อ 2 · ระยะห่าง GPS</span>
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
              {checkingSignal ? 'กำลังตรวจสอบ...' : 'ตรวจสอบตำแหน่งอีกครั้ง'}
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div className="att-recovery-box" role="alert">
          <p className="att-recovery-box__title">ไม่สามารถลงเวลาได้ ({actionError.code})</p>
          <p className="att-recovery-box__msg">{actionError.message}</p>
          <div className="att-recovery-box__actions">
            <button
              type="button"
              className="att-btn att-btn--secondary att-btn--sm"
              disabled={checkingSignal}
              onClick={handleCheckSignal}
            >
              {checkingSignal ? 'กำลังตรวจสอบ...' : 'ตรวจสอบสัญญาณอีกครั้ง'}
            </button>
            {typeof onRequestCorrection === 'function' && (
              <button
                type="button"
                className="att-btn att-btn--primary att-btn--sm"
                onClick={() => onRequestCorrection(today)}
              >
                ขอแก้ไขเวลา
              </button>
            )}
          </div>
        </div>
      )}

      <p className="att-card__footer-note">
        {rules?.checkin_open_time && rules?.late_cutoff_time
          ? `เปิดรับ check in ตั้งแต่ ${rules.checkin_open_time} น. · เกณฑ์ขาดครึ่งเช้าตั้งแต่ ${rules.late_cutoff_time} น.${rules.checkout_open_time ? ` · check out ได้ตั้งแต่ ${rules.checkout_open_time} น. โดยไม่ต้องอยู่ในเครือข่ายหรือพื้นที่บริษัท` : ''} · ระบบอ้างอิงเวลาจากเซิร์ฟเวอร์เท่านั้น`
          : 'ระบบอ้างอิงเวลาและกติกาการลงเวลาจากเซิร์ฟเวอร์เท่านั้น'}
      </p>
    </section>
  )
}
