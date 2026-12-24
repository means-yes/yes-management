import { useEffect, useRef } from 'react'
import { useLang } from '../../../contexts/languageContextValue.js'

const HOLD_DELAY_MS = 400
const HOLD_REPEAT_MS = 70

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/
const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
const toTime = (minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

/** เติมรูปแบบเวลาที่พิมพ์ให้ครบ เช่น 9:30, 930, 0930 → 09:30 · รูปแบบอื่นคงไว้ให้การตรวจตอนบันทึกแจ้ง */
function normalizeTime(value) {
  const match = value.trim().match(/^(\d{1,2})[:.]?(\d{2})$/)
  const time = match ? `${match[1].padStart(2, '0')}:${match[2]}` : ''
  return TIME_PATTERN.test(time) ? time : value
}

/** ค่าถัดไปหลังกดปุ่ม 1 ครั้ง เป็น string เสมอ · ช่องว่างเริ่มจาก min · เวลาใช้หน่วยนาทีและไม่ข้ามเที่ยงคืน */
function nextValue({ type, value, step, min, max }, direction) {
  const isTime = type === 'time'
  const low = isTime ? 0 : min
  const high = isTime ? 24 * 60 - 1 : max
  const current = isTime ? (TIME_PATTERN.test(value) ? toMinutes(value) : NaN) : value === '' ? NaN : Number(value)
  const next = Number.isNaN(current) ? low : Math.min(high, Math.max(low, current + direction * step))
  return isTime ? toTime(next) : String(next)
}

/**
 * ช่องปรับค่าด้วยปุ่ม − / + โดยไม่ต้องพิมพ์ (Feature 14 · ผู้ใช้สั่ง 24 ธ.ค. 2569) กดค้างเพื่อเลื่อนต่อเนื่อง
 * เวลาแสดงแบบ 24 ชั่วโมงเสมอ (ไม่ใช้ input type="time" เพราะเบราว์เซอร์แสดง AM/PM ตามภาษาเครื่อง)
 * ยังพิมพ์ในช่องกลางได้ · ค่าเข้าและออกเป็น string เหมือน input ปกติ
 */
export default function StepperInput({ id, type = 'number', label, value, onChange, step = 1, min = 0, max = 999, disabled = false, invalid = false }) {
  const { t } = useLang()
  const latest = useRef(null)
  const timer = useRef(null)
  const held = useRef(false)

  // ตัวจับเวลาตอนกดค้างต้องเห็นค่าล่าสุดเสมอ
  useEffect(() => {
    latest.current = { type, value, step, min, max, onChange }
  })

  useEffect(() => () => clearTimeout(timer.current), [])

  function stepOnce(direction) {
    const next = nextValue(latest.current, direction)
    if (next === latest.current.value) return false
    latest.current.onChange(next)
    return true
  }

  function stopHold() {
    clearTimeout(timer.current)
  }

  function startHold(direction) {
    stopHold()
    held.current = false
    const repeat = () => {
      held.current = true
      if (stepOnce(direction)) timer.current = setTimeout(repeat, HOLD_REPEAT_MS)
    }
    timer.current = setTimeout(repeat, HOLD_DELAY_MS)
  }

  function handleClick(event, direction) {
    stopHold()
    // detail = 0 คือกดจากคีย์บอร์ด · หลังกดค้างไม่นับ click ที่ตามมาอีก 1 ครั้ง
    if (held.current && event.detail !== 0) {
      held.current = false
      return
    }
    stepOnce(direction)
  }

  const renderButton = (direction, labelKey, path) => (
    <button
      type="button"
      className="settings-stepper__btn"
      aria-label={t(labelKey, { label })}
      disabled={disabled}
      onPointerDown={(event) => event.button === 0 && startHold(direction)}
      onPointerUp={stopHold}
      onPointerLeave={stopHold}
      onPointerCancel={stopHold}
      onContextMenu={(event) => event.preventDefault()}
      onClick={(event) => handleClick(event, direction)}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
        <path d={path} />
      </svg>
    </button>
  )

  return (
    <div className={`settings-stepper${invalid ? ' settings-stepper--invalid' : ''}`}>
      {renderButton(-1, 'settings.rulesStepDown', 'M5 12h14')}
      <input
        id={id}
        type={type === 'time' ? 'text' : type}
        className="settings-stepper__input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        aria-invalid={invalid}
        {...(type === 'time'
          ? { inputMode: 'numeric', maxLength: 5, placeholder: '--:--', autoComplete: 'off', onBlur: () => value && onChange(normalizeTime(value)) }
          : { min, max, step: 'any', inputMode: 'decimal' })}
      />
      {renderButton(1, 'settings.rulesStepUp', 'M5 12h14M12 5v14')}
    </div>
  )
}
