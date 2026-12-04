import './common.css'

/**
 * คอมโพเนนต์ห่อช่องกรอกข้อมูลกลาง (ADR-0005)
 * รองรับการผูก validation error (HTTP 422) จาก ApiError.errors[fieldName]
 */
export default function FormField({
  label,
  htmlFor,
  required = false,
  helperText,
  error,
  children,
}) {
  const errorText = Array.isArray(error) ? error[0] : error
  const errorId = htmlFor ? `${htmlFor}-error` : undefined
  const helperId = htmlFor ? `${htmlFor}-helper` : undefined

  return (
    <div className="form-field">
      {label && (
        <label className="form-field__label" htmlFor={htmlFor}>
          {label}
          {required && (
            <span className="form-field__required" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}

      {children}

      {helperText && !errorText && (
        <p id={helperId} className="form-field__helper">
          {helperText}
        </p>
      )}

      {errorText && (
        <p id={errorId} className="form-field__error" role="alert">
          {errorText}
        </p>
      )}
    </div>
  )
}
