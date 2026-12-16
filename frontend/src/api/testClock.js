/**
 * เครื่องมือทดสอบเวลาในหน้าลงเวลา (ผู้ดูแลโครงการตัดสิน 16 ธ.ค. 2569)
 * - เก็บเวลาจำลองใน sessionStorage (หายเมื่อปิดแท็บ) และเดินต่อจากเวลาที่ตั้งตามเวลาจริงที่ผ่านไป
 * - ส่งให้ Backend ผ่าน header X-Dev-Now (รูปแบบ YYYY-MM-DD HH:mm:ss ตามเขตเวลา Asia/Bangkok)
 * - Backend เป็นผู้ตัดสินว่าใช้ได้หรือไม่ (APP_ENV=local ทุกคน · เซิร์ฟเวอร์อื่นเฉพาะ Super admin · meta.test_tools)
 *   ผู้ไม่มีสิทธิ์ส่ง header มาก็ถูกละเลย จึงยังใช้เวลาเซิร์ฟเวอร์จริงตาม test-plan L9
 */

const STORAGE_KEY = 'yes.testClock'
const FORMAT = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/

function storage() {
  return typeof sessionStorage !== 'undefined' ? sessionStorage : null
}

function read() {
  try {
    const value = JSON.parse(storage()?.getItem(STORAGE_KEY) || 'null')
    return value && FORMAT.test(value.base) && Number.isFinite(value.setAt) ? value : null
  } catch {
    return null
  }
}

/** ตีความเวลาเป็นเวลานาฬิกาแบบ UTC เพื่อไม่ให้เขตเวลาของเครื่องผู้ใช้มีผล (ค่าที่ได้คือเวลา Asia/Bangkok) */
function toWallMs(text) {
  const m = String(text).match(FORMAT)
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null
}

function fromWallMs(ms) {
  const d = new Date(ms)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
}

/** เปิดใช้เวลาจำลองอยู่หรือไม่ */
export function isTestClockActive() {
  return read() !== null
}

/** เวลาจำลองตอนนี้ 'YYYY-MM-DD HH:mm:ss' (เดินต่อจากเวลาที่ตั้ง) · ไม่ได้เปิดใช้ = null */
export function testClockNow() {
  const value = read()
  if (!value) return null
  const base = toWallMs(value.base)
  return base === null ? null : fromWallMs(base + Math.max(0, Date.now() - value.setAt))
}

/** เวลาจำลองตอนนี้ในรูป ISO (+07:00) ใช้ตั้งนาฬิกาบนหน้าจอ */
export function testClockIso() {
  const now = testClockNow()
  return now ? `${now.replace(' ', 'T')}+07:00` : null
}

/**
 * ตั้งเวลาจำลอง · date = 'YYYY-MM-DD' · time = 'HH:mm' หรือ 'HH:mm:ss'
 * คืน true เมื่อค่าถูกต้อง (วันที่ต้องมีจริง เช่น 2027-02-30 ไม่ผ่าน)
 */
export function setTestClock(date, time) {
  const hms = /^\d{2}:\d{2}$/.test(time) ? `${time}:00` : time
  const base = `${date} ${hms}`
  const ms = toWallMs(base)
  if (ms === null || fromWallMs(ms) !== base) return false
  storage()?.setItem(STORAGE_KEY, JSON.stringify({ base, setAt: Date.now() }))
  return true
}

/** กลับไปใช้เวลาจริงของเซิร์ฟเวอร์ */
export function clearTestClock() {
  storage()?.removeItem(STORAGE_KEY)
}

/** header ที่ต้องส่งกับคำขอของหน้าลงเวลา */
export function testClockHeaders() {
  const now = testClockNow()
  return now ? { 'X-Dev-Now': now } : {}
}
