import { useState } from 'react'
import { updateSystemSettings } from '../../../api/settings.js'
import { ErrorMessage, FormField, StatusBadge } from '../../../components/common/index.js'
import './settings.css'

// ช่วงค่าตรงกับ SystemSettingRequest ฝั่ง Backend
const NUMBER_RULES = {
  late_count_limit: { min: 1, max: 31, step: 1, unit: 'ครั้ง' },
  reminder_minutes: { min: 0, max: 120, step: 5, unit: 'นาที' },
  approval_deadline_days: { min: 0, max: 28, step: 1, unit: 'วัน' },
}

const SECTIONS = [
  {
    title: 'เวลาทำงาน',
    fields: [
      { key: 'checkin_open_time', type: 'time', label: 'เปิดรับ check in ตั้งแต่', hint: 'ก่อนเวลานี้ระบบปฏิเสธการ check in' },
      { key: 'work_start', type: 'time', label: 'เวลาเข้างาน', hint: 'เวลาเข้างานมาตรฐานของบริษัท' },
      { key: 'half_day_split', type: 'time', label: 'แบ่งครึ่งเช้า / ครึ่งบ่าย', hint: 'ใช้คิดการลาครึ่งวัน' },
      { key: 'work_end', type: 'time', label: 'เวลาเลิกงาน' },
    ],
  },
  {
    title: 'การมาสาย',
    fields: [
      { key: 'late_threshold', type: 'time', label: 'นับขาดครึ่งเช้าทันทีตั้งแต่', hint: 'ใช้เวลาเดียวกันทุกคน ไม่เลื่อนตามเวลาเข้างานรายคน' },
      { key: 'late_count_limit', type: 'number', label: 'สายครบกี่ครั้งนับเป็นขาดครึ่งเช้า 1 ครั้ง', hint: 'นับสะสมในปีปฏิทินเดียวกัน' },
    ],
  },
  {
    title: 'แจ้งเตือนและการอนุมัติ',
    fields: [
      { key: 'reminder_minutes', type: 'number', label: 'แจ้งเตือน check in ล่วงหน้า', hint: 'นับถอยจากเวลาเข้างานของแต่ละคน' },
      { key: 'approval_deadline_days', type: 'number', label: 'ต้องอนุมัติคำขอก่อนสิ้นเดือน', hint: 'ใช้กับคำขอลาและคำขอแก้เวลา' },
    ],
  },
]

const ALL_KEYS = SECTIONS.flatMap((s) => s.fields.map((f) => f.key))

function toForm(setting) {
  return Object.fromEntries(ALL_KEYS.map((key) => [key, setting?.[key] ?? '']))
}

function toMinutes(time) {
  if (!/^\d{2}:\d{2}$/.test(time || '')) return null
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

function fromMinutes(total) {
  const t = ((total % 1440) + 1440) % 1440
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}

/** ตรวจลำดับเวลาแบบเดียวกับ Backend เพื่อเตือนก่อนกดบันทึก */
function orderWarnings(form) {
  const t = Object.fromEntries(['checkin_open_time', 'work_start', 'late_threshold', 'half_day_split', 'work_end'].map((k) => [k, toMinutes(form[k])]))
  const warnings = {}
  const check = (key, ok, message) => {
    if (t[key] !== null && !ok) warnings[key] = message
  }
  if (t.work_start === null) return warnings
  check('checkin_open_time', t.checkin_open_time < t.work_start, 'ต้องก่อนเวลาเข้างาน')
  check('late_threshold', t.late_threshold > t.work_start, 'ต้องหลังเวลาเข้างาน')
  check('half_day_split', t.half_day_split > t.work_start, 'ต้องหลังเวลาเข้างาน')
  check('work_end', t.work_end > t.work_start, 'ต้องหลังเวลาเข้างาน')
  if (!warnings.half_day_split && t.work_end !== null) {
    check('half_day_split', t.half_day_split < t.work_end, 'ต้องก่อนเวลาเลิกงาน')
  }
  return warnings
}

/** แท็บ 1: กติกาทั้งบริษัท (SYSTEM_SETTING) · 1 บริษัท 1 ชุด */
export default function CompanyRulesTab({ settings, loading, onChanged }) {
  const [companyId, setCompanyId] = useState('')
  const selectedId = companyId || (settings[0] ? String(settings[0].company_id) : '')
  const selected = settings.find((s) => String(s.company_id) === selectedId)

  return (
    <div className="card-stack">
      <div className="card-head">
        <div>
          <h2 className="h2">กติกาทั้งบริษัท</h2>
          <div className="mut">ค่าที่บันทึกมีผลกับการคำนวณครั้งถัดไปทันที และบันทึกลงประวัติระบบทุกครั้ง</div>
        </div>
      </div>

      {loading && settings.length === 0 && <div className="mut">กำลังโหลดข้อมูล...</div>}

      {settings.length > 1 && (
        <div className="rules-company-chips" role="radiogroup" aria-label="เลือกบริษัท">
          {settings.map((s) => (
            <button
              key={s.company_id}
              type="button"
              role="radio"
              aria-checked={String(s.company_id) === selectedId}
              className={`rules-chip ${String(s.company_id) === selectedId ? 'rules-chip--active' : ''}`}
              onClick={() => setCompanyId(String(s.company_id))}
            >
              {s.company_label}
              {!s.configured && <span className="rules-chip__dot" title="ยังไม่ได้ตั้งค่า" />}
            </button>
          ))}
        </div>
      )}

      {selected && (
        // key ทำให้ฟอร์มเริ่มค่าใหม่เมื่อเปลี่ยนบริษัทหรือข้อมูลถูกโหลดใหม่
        <RulesForm key={`${selected.company_id}-${selected.updated_at}`} setting={selected} onChanged={onChanged} />
      )}
    </div>
  )
}

function RulesForm({ setting, onChanged }) {
  const [form, setForm] = useState(() => toForm(setting))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const serverErrors = error?.errors || {}
  const warnings = orderWarnings(form)
  const initial = toForm(setting)
  const dirty = ALL_KEYS.some((key) => String(form[key]) !== String(initial[key]))
  const complete = ALL_KEYS.every((key) => form[key] !== '' && form[key] !== null)

  function setField(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const payload = { ...form }
      for (const key of Object.keys(NUMBER_RULES)) {
        payload[key] = form[key] === '' ? null : Number(form[key])
      }
      const response = await updateSystemSettings(setting.company_id, payload)
      onChanged(response?.message || 'บันทึกกติกาทั้งบริษัทเรียบร้อยแล้ว')
    } catch (err) {
      setError(err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="rules-layout" onSubmit={handleSubmit} noValidate>
      <div className="rules-main">
        <div className="rules-status">
          <strong>{setting.company_label}</strong>
          {setting.configured ? (
            <StatusBadge variant="success" label="ตั้งค่าแล้ว" showDot={false} />
          ) : (
            <StatusBadge variant="warning" label="ยังไม่ได้ตั้งค่า กรุณากรอกให้ครบทุกช่อง" showDot={false} />
          )}
        </div>

        {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

        {SECTIONS.map((section) => (
          <fieldset key={section.title} className="rules-section" disabled={saving}>
            <legend className="rules-section__title">{section.title}</legend>
            <div className="rules-grid">
              {section.fields.map((field) => {
                const id = `rules-${field.key}`
                const fieldError = serverErrors[field.key] || warnings[field.key]
                return (
                  <FormField key={field.key} label={field.label} htmlFor={id} required helperText={field.hint} error={fieldError}>
                    {field.type === 'time' ? (
                      <TimePicker id={id} value={form[field.key]} onChange={(v) => setField(field.key, v)} invalid={Boolean(fieldError)} />
                    ) : (
                      <Stepper
                        id={id}
                        value={form[field.key]}
                        onChange={(v) => setField(field.key, v)}
                        invalid={Boolean(fieldError)}
                        {...NUMBER_RULES[field.key]}
                      />
                    )}
                  </FormField>
                )
              })}
            </div>
          </fieldset>
        ))}

        <div className="rules-actions">
          <button type="button" className="btn btn-secondary btn-sm" disabled={!dirty || saving} onClick={() => { setForm(initial); setError(null) }}>
            คืนค่าเดิม
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving || !complete || (!dirty && setting.configured)}>
            {saving ? 'กำลังบันทึก...' : 'บันทึกกติกา'}
          </button>
        </div>
      </div>

      <RulesSummary form={form} />
    </form>
  )
}

/** เลือกชั่วโมงและนาทีแยกกัน เพื่อไม่ต้องพิมพ์และไม่ขึ้นกับรูปแบบ AM/PM ของเบราว์เซอร์ */
function TimePicker({ id, value, onChange, invalid }) {
  const [hour, minute] = /^\d{2}:\d{2}$/.test(value || '') ? value.split(':') : ['', '']
  const minutes = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'))
  // ค่าที่ไม่ลงตัว 5 นาที (เช่น 09:31) ยังต้องแสดงได้
  if (minute && !minutes.includes(minute)) minutes.push(minute)
  minutes.sort()

  function update(nextHour, nextMinute) {
    onChange(`${nextHour || '00'}:${nextMinute || '00'}`)
  }

  return (
    <div className="time-picker">
      <select
        id={id}
        className="input-control"
        aria-label="ชั่วโมง"
        aria-invalid={invalid}
        value={hour}
        onChange={(event) => update(event.target.value, minute)}
      >
        {!hour && <option value="">ชั่วโมง</option>}
        {Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')).map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      <span className="time-picker__sep">:</span>
      <select
        className="input-control"
        aria-label="นาที"
        aria-invalid={invalid}
        value={minute}
        onChange={(event) => update(hour, event.target.value)}
      >
        {!minute && <option value="">นาที</option>}
        {minutes.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
      <span className="time-picker__unit">น.</span>
    </div>
  )
}

/** ปุ่ม − / + พร้อมหน่วย ไม่ให้เกินช่วงที่ Backend รับ */
function Stepper({ id, value, onChange, min, max, step, unit, invalid }) {
  const current = value === '' || value === null ? null : Number(value)
  const clamp = (n) => Math.min(max, Math.max(min, n))

  return (
    <div className="stepper">
      <button type="button" className="stepper__btn" aria-label="ลดค่า" disabled={current !== null && current <= min} onClick={() => onChange(clamp((current ?? min) - step))}>
        −
      </button>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        className="input-control stepper__input"
        min={min}
        max={max}
        value={value}
        aria-invalid={invalid}
        onChange={(event) => onChange(event.target.value)}
      />
      <button type="button" className="stepper__btn" aria-label="เพิ่มค่า" disabled={current !== null && current >= max} onClick={() => onChange(clamp((current ?? min - step) + step))}>
        +
      </button>
      <span className="stepper__unit">{unit}</span>
    </div>
  )
}

/** สรุปเป็นประโยค เพื่อให้เห็นผลของค่าที่กรอกทันทีก่อนบันทึก */
function RulesSummary({ form }) {
  const start = toMinutes(form.work_start)
  const threshold = toMinutes(form.late_threshold)
  const show = (v) => v || '--:--'

  const lines = [
    ['check in', `รับ check in ตั้งแต่ ${show(form.checkin_open_time)} น.`],
    ['เวลางาน', `${show(form.work_start)} – ${show(form.work_end)} น. แบ่งครึ่งวันที่ ${show(form.half_day_split)} น.`],
    [
      'สาย',
      start !== null && threshold !== null && threshold > start
        ? `${form.work_start}:01 – ${fromMinutes(threshold - 1)}:59 น. สายครบ ${form.late_count_limit || '-'} ครั้งในปีนับเป็นขาดครึ่งเช้า 1 ครั้ง`
        : 'กรอกเวลาเข้างานและเวลานับขาดครึ่งเช้าให้ถูกต้อง',
    ],
    ['ขาดครึ่งเช้า', `ตั้งแต่ ${show(form.late_threshold)}:00 น. เป็นต้นไป`],
    [
      'แจ้งเตือน',
      start !== null && form.reminder_minutes !== ''
        ? `ก่อนเข้างาน ${form.reminder_minutes} นาที (คนที่เข้า ${form.work_start} น. จะได้รับเวลา ${fromMinutes(start - Number(form.reminder_minutes))} น.)`
        : '-',
    ],
    ['อนุมัติ', form.approval_deadline_days !== '' ? `ให้ครบก่อนสิ้นเดือน ${form.approval_deadline_days} วัน` : '-'],
  ]

  return (
    <aside className="rules-summary" aria-label="สรุปกติกา">
      <div className="rules-summary__title">สรุปกติกาที่จะใช้</div>
      <dl>
        {lines.map(([term, text]) => (
          <div key={term} className="rules-summary__row">
            <dt>{term}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
      <p className="rules-summary__note">ช่วงสายเริ่มจากเวลาเข้างานรายคนของพนักงานแต่ละคน ตัวอย่างนี้ใช้เวลาเข้างานมาตรฐาน</p>
    </aside>
  )
}
