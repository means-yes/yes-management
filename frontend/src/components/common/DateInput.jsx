import { useRef, useState } from 'react'
import { useLang } from '../../contexts/languageContextValue.js'

// ภาษาไทยแสดงและรับปีเป็น พ.ศ. ให้ตรงกับ formatDate (th-TH) · ค่าที่ส่งออก (onChange) เป็น ISO ค.ศ. เสมอ
const BUDDHIST_ERA_OFFSET = 543

function eraOffsetOf(lang) {
  return lang === 'en' ? 0 : BUDDHIST_ERA_OFFSET
}

function isoToDisplay(iso, eraOffset = 0) {
  if (!iso || typeof iso !== 'string') return ''
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim())
  if (!match) return ''
  return `${match[3]}/${match[2]}/${Number(match[1]) + eraOffset}`
}

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

function daysInMonth(month, year) {
  if (month === 2) return isLeapYear(year) ? 29 : 28
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30
  return 31
}

function displayToIso(display, eraOffset = 0) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(display.trim())
  if (!match) return null
  const day = Number(match[1])
  const month = Number(match[2])
  const year = Number(match[3]) - eraOffset
  if (year < 1900 || year > 2100) return null
  if (month < 1 || month > 12) return null
  if (day < 1 || day > daysInMonth(month, year)) return null
  return `${year}-${match[2]}-${match[1]}`
}

function formatDateDigits(raw) {
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}

function isWithinBounds(iso, min, max) {
  if (min && iso < min) return false
  if (max && iso > max) return false
  return true
}

export default function DateInput({
  id,
  name,
  value = '',
  onChange,
  min,
  max,
  disabled = false,
  required = false,
  className = '',
  style,
  'aria-label': ariaLabel,
  // สถานะช่องผิดสำหรับโปรแกรมอ่านหน้าจอ เหมือน <input type="date"> เดิมก่อนเปลี่ยนเป็น DateInput (9a69104)
  'aria-invalid': ariaInvalid,
  placeholder,
}) {
  const { lang } = useLang()
  const eraOffset = eraOffsetOf(lang)
  const [text, setText] = useState(() => isoToDisplay(value, eraOffset))
  const [prevValue, setPrevValue] = useState(value)
  const [prevLang, setPrevLang] = useState(lang)
  const hiddenDateRef = useRef(null)

  // ค่าจากภายนอกหรือภาษาเปลี่ยน: แสดงข้อความใหม่ตามค่า ISO และระบบปีของภาษานั้น
  if (value !== prevValue || lang !== prevLang) {
    setPrevValue(value)
    setPrevLang(lang)
    setText(isoToDisplay(value, eraOffset))
  }

  const emitChange = (nextIso) => {
    if (onChange) {
      onChange({ target: { value: nextIso, name } })
    }
  }

  const handleTextChange = (e) => {
    const formatted = formatDateDigits(e.target.value)
    setText(formatted)

    if (formatted === '') {
      emitChange('')
      return
    }

    if (formatted.length === 10) {
      const nextIso = displayToIso(formatted, eraOffset)
      if (nextIso && isWithinBounds(nextIso, min, max)) {
        emitChange(nextIso)
      }
    }
  }

  const handleBlur = () => {
    if (text.trim() === '') {
      if (value) emitChange('')
      return
    }
    const nextIso = displayToIso(text, eraOffset)
    if (nextIso && isWithinBounds(nextIso, min, max)) {
      if (nextIso !== value) emitChange(nextIso)
    } else {
      setText(isoToDisplay(value, eraOffset))
    }
  }

  const handlePickerChange = (e) => {
    const nextIso = e.target.value || ''
    setText(isoToDisplay(nextIso, eraOffset))
    emitChange(nextIso)
  }

  const openPicker = () => {
    if (disabled) return
    const input = hiddenDateRef.current
    if (!input) return
    if (typeof input.showPicker === 'function') {
      try {
        input.showPicker()
        return
      } catch {
        // Fallback to click if showPicker is blocked
      }
    }
    input.click()
  }

  return (
    <div
      className={`date-input-wrap${disabled ? ' date-input-wrap--disabled' : ''}${className ? ` ${className}` : ''}`}
      style={style}
    >
      <input
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        className="date-input-wrap__text"
        value={text}
        onChange={handleTextChange}
        onBlur={handleBlur}
        placeholder={placeholder ?? (eraOffset ? 'วว/ดด/ปปปป' : 'dd/mm/yyyy')}
        disabled={disabled}
        required={required}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid || undefined}
        maxLength={10}
        autoComplete="off"
      />
      <button
        type="button"
        className="date-input-wrap__btn"
        onClick={openPicker}
        disabled={disabled}
        aria-label="เลือกวันที่"
        tabIndex={disabled ? -1 : 0}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      </button>
      <input
        ref={hiddenDateRef}
        type="date"
        className="date-input-wrap__native"
        tabIndex={-1}
        aria-hidden="true"
        value={value || ''}
        min={min}
        max={max}
        disabled={disabled}
        onChange={handlePickerChange}
      />
    </div>
  )
}
