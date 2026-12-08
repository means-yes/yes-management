import { useId } from 'react'

// ช่องกรอกข้อมูลพร้อมข้อความ error ใต้ช่อง (errors มาจาก ApiError.errors ตาม ADR-0004)
export default function FormField({ label, name, errors, hint, ...inputProps }) {
  const id = useId()
  const messages = errors?.[name] ?? []
  const describedBy = [hint ? `${id}-hint` : null, messages.length ? `${id}-error` : null].filter(Boolean).join(' ')

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={name}
        aria-invalid={messages.length > 0}
        aria-describedby={describedBy || undefined}
        {...inputProps}
      />
      {hint && (
        <small id={`${id}-hint`} className="field-hint">
          {hint}
        </small>
      )}
      {messages.length > 0 && (
        <small id={`${id}-error`} className="field-error">
          {messages[0]}
        </small>
      )}
    </div>
  )
}
