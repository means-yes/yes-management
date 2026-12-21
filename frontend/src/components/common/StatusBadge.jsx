import './common.css'

const VALID_VARIANTS = ['success', 'warning', 'danger', 'info', 'neutral', 'purple', 'teal', 'brown', 'pink']

/**
 * ป้ายสถานะมาตรฐาน 5 ระดับสี (ADR-0005) และสีแยกประเภทคำขอเพิ่มเติม (purple, teal, brown, pink)
 * @param {{ variant?: 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'purple' | 'teal' | 'brown' | 'pink', label?: string, children?: React.ReactNode, showDot?: boolean }} props
 */
export default function StatusBadge({
  variant = 'neutral',
  label,
  children,
  showDot = true,
}) {
  const safeVariant = VALID_VARIANTS.includes(variant) ? variant : 'neutral'
  return (
    <span className={`status-badge status-badge--${safeVariant}`}>
      {showDot && <span className="status-badge__dot" aria-hidden="true" />}
      <span>{label ?? children}</span>
    </span>
  )
}
