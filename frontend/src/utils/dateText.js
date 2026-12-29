/** วันที่ของหน้าทดลองงาน เช่น 2026-01-15 → 15/01/2026 */
export function formatDateDDMMYYYY(ymd) {
  if (!ymd || typeof ymd !== 'string') return '-'
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ymd
}

/** วันที่และเวลาจาก ISO ของ Backend (+07:00) เช่น 15/01/2026 16:30 */
export function formatDateTimeDDMMYYYY(iso) {
  const time = typeof iso === 'string' ? iso.match(/[T ](\d{2}:\d{2})/) : null
  return time ? `${formatDateDDMMYYYY(iso)} ${time[1]}` : formatDateDDMMYYYY(iso)
}
