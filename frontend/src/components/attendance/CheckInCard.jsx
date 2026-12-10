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
  const [gpsState, setGpsState] = useState({ status: 'idle', distance_m: today?.gps_distance_m ?? null })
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

  const handleCheckSignal = useCallback(async () => {
    setCheckingSignal(true)
    setActionError(null)
    try {
      const pos = await getCurrentGpsPosition()
      setGpsState({ status: 'ready', distance_m: pos.accuracy_m })
    } catch (err) {
      setGpsState({ status: 'error', distance_m: null })
      setActionError(toMappedError(err))
    } finally {
      setCheckingSignal(false)
    }
  }, [])

  const handleCheckIn = useCallback(async () => {
    setSubmitting(true)
    setActionError(null)
    setSuccessMsg('')
    try {
      const pos = await getCurrentGpsPosition()
      setGpsState({ status: 'ready', distance_m: pos.accuracy_m })
      const res = await checkIn(pos)
      setSuccessMsg('บันทึกเวลาเข้างานเรียบร้อยแล้ว')
      onAttendanceUpdated?.(res)
    } catch (err) {
      if (['GPS_PERMISSION_DENIED', 'GPS_UNAVAILABLE', 'GPS_TIMEOUT'].includes(err?.code)) {
        setGpsState({ status: 'error', distance_m: null })
      }
      setActionError(toMappedError(err))
    } finally {
      setSubmitting(false)
    }
  }, [onAttendanceUpdated])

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
              variant={today?.wifi_verified ? 'success' : 'warning'}
              label={today?.wifi_verified ? 'ผ่าน' : 'รอตรวจสอบ'}
            />
          </div>
          <p className="att-cond-box__detail">
            {today?.office_location_name || 'เครือข่ายสำนักงาน'}
            {today?.wifi_ip_masked ? ` (${today.wifi_ip_masked})` : ''}
          </p>
        </div>

        <div className="att-cond-box">
          <div className="att-cond-box__top">
            <span className="att-cond-box__label">เงื่อนไข check in ข้อ 2 · ระยะห่าง GPS</span>
            <StatusBadge
              variant={
                gpsState.status === 'error'
                  ? 'danger'
                  : gpsState.status === 'ready' || typeof today?.gps_distance_m === 'number'
                    ? 'success'
                    : 'neutral'
              }
              label={
                gpsState.status === 'error'
                  ? 'ไม่ผ่าน'
                  : gpsState.status === 'ready' || typeof today?.gps_distance_m === 'number'
                    ? 'พร้อมใช้งาน'
                    : 'รอตรวจสอบ'
              }
            />
          </div>
          <p className="att-cond-box__detail">
            {typeof gpsState.distance_m === 'number'
              ? `ความแม่นยำประมาณ ${gpsState.distance_m} ม. · ${radiusText}`
              : radiusText}
          </p>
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
