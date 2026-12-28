import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  checkIn,
  checkOut,
  formatServerClock,
  getCheckinNetworkStatus,
  getCurrentGpsPosition,
  getServerTime,
  parseServerIsoTime,
  resetTestAttendance,
  tickServerTime,
  toMappedError,
  watchLivePosition,
} from '../../api/attendance.js'
import { clearTestClock, isTestClockActive, setTestClock, testClockIso, testClockNow } from '../../api/testClock.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { DateInput, FormField, StatusBadge, Toast } from '../common/index.js'

// พิกัดสดที่อ่านมาไม่เกินเวลานี้ใช้ส่ง check in ได้ทันทีโดยไม่ต้องอ่านใหม่ (ผู้ใช้เดินเข้ารัศมีแล้วกดได้เลย)
const LIVE_POSITION_MAX_AGE_MS = 30000
// ระหว่างที่ยังติดตามตำแหน่งอยู่ พิกัดที่คลาดไม่เกินค่านี้ใช้ได้แม้อายุเกิน LIVE_POSITION_MAX_AGE_MS
// เพราะเครื่องที่วางนิ่ง (โดยเฉพาะ iPhone) ไม่ส่งพิกัดใหม่เมื่อตำแหน่งไม่เปลี่ยน เดิมจึงต้องอ่านพิกัดใหม่ทุกครั้งที่กด (แก้ความหน่วง 18 ธ.ค. 2569)
const LIVE_POSITION_MAX_ACCURACY_M = 50
// รหัสหลัง toMappedError ของ OUTSIDE_NETWORK จาก Backend
const WIFI_ERROR_CODE = 'INVALID_OFFICE_IP'
// ต้องนานกว่า keepalive_timeout ของ NGINX (3 วินาที) ให้การเชื่อมต่อเดิมบน 4G/5G ถูกปิดก่อน รอบถัดไปจึงต่อใหม่ผ่าน Wi-Fi
// ถ้าสั้นกว่า การตรวจซ้ำจะยืดอายุการเชื่อมต่อเดิมและได้ IP เดิมตลอด · ใช้เป็นเวลาของเส้นขอบนับถอยหลังบนปุ่มด้วย
const WIFI_RECHECK_MS = 5000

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

/** จุดที่เปิดตรวจ GPS และมีพิกัด (สวิตช์รายจุด 15 ธ.ค. 2569) · ใช้คำนวณระยะในหน้าต่างเงื่อนไข */
function gpsLocationsOf(locations) {
  return (Array.isArray(locations) ? locations : []).filter(
    (loc) => loc.require_gps !== false && loc.latitude != null && loc.longitude != null,
  )
}

/** จุด check in ที่ใกล้ที่สุดจากพิกัดปัจจุบัน และอยู่ในรัศมีหรือไม่ (เฉพาะจุดที่เปิดตรวจ GPS) */
function nearestLocation(pos, locations) {
  const candidates = gpsLocationsOf(locations)
  if (!pos || candidates.length === 0) return null
  return candidates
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
  absent_half_morning: 'orange',
  absent: 'danger',
  exempted: 'info',
  on_leave: 'info',
  leave_half_morning: 'info',
  not_checked_in: 'neutral',
  not_required: 'neutral',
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

// array ว่างค่าเดียวทั้งไฟล์ ให้ useCallback ที่ขึ้นกับจุด check in ไม่สร้างใหม่ทุก render เมื่อยังไม่มีข้อมูล
const NO_LOCATIONS = []

export default function CheckInCard({
  today,
  rules,
  initialServerTime,
  onAttendanceUpdated,
  onRequestCorrection,
}) {
  const { t } = useLang()
  // ระหว่างใช้เวลาทดสอบ เริ่มนาฬิกาจากเวลาทดสอบ (ตรงกับที่ Backend ใช้ และใช้ได้ใน dev mock ด้วย)
  const [clock, setClock] = useState(() => parseServerIsoTime((rules?.test_tools && testClockIso()) || initialServerTime))
  const [submitting, setSubmitting] = useState(false)
  const [checkingSignal, setCheckingSignal] = useState(false)
  // ข้อ 2 · GPS ก่อน check in: idle / checking / ready (มีพิกัด) / error · หลัง check in ใช้ผลที่ Backend ตรวจแล้ว
  // ยังไม่ check in: เริ่มที่ "กำลังตรวจสอบ" แล้ว effect ด้านล่างอ่านพิกัดให้อัตโนมัติ
  // Work From Home หรือพนักงานที่ยกเว้นการลงเวลา: ไม่ต้องลงเวลาเข้า-ออกงานและไม่ต้องตรวจ GPS
  const isWfh = rules?.work_place === 'wfh'
  const isAttendanceExempt =
    isWfh ||
    rules?.require_attendance === false ||
    today?.require_attendance === false ||
    today?.attendance_exempt === true
  // วันหยุดตามปฏิทิน: ระบบปิด check in / check out (Backend ตรวจซ้ำ) จึงไม่ต้องขอตำแหน่ง
  const isHoliday = Boolean(today?.is_holiday || today?.holiday_name || rules?.is_holiday)
  // เสาร์-อาทิตย์เป็นวันหยุดที่ไม่มี holiday_name จึงไม่ใช่ "วันหยุดบริษัท"
  const holidayName = rules?.holiday_name || today?.holiday_name
  const holidayLabel = t(holidayName ? 'calendarEvents.holiday' : 'checkInCard.holidayBadge')
  // ลาเต็มวันที่อนุมัติแล้ว: Backend ปิด check in (LEAVE_NO_ATTENDANCE) จึงไม่ต้องขอตำแหน่งและไม่เตือน Wi-Fi
  const isOnLeave = today?.status === 'on_leave'
  // สวิตช์รายจุด: ไม่มีจุดใดเปิดตรวจ GPS = ไม่ต้องขอตำแหน่ง · ยังไม่มีจุดเลยยังขอตำแหน่ง (Backend แจ้ง NO_CHECKIN_LOCATION)
  const locations = rules?.checkin_locations ?? NO_LOCATIONS
  const gpsRequired = locations.length === 0 || gpsLocationsOf(locations).length > 0
  const ipRequired = locations.length === 0 || locations.some((loc) => loc.require_ip !== false)
  const needsGpsCheck = !today?.check_in_at && !isAttendanceExempt && !isHoliday && !isOnLeave && gpsRequired
  // แจ้งเตือนยังไม่ได้เชื่อมต่อ Wi-Fi บริษัท (22 ธ.ค. 2569): Backend ส่ง ip_match ต่อจุด (null = จุดปิดตรวจ IP)
  // เตือนเมื่อทุกจุดตรวจ IP แล้วไม่ตรง ตรงกับเงื่อนไข OUTSIDE_NETWORK ของ Backend · จุดที่ปิดตรวจ IP ทำให้ไม่เตือน
  // Backend รุ่นเก่าไม่มี ip_match (undefined) จึงไม่เตือน · ผลตรวจใหม่จากปุ่ม "ตรวจอีกครั้ง" หรือเมื่อเครื่องกลับมาออนไลน์ใช้แทนค่าเดิม
  const [networkLocations, setNetworkLocations] = useState(null)
  const [checkingNetwork, setCheckingNetwork] = useState(false)
  const [actionError, setActionError] = useState(null)
  const [showWifiPopup, setShowWifiPopup] = useState(false)
  // ใช้ผลตรวจใหม่เฉพาะเมื่อยังเป็นข้อมูลจุดชุดเดิม (หน้าโหลดข้อมูลวันนี้ใหม่แล้ว ใช้ค่าใหม่จากหน้า)
  const networkCheckLocations = networkLocations?.base === locations ? networkLocations.list : locations
  const needsNetworkCheck = !today?.check_in_at && !isAttendanceExempt && !isHoliday && !isOnLeave
  // เตือนล่วงหน้าเฉพาะช่วงเช้าตามนาฬิกาเซิร์ฟเวอร์ (ผู้ใช้สั่ง 24 ธ.ค. 2569) · นอกช่วงนี้แจ้งเมื่อกด check in แล้วไม่ผ่านเท่านั้น
  const wifiClockSec = clock ? clock.hours * 3600 + clock.minutes * 60 + clock.seconds : null
  // ช่วงเตือน = wifi_alert_from ถึง work_in_time ของบริษัท ตามที่ CEO ตั้งในหน้าตั้งค่า
  const wifiFromSec = toSeconds(rules?.wifi_alert_from)
  const workInSec = toSeconds(rules?.work_in_time)
  const isWifiAlertTime =
    wifiClockSec !== null && wifiFromSec !== null && workInSec !== null && wifiClockSec >= wifiFromSec && wifiClockSec <= workInSec
  const offCompanyWifi =
    isWifiAlertTime &&
    needsNetworkCheck &&
    networkCheckLocations.length > 0 &&
    networkCheckLocations.every((loc) => loc.ip_match === false)
  // เช็คอินไม่ผ่านเพราะ Wi-Fi: ใช้ปุ่มทางลัดและ popup แทนกล่องแจ้งปัญหาสีแดง (ผู้ใช้สั่ง 24 ธ.ค. 2569)
  const wifiBlocked = needsNetworkCheck && actionError?.code === WIFI_ERROR_CODE
  // ลำดับคำขอตรวจ Wi-Fi: คำขอเก่าที่ค้างบนเครือข่ายเดิมอาจตอบช้ากว่าคำขอใหม่ จึงไม่ให้ผลเก่าทับผลใหม่
  const networkSeqRef = useRef({ sent: 0, applied: 0 })
  const recheckNetwork = useCallback(async () => {
    const seq = ++networkSeqRef.current.sent
    setCheckingNetwork(true)
    try {
      const list = await getCheckinNetworkStatus()
      if (seq < networkSeqRef.current.applied) return
      networkSeqRef.current.applied = seq
      setNetworkLocations({ base: locations, list })
      // ต่อ Wi-Fi บริษัทแล้ว: ล้าง error Wi-Fi จากการกดเช็คอินครั้งก่อนและปิด popup
      if (!list.every((loc) => loc.ip_match === false)) {
        setActionError((prev) => (prev?.code === WIFI_ERROR_CODE ? null : prev))
        setShowWifiPopup(false)
      }
    } catch {
      // ตรวจไม่สำเร็จ (เช่น ยังไม่มีเน็ต) คงผลเดิมไว้ ผู้ใช้กดตรวจอีกครั้งได้
    } finally {
      if (seq === networkSeqRef.current.sent) setCheckingNetwork(false)
    }
  }, [locations])
  useEffect(() => {
    if (!needsNetworkCheck) return undefined
    // ตรวจใหม่เมื่อเครื่องกลับมาออนไลน์ และเมื่อกลับเข้าแอป (เช่น ออกไปต่อ Wi-Fi ในหน้าตั้งค่าของเครื่อง · 25 ธ.ค. 2569)
    const recheck = () => {
      if (document.visibilityState === 'visible') recheckNetwork()
    }
    window.addEventListener('online', recheck)
    document.addEventListener('visibilitychange', recheck)
    return () => {
      window.removeEventListener('online', recheck)
      document.removeEventListener('visibilitychange', recheck)
    }
  }, [needsNetworkCheck, recheckNetwork])
  // ระหว่างมีแจ้งเตือน ตรวจซ้ำเป็นระยะ: สลับจาก 4G/5G เป็น Wi-Fi โดยไม่ออกจากแอปไม่เกิด event ใดเลย (25 ธ.ค. 2569)
  // เริ่มนับใหม่เมื่อตรวจเสร็จหรือเปิด popup ให้ตรงกับเส้นขอบบนปุ่ม · คำขอที่ค้างไม่ตอบก็ยังตรวจรอบถัดไป
  const wifiAlerting = offCompanyWifi || wifiBlocked
  useEffect(() => {
    if (!wifiAlerting) return undefined
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') recheckNetwork()
    }, WIFI_RECHECK_MS)
    return () => clearInterval(timer)
  }, [wifiAlerting, checkingNetwork, showWifiPopup, recheckNetwork])

  const [gpsState, setGpsState] = useState(() => ({
    status: needsGpsCheck ? 'checking' : 'idle',
    pos: null,
    errorMessage: null,
  }))
  // เงื่อนไข check in แสดงในหน้าต่าง popup (UI ใหม่)
  const [showConditionsModal, setShowConditionsModal] = useState(false)
  const [showCheckOutConfirm, setShowCheckOutConfirm] = useState(false)
  const [checkOutSec, setCheckOutSec] = useState(0)
  const checkOutTimerRef = useRef(null)
  const checkOutTickRef = useRef(null)

  // แจ้งเตือนเรื่อง Wi-Fi/Internet เป็น Popup 1 ครั้งต่อวัน/session (ไม่รบกวนผู้ใช้ซ้ำ)
  const wifiAlertKey = `wifi_alert_shown_${today?.work_date || 'today'}`
  useEffect(() => {
    if (!offCompanyWifi) {
      setShowWifiPopup(false)
      return
    }
    try {
      if (sessionStorage.getItem(wifiAlertKey) !== '1') {
        sessionStorage.setItem(wifiAlertKey, '1')
        setShowWifiPopup(true)
      }
    } catch {
      setShowWifiPopup(true)
    }
  }, [offCompanyWifi, wifiAlertKey])

  // เคลียร์ตัวนับเวลา 3 วินาทีของปุ่มยืนยันออกงานเมื่อออกจากหน้า
  useEffect(() => {
    return () => {
      if (checkOutTimerRef.current) clearTimeout(checkOutTimerRef.current)
      if (checkOutTickRef.current) clearInterval(checkOutTickRef.current)
    }
  }, [])

  const openCheckOutPopup = useCallback(() => {
    if (checkOutTimerRef.current) clearTimeout(checkOutTimerRef.current)
    if (checkOutTickRef.current) clearInterval(checkOutTickRef.current)
    setShowCheckOutConfirm(true)
    setCheckOutSec(3)
    let remaining = 3
    checkOutTickRef.current = setInterval(() => {
      remaining -= 1
      setCheckOutSec(Math.max(0, remaining))
    }, 1000)
    checkOutTimerRef.current = setTimeout(() => {
      if (checkOutTickRef.current) clearInterval(checkOutTickRef.current)
      checkOutTickRef.current = null
      checkOutTimerRef.current = null
      setCheckOutSec(0)
    }, 3000)
  }, [])

  const closeCheckOutPopup = useCallback(() => {
    if (checkOutTimerRef.current) clearTimeout(checkOutTimerRef.current)
    if (checkOutTickRef.current) clearInterval(checkOutTickRef.current)
    checkOutTimerRef.current = null
    checkOutTickRef.current = null
    setCheckOutSec(0)
    setShowCheckOutConfirm(false)
  }, [])
  const [successMsg, setSuccessMsg] = useState('')
  // กำลังอ่านพิกัดใหม่ตอนกด check in (ปุ่มแสดงข้อความค้นหาตำแหน่ง ผู้ใช้จะได้ไม่คิดว่าระบบค้างแล้วกดซ้ำ)
  const [locating, setLocating] = useState(false)
  // เพิ่มค่าเพื่อเริ่มติดตามตำแหน่งใหม่ (เช่น หลังผู้ใช้เปิดสิทธิ์ตำแหน่งแล้วกดตรวจอีกครั้ง)
  const [watchKey, setWatchKey] = useState(0)
  // พิกัดล่าสุดสำหรับ handleCheckIn (อ่านจาก ref เพื่อไม่ต้องสร้าง callback ใหม่ทุกครั้งที่ตำแหน่งเปลี่ยน)
  const latestPosRef = useRef(null)
  useEffect(() => {
    latestPosRef.current = gpsState.pos
  }, [gpsState.pos])

  // เครื่องมือทดสอบเวลา (16 ธ.ค. 2569): Backend บอกสิทธิ์ใน rules.test_tools (เฉพาะ Super admin ทุก environment · 22 ธ.ค. 2569)
  const testToolsOn = Boolean(rules?.test_tools)
  const testActive = testToolsOn && isTestClockActive()
  const [showTestModal, setShowTestModal] = useState(false)
  useBodyScrollLock(showConditionsModal || showCheckOutConfirm || showWifiPopup || (testToolsOn && showTestModal))
  const [testDate, setTestDate] = useState('')
  const [testTime, setTestTime] = useState('')
  const [testError, setTestError] = useState('')
  const [testBusy, setTestBusy] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const testDateId = useId()
  const testTimeId = useId()

  // ไม่มีสิทธิ์แต่มีเวลาทดสอบค้างใน sessionStorage (เช่น เปลี่ยนบัญชีในแท็บเดิม) ล้างทิ้งแล้วโหลดด้วยเวลาจริง
  useEffect(() => {
    if (rules && !rules.test_tools && isTestClockActive()) {
      clearTestClock()
      onAttendanceUpdated?.()
    }
  }, [rules, onAttendanceUpdated])

  // ซิงก์เวลาเซิร์ฟเวอร์จาก /api/v1/health (Asia/Bangkok) โดยไม่อิงเวลาเครื่องผู้ใช้
  // ระหว่างใช้เวลาทดสอบไม่ซิงก์ เพราะ health ตอบเวลาจริง ส่วน initialServerTime เป็นเวลาทดสอบที่ Backend ใช้แล้ว
  useEffect(() => {
    if (isTestClockActive()) return undefined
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

  // ปิด popup เงื่อนไขและหน้าต่างทดสอบเวลาด้วย Escape
  useEffect(() => {
    if (!showConditionsModal && !showTestModal) return undefined
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return
      setShowConditionsModal(false)
      if (!testBusy) setShowTestModal(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showConditionsModal, showTestModal, testBusy])

  // เปิดหน้าต่างทดสอบเวลา: ตั้งค่าเริ่มต้นเป็นเวลาที่หน้าจอแสดงอยู่ (เวลาทดสอบหรือเวลาเซิร์ฟเวอร์)
  const openTestModal = useCallback(() => {
    const pad = (n) => String(n).padStart(2, '0')
    const current = testClockNow()
    setTestDate(current ? current.slice(0, 10) : clock?.dateIso || '')
    setTestTime(current ? current.slice(11, 19) : clock ? `${pad(clock.hours)}:${pad(clock.minutes)}:${pad(clock.seconds)}` : '09:30:00')
    setTestError('')
    setConfirmReset(false)
    setShowTestModal(true)
  }, [clock])

  // ตั้งเวลาทดสอบแล้วโหลดสถานะวันนั้นใหม่ (การ์ดสร้างใหม่ตาม server_time ที่ Backend ตอบเป็นเวลาทดสอบ)
  const applyTestTime = useCallback(() => {
    if (!setTestClock(testDate, testTime)) {
      setTestError(t('checkInCard.testInvalid'))
      return
    }
    setShowTestModal(false)
    setSuccessMsg(t('checkInCard.testAppliedSuccess', { time: testClockNow() }))
    onAttendanceUpdated?.()
  }, [testDate, testTime, onAttendanceUpdated, t])

  const switchToRealTime = useCallback(() => {
    clearTestClock()
    setShowTestModal(false)
    setSuccessMsg(t('checkInCard.testRealTimeSuccess'))
    onAttendanceUpdated?.()
  }, [onAttendanceUpdated, t])

  // รีเซต: ลบการลงเวลาของวันที่ทดสอบของตนเอง (ส่ง header เวลาทดสอบไปด้วยจึงลบวันที่จำลอง) แล้วกลับเป็นเวลาจริง
  const resetAttendance = useCallback(async () => {
    if (!confirmReset) {
      setConfirmReset(true)
      return
    }
    setTestBusy(true)
    setTestError('')
    try {
      const res = await resetTestAttendance()
      clearTestClock()
      setShowTestModal(false)
      setActionError(null)
      setSuccessMsg(res?.message || t('checkInCard.testResetSuccess'))
      onAttendanceUpdated?.()
    } catch (err) {
      setTestError(toMappedError(err).message)
    } finally {
      setTestBusy(false)
      setConfirmReset(false)
    }
  }, [confirmReset, onAttendanceUpdated, t])

  // อ่านพิกัดเพื่อแสดงระยะห่างจากจุด check in · showError: แสดงกล่องแจ้งปัญหาด้วย (เฉพาะเมื่อผู้ใช้กดเอง)
  const checkGps = useCallback(async ({ showError = false } = {}) => {
    setCheckingSignal(true)
    setGpsState((prev) => ({ ...prev, status: 'checking' }))
    if (showError) setActionError(null)
    try {
      const pos = await getCurrentGpsPosition()
      setGpsState({ status: 'ready', pos: { ...pos, at: Date.now() }, errorMessage: null })
    } catch (err) {
      const mapped = toMappedError(err)
      setGpsState({ status: 'error', pos: null, errorMessage: mapped.message })
      if (showError) setActionError(mapped)
    } finally {
      setCheckingSignal(false)
      // เริ่มติดตามสดใหม่ เผื่อการติดตามเดิมหยุดไปเพราะยังไม่ได้รับสิทธิ์ตำแหน่ง
      setWatchKey((k) => k + 1)
    }
  }, [])

  const handleCheckSignal = useCallback(() => checkGps({ showError: true }), [checkGps])

  // ยังไม่ check in: ติดตามตำแหน่งต่อเนื่อง ใช้แสดงสถานะ GPS ในหน้าต่างเงื่อนไข และให้ปุ่ม check in ใช้ตำแหน่งล่าสุดได้ทันที (15 ธ.ค. 2569)
  // ตั้งค่าเฉพาะตอนได้ผลจาก GPS (ระบบภายนอก) และไม่แสดงกล่องแจ้งปัญหา เพราะผู้ใช้ยังไม่ได้กดอะไร
  // หยุดติดตามเมื่อ check in แล้ว ออกจากหน้า หรือไม่ต้องตรวจ GPS เพื่อไม่เปลืองแบตเตอรี่
  useEffect(() => {
    if (!needsGpsCheck) return undefined
    const stop = watchLivePosition(
      (pos) => setGpsState({ status: 'ready', pos, errorMessage: null }),
      (err) => {
        // ระหว่างติดตาม ถ้ามีพิกัดอยู่แล้วและเป็นปัญหาชั่วคราว ให้คงพิกัดเดิมไว้
        setGpsState((prev) =>
          prev.pos && err?.code !== 'GPS_PERMISSION_DENIED'
            ? prev
            : { status: 'error', pos: null, errorMessage: toMappedError(err).message },
        )
      },
    )
    return stop
  }, [needsGpsCheck, watchKey])

  const handleCheckIn = useCallback(async () => {
    setSubmitting(true)
    setActionError(null)
    setSuccessMsg('')
    try {
      let pos = {}
      if (!isWfh) {
        const latest = latestPosRef.current
        const fresh =
          latest?.at &&
          (Date.now() - latest.at <= LIVE_POSITION_MAX_AGE_MS ||
            (needsGpsCheck && latest.accuracy_m <= LIVE_POSITION_MAX_ACCURACY_M))
        if (fresh) {
          // ใช้พิกัดสดล่าสุดทันที ไม่ต้องรออ่านใหม่
          pos = latest
        } else if (gpsRequired) {
          setLocating(true)
          try {
            pos = await getCurrentGpsPosition()
          } finally {
            setLocating(false)
          }
          setGpsState({ status: 'ready', pos: { ...pos, at: Date.now() }, errorMessage: null })
        }
      }
      const res = await checkIn(pos)
      setSuccessMsg(t('checkInCard.checkInSuccess'))
      onAttendanceUpdated?.(res)
    } catch (err) {
      if (['GPS_PERMISSION_DENIED', 'GPS_UNAVAILABLE', 'GPS_TIMEOUT'].includes(err?.code)) {
        setGpsState({ status: 'error', pos: null, errorMessage: toMappedError(err).message })
      }
      const mapped = toMappedError(err)
      setActionError(mapped)
      if (mapped.code === WIFI_ERROR_CODE) setShowWifiPopup(true)
    } finally {
      setSubmitting(false)
    }
  }, [onAttendanceUpdated, isWfh, gpsRequired, needsGpsCheck, t])

  // check out ไม่ตรวจ Wi-Fi และ GPS (ยืนยัน 10 ธ.ค. 2569) จึงไม่ขอตำแหน่ง
  // กดได้ทุกเวลาหลัง check in และไม่ถามเหตุผล (16 ธ.ค. 2569) · ก่อนเวลาเลิกงาน Backend ติดป้ายออกก่อนเวลาเอง
  // ปุ่ม check out เปิดหน้าต่างยืนยัน (ConfirmDialog) ก่อนเรียกฟังก์ชันนี้ (branch fix/phase1-UX/UI)
  const handleCheckOut = useCallback(async () => {
    closeCheckOutPopup()
    setSubmitting(true)
    setActionError(null)
    setSuccessMsg('')
    try {
      const res = await checkOut()
      setSuccessMsg(t(res?.data?.is_early_leave ? 'checkInCard.checkOutEarlySuccess' : 'checkInCard.checkOutSuccess'))
      onAttendanceUpdated?.(res)
    } catch (err) {
      setActionError(toMappedError(err))
    } finally {
      setSubmitting(false)
    }
  }, [closeCheckOutPopup, onAttendanceUpdated, t])

  // check in ได้ทุกเวลา ไม่ล็อกด้วยเวลาเปิดรับแล้ว (16 ธ.ค. 2569)
  // ก่อนเวลาเลิกงานของบริษัท = ออกก่อนเวลา ใช้เปลี่ยนป้ายปุ่มเท่านั้น (เทียบระดับวินาทีเหมือน Backend)
  const nowSec = clock ? clock.hours * 3600 + clock.minutes * 60 + clock.seconds : null
  const workOutSec = toSeconds(rules?.work_out_time)
  const isEarlyLeaveNow = nowSec !== null && workOutSec !== null && nowSec < workOutSec

  const hasCheckedIn = Boolean(today?.check_in_at)
  const hasCheckedOut = Boolean(today?.check_out_at)
  const statusKey = STATUS_VARIANTS[today?.status] ? today.status : 'not_checked_in'
  const dateDisplay = formatDate(today?.work_date || clock?.dateIso)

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
    if (!gpsRequired) {
      return { variant: 'success', label: t('checkInCard.notRequired'), detail: t('checkInCard.gpsOffDetail') }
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
  // เวลาบนหน้าจออยู่ก่อนเวลาเข้างาน (เช่น check in ด้วยเวลาทดสอบแล้วกลับมาใช้เวลาจริง) · Backend ปฏิเสธ CHECK_OUT_BEFORE_CHECK_IN (L20)
  // จึงปิดปุ่ม check out และบอกเหตุผล แทนให้กดแล้วได้ error (17 ธ.ค. 2569)
  const checkInMin = hmToMinutes(checkInHm)
  const checkOutBeforeCheckIn =
    checkInMin !== null && !checkOutHm && clock ? clock.hours * 60 + clock.minutes < checkInMin : false
  const totalWorkingText = useMemo(() => {
    const start = hmToMinutes(checkInHm)
    if (start === null) return '-'
    const end = hmToMinutes(checkOutHm) ?? (clock ? clock.hours * 60 + clock.minutes : null)
    if (end === null || end < start) return '-'
    return t('checkInCard.duration', { h: Math.floor((end - start) / 60), m: String((end - start) % 60).padStart(2, '0') })
  }, [checkInHm, checkOutHm, clock, t])

  const heroState = (() => {
    if (isHoliday) {
      return { mode: 'mode-holiday', icon: 'holiday', label: holidayLabel, disabled: true, title: undefined }
    }
    if (isAttendanceExempt) {
      return { mode: 'mode-lock', icon: 'lock', label: t(isWfh ? 'checkInCard.exemptWfh' : 'checkInCard.heroExempt'), disabled: true, title: undefined }
    }
    if (!hasCheckedIn && statusKey === 'on_leave') {
      return { mode: 'mode-leave', icon: 'leave', label: t('attendance.status.on_leave'), disabled: true, title: undefined }
    }
    if (!hasCheckedIn && statusKey === 'absent') {
      return { mode: 'mode-absent', icon: 'absent', label: t('attendance.status.absent'), disabled: true, title: undefined }
    }
    if (!hasCheckedIn) {
      return {
        mode: '',
        icon: 'in',
        label: t('checkInCard.heroCheckIn'),
        disabled: submitting || locating,
        title: undefined,
      }
    }
    if (!hasCheckedOut) {
      return {
        mode: 'mode-out',
        icon: 'out',
        label: isEarlyLeaveNow ? t('checkInCard.heroCheckOutEarly') : t('checkInCard.heroCheckOut'),
        disabled: submitting || checkOutBeforeCheckIn,
        title: checkOutBeforeCheckIn
          ? t('checkInCard.checkOutBeforeCheckInTitle', { time: checkInHm })
          : isEarlyLeaveNow
            ? t('checkInCard.checkOutEarlyTitle', { time: rules.work_out_time })
            : undefined,
      }
    }
    return { mode: 'mode-done', icon: 'done', label: t('checkInCard.heroDone'), disabled: true, title: undefined }
  })()

  return (
    <section className="att-card att-card--checkin" aria-label={t('checkInCard.ariaLabel')}>
      <div className="att-card__header">
        <div className="ci-title-row">
          <div className="ci-title-group">
            <h2 className="att-card__title">{t('checkInCard.title')}</h2>
            <button
              type="button"
              className="ci-info-btn"
              onClick={() => setShowConditionsModal(true)}
              aria-label={t('checkInCard.conditionsBtn')}
              title={t('checkInCard.conditionsBtn')}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9.5" />
                <line x1="12" y1="11" x2="12" y2="16" />
                <circle cx="12" cy="7.75" r="1" fill="currentColor" stroke="none" />
              </svg>
            </button>
          </div>
          <span className="ci-date-pill" aria-live="off">{dateDisplay}</span>
        </div>
      </div>

      {testActive && (
        <div className="att-banner att-banner--warning att-banner--between" role="status">
          <span>{t('checkInCard.testActiveBanner', { time: formatServerClock(clock), date: formatDate(clock?.dateIso) })}</span>
          <button type="button" className="att-btn att-btn--secondary att-btn--sm" onClick={switchToRealTime}>
            {t('checkInCard.testUseRealTime')}
          </button>
        </div>
      )}

      {checkOutBeforeCheckIn && (
        <div className="att-banner att-banner--warning" role="status">
          <span>{t('checkInCard.checkOutBeforeCheckInTitle', { time: checkInHm })}</span>
        </div>
      )}

      <Toast message={successMsg} onClose={() => setSuccessMsg('')} duration={2500} position="top" prominent />

      <div className="ci-inner-panel">
        {/* ซ้าย: เวลาเข้า-ออกงาน */}
        <div className="ci-left-col">
          <div className="ci-times-rows">
            <div className="ci-time-row">
              <span className="ci-time-lbl">{t('checkInCard.checkInTime')}</span>
              <span className={`ci-time-val ${hasCheckedIn ? 'is-in' : ''}`}>
                {hasCheckedIn ? checkInHm || today.check_in_at : '--:--'}
              </span>
            </div>
            <div className="ci-time-row">
              <span className="ci-time-lbl">{t('checkInCard.checkOutTime')}</span>
              <span className={`ci-time-val ${hasCheckedOut ? 'is-out' : ''}`}>
                {hasCheckedOut ? checkOutHm || today.check_out_at : '--:--'}
              </span>
            </div>
          </div>
        </div>

        {/* ขวา: เวลาปัจจุบัน และปุ่มวงกลมหลักพร้อมสถานะ */}
        <div className="ci-right-col">
          <div className="ci-meta-stack" aria-live="off">
            {testToolsOn && (
              <div className="ci-sub-note">
                <span>{t('checkInCard.serverTimeLabel')}</span>
                <span aria-hidden="true"> · </span>
                <button type="button" className="ci-test-link" onClick={openTestModal}>
                  {t('checkInCard.testToolsBtn')}
                </button>
              </div>
            )}
            <div className="ci-clock-big">{formatServerClock(clock)}</div>
          </div>

          <div className="ci-halo">
            <div className="ci-ring-wrap">
              {(locating || submitting) && !hasCheckedOut && (
                <svg
                  className={`ci-progress-ring is-spinning ${hasCheckedIn ? 'is-out' : 'is-in'}`}
                  viewBox="0 0 100 100"
                  aria-hidden="true"
                >
                  <circle className="ci-progress-ring__track" cx="50" cy="50" r="46" />
                  <circle className="ci-progress-ring__spinner" cx="50" cy="50" r="46" pathLength="100" />
                </svg>
              )}
              <button
                type="button"
                className={`ci-circle-btn ${heroState.mode}${
                  locating || submitting || (hasCheckedIn && !hasCheckedOut && showCheckOutConfirm)
                    ? ' is-pressing'
                    : ''
                }`}
                disabled={heroState.disabled}
                onClick={
                  isHoliday || isAttendanceExempt
                    ? undefined
                    : !hasCheckedIn
                      ? handleCheckIn
                      : !hasCheckedOut
                        ? openCheckOutPopup
                        : undefined
                }
                title={heroState.title}
                aria-label={heroState.label}
              >
                {heroState.icon === 'in' && (
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                    <polyline points="10 17 15 12 10 7" />
                    <line x1="15" y1="12" x2="3" y2="12" />
                  </svg>
                )}
                {heroState.icon === 'out' && (
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                )}
                {heroState.icon === 'done' && (
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
                {heroState.icon === 'lock' && (
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="5" y="11" width="14" height="10" rx="2" />
                    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                  </svg>
                )}
                {heroState.icon === 'holiday' && (
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                  </svg>
                )}
                {heroState.icon === 'leave' && (
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="3" y="4" width="18" height="18" rx="2" />
                    <line x1="16" y1="2" x2="16" y2="6" />
                    <line x1="8" y1="2" x2="8" y2="6" />
                    <line x1="3" y1="10" x2="21" y2="10" />
                  </svg>
                )}
                {heroState.icon === 'absent' && (
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                )}
                <span className="ci-circle-btn__label">{heroState.label}</span>
                <span className="ci-btn-status">
                  <span className="ci-btn-status__dot" aria-hidden="true" />
                  <span>{isHoliday ? holidayLabel : t(`attendance.status.${statusKey}`)}</span>
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {actionError && !wifiBlocked && (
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

      {/* สรุปชั่วโมงทำงานรวม */}
      <div className="att-summary-kpi-grid">
        <div className="att-mini-kpi">
          <span className="att-mini-kpi__label">{t('checkInCard.totalHours')}</span>
          <span className="att-mini-kpi__value">{totalWorkingText}</span>
        </div>
      </div>

      {/* 3 ปุ่มทางลัด: ขอลา · ขอแก้เวลา · ประวัติ */}
      <div className="ci-quick-row">
        {(offCompanyWifi || wifiBlocked) && (
          <button
            type="button"
            className="ci-quick-btn ci-quick-btn--wifi"
            aria-haspopup="dialog"
            onClick={() => setShowWifiPopup(true)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M2 8.5a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16.3a5 5 0 0 1 6 0" />
              <circle cx="12" cy="20" r="1" fill="currentColor" />
            </svg>
            <span>{t('checkInCard.wifiShortcut')}</span>
          </button>
        )}
        <Link className="ci-quick-btn" to="/leave">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
          <span>{t('checkInCard.quickLeave')}</span>
        </Link>
        <button
          type="button"
          className="ci-quick-btn"
          onClick={() => onRequestCorrection?.(today)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <polyline points="12 7 12 12 15 14" />
          </svg>
          <span>{t('checkInCard.quickCorrection')}</span>
        </button>
        <Link className="ci-quick-btn" to="/profile#attendance-history">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <polyline points="23 4 23 10 17 10" />
            <polyline points="1 20 1 14 7 14" />
            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
          </svg>
          <span>{t('checkInCard.quickHistory')}</span>
        </Link>
      </div>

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
            <div className="dialog-panel__head">
              <h2 className="dialog-panel__title">{t('checkInCard.conditionsTitle')}</h2>
              <button
                type="button"
                className="dialog-panel__close"
                onClick={() => setShowConditionsModal(false)}
                aria-label={t('common.close')}
                title={t('common.close')}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <p className="dialog-panel__description">{t('checkInCard.conditionsDesc')}</p>

            <div className="att-cond-grid">
              <div className="att-cond-box">
                <div className="att-cond-box__top">
                  <span className="att-cond-box__label">{t('checkInCard.cond1Label')}</span>
                  <StatusBadge
                    variant={isWfh || !ipRequired || today?.wifi_verified ? 'success' : 'warning'}
                    label={isWfh || !ipRequired ? t('checkInCard.notRequired') : today?.wifi_verified ? t('checkInCard.passed') : t('checkInCard.pendingCheck')}
                  />
                </div>
                <p className="att-cond-box__detail">
                  {isWfh
                    ? t('checkInCard.wfhNetworkDetail')
                    : !ipRequired
                      ? t('checkInCard.ipOffDetail')
                      : today?.office_location_name || t('checkInCard.officeNetwork')}
                  {!isWfh && ipRequired && today?.wifi_ip_masked ? ` (${today.wifi_ip_masked})` : ''}
                </p>
              </div>

              <div className="att-cond-box">
                <div className="att-cond-box__top">
                  <span className="att-cond-box__label">{t('checkInCard.cond2Label')}</span>
                  <StatusBadge variant={gpsCondition.variant} label={gpsCondition.label} />
                </div>
                <p className="att-cond-box__detail">{gpsCondition.detail}</p>
                {!today?.check_in_at && !isWfh && gpsRequired && (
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
              {rules?.late_cutoff_time
                ? t('checkInCard.footerRule', {
                    cutoff: rules.late_cutoff_time,
                    checkoutPart: rules.work_out_time
                      ? t('checkInCard.footerCheckoutPart', { time: rules.work_out_time })
                      : '',
                  })
                : t('checkInCard.footerFallback')}
            </p>
          </div>
        </div>
      )}

      {/* หน้าต่างทดสอบเวลา (16 ธ.ค. 2569): กำหนดเวลาเองก่อนกด check in / out และรีเซตการลงเวลาของวันที่ทดสอบ · แบบเดียวกับหน้าต่างเงื่อนไข */}
      {testToolsOn && showTestModal && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !testBusy) setShowTestModal(false)
          }}
        >
          <div className="dialog-panel" role="dialog" aria-modal="true" aria-label={t('checkInCard.testTitle')}>
            <div className="dialog-panel__head">
              <h2 className="dialog-panel__title">{t('checkInCard.testTitle')}</h2>
              <button
                type="button"
                className="dialog-panel__close"
                disabled={testBusy}
                onClick={() => setShowTestModal(false)}
                aria-label={t('common.close')}
                title={t('common.close')}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <p className="dialog-panel__description">{t('checkInCard.testDesc')}</p>

            <div className="att-cond-grid">
              <div className="att-cond-box">
                <div className="att-cond-box__top">
                  <span className="att-cond-box__label">{t('checkInCard.testClockLabel')}</span>
                  <StatusBadge
                    variant={testActive ? 'warning' : 'success'}
                    label={testActive ? t('checkInCard.testModeSimulated') : t('checkInCard.testModeReal')}
                  />
                </div>
                <div className="att-form-row-2">
                  <FormField label={t('checkInCard.testDateLabel')} htmlFor={testDateId} required>
                    <DateInput id={testDateId} value={testDate} disabled={testBusy} onChange={(e) => setTestDate(e.target.value)} />
                  </FormField>
                  <FormField label={t('checkInCard.testTimeLabel')} htmlFor={testTimeId} required>
                    <input
                      id={testTimeId}
                      type="time"
                      step="1"
                      className="att-input"
                      value={testTime}
                      disabled={testBusy}
                      onChange={(e) => setTestTime(e.target.value)}
                    />
                  </FormField>
                </div>
                <p className="att-cond-box__detail">{t('checkInCard.testClockHint')}</p>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button type="button" className="att-btn att-btn--primary att-btn--sm" disabled={testBusy} onClick={applyTestTime}>
                    {t('checkInCard.testApply')}
                  </button>
                  {testActive && (
                    <button type="button" className="att-btn att-btn--secondary att-btn--sm" disabled={testBusy} onClick={switchToRealTime}>
                      {t('checkInCard.testUseRealTime')}
                    </button>
                  )}
                </div>
              </div>

              <div className="att-cond-box">
                <div className="att-cond-box__top">
                  <span className="att-cond-box__label">{t('checkInCard.testResetLabel')}</span>
                  <StatusBadge
                    variant={hasCheckedIn ? 'warning' : 'neutral'}
                    label={hasCheckedIn ? t('checkInCard.testHasRecord') : t('checkInCard.testNoRecord')}
                  />
                </div>
                <p className="att-cond-box__detail">
                  {t('checkInCard.testResetDetail', { date: dateDisplay })}
                </p>
                <button
                  type="button"
                  className={`att-btn att-btn--sm ${confirmReset ? 'att-btn--danger' : 'att-btn--secondary'}`}
                  disabled={testBusy}
                  onClick={resetAttendance}
                >
                  {testBusy
                    ? t('checkInCard.saving')
                    : confirmReset
                      ? t('checkInCard.testResetConfirm', { date: dateDisplay })
                      : t('checkInCard.testResetBtn')}
                </button>
              </div>
            </div>

            {testError && (
              <p className="att-recovery-box__msg" role="alert">
                {testError}
              </p>
            )}
          </div>
        </div>
      )}

      {showWifiPopup && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowWifiPopup(false)
          }}
        >
          <div className="dialog-panel" role="alertdialog" aria-modal="true" aria-label={t('checkInCard.wifiPopupTitle')}>
            <div className="dialog-panel__head">
              <h2 className="dialog-panel__title">{t('checkInCard.wifiPopupTitle')}</h2>
              <button
                type="button"
                className="dialog-panel__close"
                onClick={() => setShowWifiPopup(false)}
                aria-label={t('common.close')}
                title={t('common.close')}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <div className="dialog-panel__description ci-wifi-guide">
              <strong>{t('checkInCard.wifiNotConnectedBanner')}</strong>
              <ol>
                <li>{t('checkInCard.wifiStepConnect')}</li>
                <li>{t('checkInCard.wifiStepWait')}</li>
                <li>{t('checkInCard.wifiStepMobileData')}</li>
              </ol>
            </div>
            <div className="dialog-panel__actions">
              {/* เส้นขอบนับถอยหลังแบบเดียวกับปุ่มยืนยันออกงาน · ปุ่มนี้กดได้ระหว่างนับ */}
              <button
                type="button"
                className={`btn btn-primary ci-confirm-btn ${wifiAlerting && !checkingNetwork ? 'is-counting' : ''}`}
                style={{ animationDuration: `${WIFI_RECHECK_MS}ms`, cursor: checkingNetwork ? undefined : 'pointer' }}
                onClick={recheckNetwork}
                disabled={checkingNetwork}
              >
                {checkingNetwork ? t('checkInCard.wifiRechecking') : t('checkInCard.wifiRecheck')}
              </button>
            </div>
          </div>
        </div>
      )}

      {showCheckOutConfirm && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) closeCheckOutPopup()
          }}
        >
          <div className="dialog-panel" role="alertdialog" aria-modal="true" aria-label={t('checkInCard.checkOutConfirmTitle')}>
            <div className="dialog-panel__head">
              <h2 className="dialog-panel__title">{t('checkInCard.checkOutConfirmTitle')}</h2>
              <button
                type="button"
                className="dialog-panel__close"
                disabled={submitting}
                onClick={closeCheckOutPopup}
                aria-label={t('checkInCard.checkOutCancelBtn')}
                title={t('checkInCard.checkOutCancelBtn')}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <p className="dialog-panel__description">
              {t('checkInCard.checkOutConfirmDesc', {
                now: formatServerClock(clock).slice(0, 5),
                checkIn: checkInHm || today?.check_in_at || '-',
              })}
            </p>
            <div className="dialog-panel__actions">
              <button
                type="button"
                className={`btn btn-primary ci-confirm-btn ${checkOutSec > 0 ? 'is-counting' : ''}`}
                disabled={checkOutSec > 0}
                onClick={handleCheckOut}
              >
                {t('checkInCard.checkOutConfirmBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
