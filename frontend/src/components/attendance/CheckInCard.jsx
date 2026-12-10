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
import { formatDate } from '../../pages/attendanceFormat.js'
import { StatusBadge } from '../common/index.js'

const STATUS_BADGE_MAP = {
  on_time: { variant: 'success', label: 'On Time' },
  late: { variant: 'warning', label: 'Late' },
  absent_half_morning: { variant: 'danger', label: 'Half-day Absent' },
  absent: { variant: 'danger', label: 'Absent' },
  exempted: { variant: 'info', label: 'Late Exempted' },
  on_leave: { variant: 'info', label: 'On Leave' },
  not_checked_in: { variant: 'neutral', label: 'Not Checked In' },
}

function extractHm(value) {
  if (!value) return null
  const str = String(value).trim()
  const isoMatch = str.match(/[T ](\d{2}):(\d{2})/)
  if (isoMatch) return `${isoMatch[1]}:${isoMatch[2]}`
  const hmMatch = str.match(/^(\d{2}):(\d{2})/)
  if (hmMatch) return `${hmMatch[1]}:${hmMatch[2]}`
  return null
}

function toMinutes(hm) {
  if (!hm) return null
  const [h, m] = hm.split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return null
  return h * 60 + m
}

function formatDuration(totalMinutes) {
  if (totalMinutes === null || totalMinutes < 0) return '-'
  const h = Math.floor(totalMinutes / 60)
  const m = totalMinutes % 60
  return `${h}h ${String(m).padStart(2, '0')}m`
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
  const [gpsState, setGpsState] = useState({
    status: 'idle',
    distance_m: today?.gps_distance_m ?? null,
  })
  const [actionError, setActionError] = useState(null)
  const [successMsg, setSuccessMsg] = useState('')
  const [showConditionsModal, setShowConditionsModal] = useState(false)

  // Sync server time (Asia/Bangkok)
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

  // Tick server clock every 1 second
  useEffect(() => {
    const timer = setInterval(() => {
      setClock((prev) => tickServerTime(prev))
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  // Close conditions popup on Escape
  useEffect(() => {
    if (!showConditionsModal) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setShowConditionsModal(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showConditionsModal])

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
      setSuccessMsg('Checked in successfully.')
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
      const pos = await getCurrentGpsPosition()
      const res = await checkOut(pos)
      setSuccessMsg('Checked out successfully.')
      onAttendanceUpdated?.(res)
    } catch (err) {
      setActionError(toMappedError(err))
    } finally {
      setSubmitting(false)
    }
  }, [onAttendanceUpdated])

  const checkInHm = extractHm(today?.check_in_at)
  const checkOutHm = extractHm(today?.check_out_at)
  const hasCheckedIn = Boolean(checkInHm)
  const hasCheckedOut = Boolean(checkOutHm)
  const statusInfo = STATUS_BADGE_MAP[today?.status] || STATUS_BADGE_MAP.not_checked_in
  const dateDisplay = formatDate(today?.work_date || clock?.dateIso)

  const totalWorkingText = useMemo(() => {
    const startMin = toMinutes(checkInHm)
    if (startMin === null) return '-'
    const endMin =
      toMinutes(checkOutHm) ??
      (clock ? clock.hour * 60 + clock.minute : null)
    if (endMin === null || endMin < startMin) return '-'
    return formatDuration(endMin - startMin)
  }, [checkInHm, checkOutHm, clock])

  const workScheduleText =
    rules?.work_in_time && rules?.work_out_time
      ? `Working Hours: ${rules.work_in_time} – ${rules.work_out_time} (Server Time)`
      : 'Standard Working Hours (Server Time)'

  const radiusText =
    typeof rules?.radius_m === 'number'
      ? `Allowed GPS radius: ${rules.radius_m} m`
      : 'Within office GPS radius'

  return (
    <section className="att-card" aria-label="Daily Attendance">
      <div className="att-card__header">
        <div>
          <h2 className="att-card__title">Daily Attendance</h2>
          <p className="att-card__desc">{workScheduleText}</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <StatusBadge variant="info" label={dateDisplay} showDot={false} />
          <button
            type="button"
            className="att-btn att-btn--secondary att-btn--sm"
            onClick={() => setShowConditionsModal(true)}
          >
            Check-in Conditions
          </button>
        </div>
      </div>

      {successMsg && (
        <div className="att-banner att-banner--success" role="status" aria-live="polite">
          <span>{successMsg}</span>
        </div>
      )}

      <div className="att-clock-row">
        <div className="att-clock-box">
          <span className="att-clock-label">Current Server Time (Asia/Bangkok)</span>
          <span
            className="att-clock-value"
            aria-live="off"
            style={{ fontSize: '1.625rem', lineHeight: 1.2 }}
          >
            {formatServerClock(clock)}
          </span>
          <span className="att-clock-sub">
            Today&apos;s Status: <StatusBadge variant={statusInfo.variant} label={statusInfo.label} />
          </span>
        </div>

        <div className="att-clock-actions">
          {!hasCheckedIn ? (
            <button
              type="button"
              className="att-btn att-btn--primary"
              disabled={submitting}
              onClick={handleCheckIn}
            >
              {submitting ? 'Checking in...' : 'Check In'}
            </button>
          ) : (
            <button type="button" className="att-btn att-btn--success" disabled>
              Checked In ({checkInHm})
            </button>
          )}

          <button
            type="button"
            className="att-btn att-btn--secondary"
            disabled={!hasCheckedIn || hasCheckedOut || submitting}
            onClick={handleCheckOut}
          >
            {hasCheckedOut
              ? `Checked Out (${checkOutHm})`
              : submitting && hasCheckedIn
                ? 'Checking out...'
                : 'Check Out'}
          </button>
        </div>
      </div>

      {/* Check-in / Check-out / Total Working Hours Summary */}
      <div
        className="att-mini-kpi-grid"
        style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', marginTop: 'var(--space-4)' }}
      >
        <div className="att-mini-kpi">
          <span className="att-mini-kpi__label">Check-in Time</span>
          <span className="att-mini-kpi__value">{checkInHm || '-'}</span>
        </div>
        <div className="att-mini-kpi">
          <span className="att-mini-kpi__label">Check-out Time</span>
          <span className="att-mini-kpi__value">{checkOutHm || '-'}</span>
        </div>
        <div className="att-mini-kpi">
          <span className="att-mini-kpi__label">Total Working Hours</span>
          <span className="att-mini-kpi__value att-mini-kpi__value--success">
            {totalWorkingText}
          </span>
        </div>
      </div>

      {actionError && (
        <div className="att-recovery-box" role="alert">
          <p className="att-recovery-box__title">Unable to record attendance ({actionError.code})</p>
          <p className="att-recovery-box__msg">{actionError.message}</p>
          <div className="att-recovery-box__actions">
            <button
              type="button"
              className="att-btn att-btn--secondary att-btn--sm"
              disabled={checkingSignal}
              onClick={handleCheckSignal}
            >
              {checkingSignal ? 'Checking GPS...' : 'Retry GPS Signal'}
            </button>
            {typeof onRequestCorrection === 'function' && (
              <button
                type="button"
                className="att-btn att-btn--primary att-btn--sm"
                onClick={() => onRequestCorrection(today)}
              >
                Request Time Correction
              </button>
            )}
          </div>
        </div>
      )}

      {/* Popup: Check-in Conditions (GPS Only for Phase 1) */}
      {showConditionsModal && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowConditionsModal(false)
          }}
        >
          <div
            className="dialog-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Check-in Conditions"
          >
            <h2 className="dialog-panel__title">Check-in Conditions</h2>
            <p className="dialog-panel__description">
              Attendance is verified using your device GPS location and server time.
            </p>

            <div className="att-cond-box" style={{ marginBottom: 'var(--space-4)' }}>
              <div className="att-cond-box__top">
                <span className="att-cond-box__label">GPS Verification</span>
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
                      ? 'Failed'
                      : gpsState.status === 'ready' || typeof today?.gps_distance_m === 'number'
                        ? 'Ready'
                        : 'Pending'
                  }
                />
              </div>
              <p className="att-cond-box__detail">
                {typeof gpsState.distance_m === 'number'
                  ? `Accuracy: ~${gpsState.distance_m} m · ${radiusText}`
                  : radiusText}
              </p>
            </div>

            <div className="att-rules-box" style={{ marginBottom: 'var(--space-4)' }}>
              <h3 className="att-rules-box__title">Attendance Rules</h3>
              <ul className="att-rules-list">
                <li>
                  Working Hours:{' '}
                  <strong>
                    {rules?.work_in_time && rules?.work_out_time
                      ? `${rules.work_in_time} – ${rules.work_out_time}`
                      : '-'}
                  </strong>
                </li>
                <li>
                  Check-in Opens:{' '}
                  <strong>{rules?.checkin_open_time || '-'}</strong>
                </li>
                <li>
                  Half-day Absent Cutoff:{' '}
                  <strong>{rules?.late_cutoff_time ? `After ${rules.late_cutoff_time}` : '-'}</strong>
                </li>
                <li>
                  Office GPS Radius:{' '}
                  <strong>{typeof rules?.radius_m === 'number' ? `${rules.radius_m} m` : '-'}</strong>
                </li>
              </ul>
            </div>

            <div className="dialog-panel__actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={checkingSignal}
                onClick={handleCheckSignal}
              >
                {checkingSignal ? 'Checking GPS...' : 'Test GPS Signal'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowConditionsModal(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
