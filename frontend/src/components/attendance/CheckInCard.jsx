import { useCallback, useEffect, useState } from 'react'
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
import { StatusBadge } from '../common/index.js'

function toSeconds(time) {
  const match = String(time || '').match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/)
  if (!match) return null
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] || 0)
}

const STATUS_VARIANTS = {
  on_time: 'success',
  late: 'warning',
  absent_half_morning: 'danger',
  absent: 'danger',
  exempted: 'info',
  on_leave: 'info',
  not_checked_in: 'neutral',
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
  const [gpsState, setGpsState] = useState({
    status: 'idle',
    distance_m: today?.gps_distance_m ?? null,
  })
  const [actionError, setActionError] = useState(null)
  const [successMsg, setSuccessMsg] = useState('')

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
        // Keep initialServerTime if health check fails
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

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
      setSuccessMsg(t('checkInCard.checkInSuccess'))
      onAttendanceUpdated?.(res)
    } catch (err) {
      if (['GPS_PERMISSION_DENIED', 'GPS_UNAVAILABLE', 'GPS_TIMEOUT'].includes(err?.code)) {
        setGpsState({ status: 'error', distance_m: null })
      }
      setActionError(toMappedError(err))
    } finally {
      setSubmitting(false)
    }
  }, [onAttendanceUpdated, t])

  const handleCheckOut = useCallback(async () => {
    setSubmitting(true)
    setActionError(null)
    setSuccessMsg('')
    try {
      const res = await checkOut()
      setSuccessMsg(t('checkInCard.checkOutSuccess'))
      onAttendanceUpdated?.(res)
    } catch (err) {
      setActionError(toMappedError(err))
    } finally {
      setSubmitting(false)
    }
  }, [onAttendanceUpdated, t])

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

  const checkoutPart = rules?.checkout_open_time
    ? t('checkInCard.footerCheckoutPart', { time: rules.checkout_open_time })
    : ''

  return (
    <section className="att-card" aria-label={t('checkInCard.ariaLabel')}>
      <div className="att-card__header">
        <div>
          <h2 className="att-card__title">{t('checkInCard.title')}</h2>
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
          <span className="att-clock-label">{t('checkInCard.serverClockLabel')}</span>
          <span className="att-clock-value" aria-live="off">
            {formatServerClock(clock)}
          </span>
          <span className="att-clock-sub">
            {t('checkInCard.todayStatus')}{' '}
            <StatusBadge
              variant={STATUS_VARIANTS[statusKey]}
              label={t(`attendance.status.${statusKey}`)}
            />
          </span>
        </div>

        <div className="att-clock-actions">
          {!hasCheckedIn ? (
            <button
              type="button"
              className="att-btn att-btn--primary"
              disabled={submitting || beforeCheckinOpen}
              onClick={handleCheckIn}
              title={
                beforeCheckinOpen
                  ? t('checkInCard.checkInOpensAt', { time: rules.checkin_open_time })
                  : undefined
              }
            >
              {submitting
                ? t('checkInCard.saving')
                : beforeCheckinOpen
                  ? t('checkInCard.checkInOpensAt', { time: rules.checkin_open_time })
                  : t('checkInCard.checkInBtn')}
            </button>
          ) : (
            <button type="button" className="att-btn att-btn--success" disabled>
              {t('checkInCard.checkedInAt', { time: today.check_in_at })}
            </button>
          )}

          <button
            type="button"
            className="att-btn att-btn--secondary"
            disabled={!hasCheckedIn || hasCheckedOut || submitting || beforeCheckoutOpen}
            onClick={handleCheckOut}
            title={
              beforeCheckoutOpen
                ? t('checkInCard.checkOutOpensAt', { time: rules.checkout_open_time })
                : undefined
            }
          >
            {hasCheckedOut
              ? t('checkInCard.checkedOutAt', { time: today.check_out_at })
              : submitting && hasCheckedIn
                ? t('checkInCard.saving')
                : hasCheckedIn && beforeCheckoutOpen
                  ? t('checkInCard.checkOutOpensAt', { time: rules.checkout_open_time })
                  : t('checkInCard.checkOutBtn')}
          </button>
        </div>
      </div>

      <div className="att-cond-grid">
        <div className="att-cond-box">
          <div className="att-cond-box__top">
            <span className="att-cond-box__label">{t('checkInCard.cond1Label')}</span>
            <StatusBadge
              variant={today?.wifi_verified ? 'success' : 'warning'}
              label={today?.wifi_verified ? t('checkInCard.passed') : t('checkInCard.pendingCheck')}
            />
          </div>
          <p className="att-cond-box__detail">
            {today?.office_location_name || t('checkInCard.officeNetwork')}
            {today?.wifi_ip_masked ? ` (${today.wifi_ip_masked})` : ''}
          </p>
        </div>

        <div className="att-cond-box">
          <div className="att-cond-box__top">
            <span className="att-cond-box__label">{t('checkInCard.cond2Label')}</span>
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
                  ? t('checkInCard.failed')
                  : gpsState.status === 'ready' || typeof today?.gps_distance_m === 'number'
                    ? t('checkInCard.ready')
                    : t('checkInCard.pendingCheck')
              }
            />
          </div>
          <p className="att-cond-box__detail">
            {typeof gpsState.distance_m === 'number'
              ? t('checkInCard.accuracyWithRadius', { m: gpsState.distance_m, radius: radiusText })
              : radiusText}
          </p>
        </div>
      </div>

      {actionError && (
        <div className="att-recovery-box" role="alert">
          <p className="att-recovery-box__title">
            {t('checkInCard.errorTitle', { code: actionError.code })}
          </p>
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

      <p className="att-card__footer-note">
        {rules?.checkin_open_time && rules?.late_cutoff_time
          ? t('checkInCard.footerRule', {
              open: rules.checkin_open_time,
              cutoff: rules.late_cutoff_time,
              checkoutPart,
            })
          : t('checkInCard.footerFallback')}
      </p>
    </section>
  )
}
