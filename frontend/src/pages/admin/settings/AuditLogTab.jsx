import { useEffect, useState } from 'react'
import { listAuditLogs } from '../../../api/settings.js'
import { DataTable, ErrorMessage, StatusBadge } from '../../../components/common/index.js'

const ACTION_LABELS = {
  create: { label: 'เพิ่ม', variant: 'success' },
  update: { label: 'แก้ไข', variant: 'info' },
  delete: { label: 'ลบ', variant: 'danger' },
}

/** แท็บ 3: ประวัติระบบ (AUDIT_LOG) · ดูได้อย่างเดียว */
export default function AuditLogTab() {
  const [rows, setRows] = useState([])
  const [tables, setTables] = useState([])
  const [targetTable, setTargetTable] = useState('')
  const [page, setPage] = useState(1)
  const [lastPage, setLastPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    listAuditLogs({ target_table: targetTable, page })
      .then((res) => {
        if (cancelled) return
        setRows(res?.data || [])
        setTables(res?.filters?.target_tables || [])
        setLastPage(res?.meta?.last_page || 1)
        setError(null)
      })
      .catch((err) => {
        if (!cancelled) setError(err)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [targetTable, page])

  function changeFilter(value) {
    setLoading(true)
    setTargetTable(value)
    setPage(1)
  }

  function changePage(next) {
    setLoading(true)
    setPage(next)
  }

  const columns = [
    {
      key: 'acted_at',
      label: 'เวลา',
      render: (row) => (row.acted_at ? new Date(row.acted_at).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }) : '-'),
    },
    { key: 'actor', label: 'ผู้แก้ไข', render: (row) => row.actor?.email || 'ระบบ' },
    {
      key: 'action',
      label: 'การกระทำ',
      render: (row) => {
        const meta = ACTION_LABELS[row.action] || { label: row.action, variant: 'neutral' }
        return <StatusBadge variant={meta.variant} label={meta.label} showDot={false} />
      },
    },
    { key: 'target_table', label: 'ตาราง', render: (row) => `${row.target_table} #${row.target_id}` },
    { key: 'summary', label: 'รายละเอียด (ก่อน → หลัง)', render: (row) => row.summary || '-' },
    { key: 'reason', label: 'เหตุผล', render: (row) => row.reason || '-' },
  ]

  return (
    <div className="card-stack">
      <div className="card-head">
        <div>
          <h2 className="h2">ประวัติระบบ</h2>
          <div className="mut">ผู้ใดแก้ไขสิ่งใดในระบบเมื่อใด เรียงจากล่าสุด</div>
        </div>
        <select
          className="input-control"
          aria-label="กรองตามตาราง"
          value={targetTable}
          onChange={(event) => changeFilter(event.target.value)}
        >
          <option value="">ทุกตาราง</option>
          {tables.map((table) => (
            <option key={table} value={table}>
              {table}
            </option>
          ))}
        </select>
      </div>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      <DataTable columns={columns} rows={rows} loading={loading} emptyMessage="ยังไม่มีประวัติการแก้ไข" />

      {lastPage > 1 && (
        <div className="org-form-actions">
          <button type="button" className="btn btn-secondary btn-sm" disabled={page <= 1 || loading} onClick={() => changePage(page - 1)}>
            ก่อนหน้า
          </button>
          <span className="mut">
            หน้า {page} / {lastPage}
          </span>
          <button type="button" className="btn btn-secondary btn-sm" disabled={page >= lastPage || loading} onClick={() => changePage(page + 1)}>
            ถัดไป
          </button>
        </div>
      )}
    </div>
  )
}
