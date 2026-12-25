import StatusBadge from './StatusBadge.jsx'
import { ROLE_VARIANT } from './roleVariants.js'

/** ป้าย role · ทุก role กว้างเท่ากัน (.role-badge ใน common.css) */
export default function RoleBadge({ role, label }) {
  return (
    <span className="role-badge">
      <StatusBadge variant={ROLE_VARIANT[role] || 'neutral'} label={label} showDot={false} />
    </span>
  )
}
