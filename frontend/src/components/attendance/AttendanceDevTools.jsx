// แผงเครื่องมือทดสอบหน้าลงเวลา (Feature 4) · แสดงเฉพาะ npm run dev และใช้ได้เมื่อ Backend เป็น APP_ENV=local
// ตั้งเวลาเอง (header X-Dev-Now) · รีเซ็ต check in/out ของวันนี้ · กรอกพิกัดแทน GPS
import { useEffect, useId, useState } from 'react'
import { devResetToday, getDevNow, setDevCoords, setDevNow, toMappedError } from '../../api/attendance.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { DateInput } from '../common/index.js'

const QUICK_TIMES = ['08:29:59', '08:30:00', '09:30:00', '09:30:01', '09:39:59', '09:40:00', '18:29:59', '18:30:00']

/** วันที่วันนี้ตามเขต Asia/Bangkok สำหรับค่าเริ่มต้นของช่องวันที่ (ใช้เฉพาะเครื่องมือทดสอบ) */
function bangkokToday() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' })
}

/** องศา latitude ที่ห่างออกไปประมาณ meters เมตร (1 องศา ≈ 111,320 เมตร) */
const metersToLat = (meters) => meters / 111320

export default function AttendanceDevTools({ onChanged, locations = [] }) {
  const { lang } = useLang()
  const isEn = lang === 'en'
  const ids = { date: useId(), time: useId(), lat: useId(), lng: useId() }
  // เวลาทดสอบที่ตั้งไว้ยังใช้อยู่เมื่อกลับมาหน้านี้ (เก็บใน sessionStorage)
  const [time, setTime] = useState(() => {
    const stored = getDevNow()
    return stored
      ? { enabled: true, date: stored.slice(0, 10), time: stored.slice(11) }
      : { enabled: false, date: bangkokToday(), time: '09:30:00' }
  })
  // พิกัดเริ่มต้นมาจากจุด check in จริงของพนักงาน (GET /attendances/today) จนกว่าผู้ใช้จะแก้เอง
  const [coordsState, setCoords] = useState({ enabled: false, latitude: '', longitude: '', touched: false })
  const firstLocation = locations[0]
  const coords =
    coordsState.touched || !firstLocation
      ? coordsState
      : { ...coordsState, latitude: String(firstLocation.latitude), longitude: String(firstLocation.longitude) }
  const [message, setMessage] = useState(null)

  // ออกจากหน้านี้แล้วกลับไปใช้ GPS จริง · เวลาทดสอบคงไว้ให้ Dashboard ใช้เวลาเดียวกัน จนกว่าจะปิดในแผงนี้
  useEffect(
    () => () => {
      setDevCoords(null)
    },
    [],
  )

  function applyTime(next) {
    setTime(next)
    const t = next.time.length === 5 ? `${next.time}:00` : next.time
    setDevNow(next.enabled && next.date && t ? `${next.date} ${t}` : null)
    setMessage(null)
    onChanged?.()
  }

  function applyCoords(next) {
    next = { ...next, touched: true }
    setCoords(next)
    const num = (v) => (String(v).trim() === '' ? null : Number(v))
    setDevCoords(next.enabled ? { latitude: num(next.latitude), longitude: num(next.longitude) } : null)
  }

  async function handleReset() {
    try {
      const res = await devResetToday()
      setMessage({ type: 'success', text: res?.message || (isEn ? 'Reset today’s attendance.' : 'ล้างการลงเวลาของวันนี้แล้ว') })
      onChanged?.()
    } catch (err) {
      setMessage({
        type: 'warning',
        text:
          err?.status === 404
            ? (isEn ? 'Reset tool not found: Backend must set APP_ENV=local' : 'ไม่พบเครื่องมือรีเซ็ต: Backend ต้องตั้ง APP_ENV=local')
            : toMappedError(err).message,
      })
    }
  }

  return (
    <details className="att-card" open>
      <summary className="att-card__title" style={{ cursor: 'pointer' }}>
        {isEn
          ? 'Dev Testing Tools (Dev only · Backend must set APP_ENV=local)'
          : 'เครื่องมือทดสอบ (แสดงเฉพาะตอนพัฒนา · Backend ต้องเป็น APP_ENV=local)'}
      </summary>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <label>
            <input type="checkbox" checked={time.enabled} onChange={(e) => applyTime({ ...time, enabled: e.target.checked })} />{' '}
            {isEn ? 'Use custom time' : 'ใช้เวลาที่กำหนดเอง'}
          </label>
          <label className="sr-only" htmlFor={ids.date}>{isEn ? 'Test date' : 'วันที่ทดสอบ'}</label>
          <DateInput id={ids.date} style={{ width: 'auto' }} value={time.date}
            onChange={(e) => applyTime({ ...time, date: e.target.value })} />
          <label className="sr-only" htmlFor={ids.time}>{isEn ? 'Test time' : 'เวลาทดสอบ'}</label>
          <input id={ids.time} type="time" step="1" className="input-control" style={{ width: 'auto' }} value={time.time}
            onChange={(e) => applyTime({ ...time, time: e.target.value })} />
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {QUICK_TIMES.map((t) => (
            <button
              key={t}
              type="button"
              className={`att-btn att-btn--sm ${time.enabled && time.time === t ? 'att-btn--primary' : 'att-btn--secondary'}`}
              onClick={() => applyTime({ ...time, enabled: true, time: t })}
            >
              {t}
            </button>
          ))}
          <button type="button" className="att-btn att-btn--sm att-btn--danger" onClick={handleReset}>
            {isEn ? 'Reset today’s check-in/out' : 'รีเซ็ต check in/out ของวันนี้'}
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <label>
            <input type="checkbox" checked={coords.enabled} onChange={(e) => applyCoords({ ...coords, enabled: e.target.checked })} />{' '}
            {isEn ? 'Use manual coordinates instead of GPS' : 'ใช้พิกัดที่กรอกเองแทน GPS'}
          </label>
          <label className="sr-only" htmlFor={ids.lat}>latitude</label>
          <input id={ids.lat} className="input-control" style={{ width: 140 }} placeholder="latitude" value={coords.latitude}
            onChange={(e) => applyCoords({ ...coords, latitude: e.target.value })} />
          <label className="sr-only" htmlFor={ids.lng}>longitude</label>
          <input id={ids.lng} className="input-control" style={{ width: 140 }} placeholder="longitude" value={coords.longitude}
            onChange={(e) => applyCoords({ ...coords, longitude: e.target.value })} />
        </div>

        {locations.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {locations.map((loc) => (
              <span key={loc.id} style={{ display: 'contents' }}>
                <button
                  type="button"
                  className="att-btn att-btn--sm att-btn--secondary"
                  onClick={() => applyCoords({ ...coords, enabled: true, latitude: String(loc.latitude), longitude: String(loc.longitude) })}
                >
                  {isEn ? `Use coords ${loc.name} (radius ${loc.radius_m} m)` : `ใช้พิกัด ${loc.name} (รัศมี ${loc.radius_m} ม.)`}
                </button>
                <button
                  type="button"
                  className="att-btn att-btn--sm att-btn--secondary"
                  onClick={() =>
                    applyCoords({
                      ...coords,
                      enabled: true,
                      latitude: (loc.latitude + metersToLat(loc.radius_m + 300)).toFixed(6),
                      longitude: String(loc.longitude),
                    })
                  }
                >
                  {isEn ? `Outside radius ${loc.name} (+300 m)` : `นอกรัศมี ${loc.name} (+300 ม.)`}
                </button>
              </span>
            ))}
          </div>
        )}

        <p className="att-card__desc" style={{ margin: 0 }}>
          {time.enabled
            ? isEn
              ? `System treats current time as ${time.date} ${time.time} for all requests on this page (header X-Dev-Now)`
              : `ระบบถือว่าตอนนี้คือ ${time.date} ${time.time} สำหรับทุกคำขอในหน้านี้ (header X-Dev-Now)`
            : isEn
              ? 'Using actual server time'
              : 'ใช้เวลาเซิร์ฟเวอร์จริง'}
          {' · '}
          {isEn
            ? 'Leave coordinates blank to test missing GPS · "Use coords" reads assigned check-in point · Laravel IP must match point Wi‑Fi IP'
            : 'เว้นพิกัดว่างเพื่อทดสอบกรณีไม่ส่งพิกัด · ปุ่ม "ใช้พิกัด" อ่านจากจุด check in ที่กำหนดให้พนักงาน · IP ที่ Laravel เห็นต้องตรงกับ Wi‑Fi IP ของจุดนั้น'}
        </p>

        {message && (
          <div className={`att-banner att-banner--${message.type}`} role="status">
            {message.text}
          </div>
        )}
      </div>
    </details>
  )
}
