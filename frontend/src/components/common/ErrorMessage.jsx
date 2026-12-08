import './common.css'

/**
 * แสดงข้อความข้อผิดพลาดมาตรฐานตาม ADR-0004
 * รองรับทั้ง ApiError ({ message, code, status, errors }) และข้อความทั่วไป
 */
export default function ErrorMessage({
  error,
  title = 'ไม่สามารถดำเนินการได้',
  onRetry,
  onDismiss,
  showCode = false,
}) {
  if (!error) return null

  const message =
    typeof error === 'string'
      ? error
      : error.message || 'ระบบไม่สามารถดำเนินการได้ กรุณาลองใหม่อีกครั้ง'
  const code = typeof error === 'object' ? error.code : null

  return (
    <div className="error-banner" role="alert" aria-live="assertive">
      <div className="error-banner__content">
        {title && <p className="error-banner__title">{title}</p>}
        <p className="error-banner__message">{message}</p>
        {showCode && code && <span className="error-banner__code">รหัสอ้างอิง: {code}</span>}
      </div>

      {(onRetry || onDismiss) && (
        <div className="error-banner__actions">
          {onRetry && (
            <button type="button" className="btn btn-secondary" onClick={onRetry}>
              ลองใหม่อีกครั้ง
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onDismiss}
              aria-label="ปิดข้อความแจ้งเตือน"
            >
              ปิด
            </button>
          )}
        </div>
      )}
    </div>
  )
}
