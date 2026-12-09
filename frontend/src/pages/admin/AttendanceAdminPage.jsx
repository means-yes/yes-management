// หน้าการลงเวลาของพนักงาน (Feature 4 · มุมมองผู้ดูแล HR, Admin, Super admin)
import { useEffect, useState } from 'react'
import { attendanceApi } from '../../api/attendance.js'
import { ConfirmDialog, DataTable, ErrorMessage } from '../../components/common/index.js'
import { bangkokToday, formatDate, formatTime, STATUS_LABELS } from '../attendanceFormat.js'
import { AttendanceStatusBadge, Toast } from '../attendanceShared.jsx'

export default function AttendanceAdminPage() {
  const [filters, setFilters] = useState(() => ({
    date_from: bangkokToday(),
    date_to: bangkokToday(),
    status: '',
    exempt: '',
  }))
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [refreshKey, setRefreshKey] = useState(0)

  const [rows, setRows] = useState([])
  const [meta, setMeta] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [toast, setToast] = useState(null)

  const [target, setTarget] = useState(null)
  const [saving, setSaving] = useState(false)
  const [exemptError, setExemptError] = useState(null)

  // หน่วงการค้นหา เพื่อไม่ยิง API ทุกตัวอักษร
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim())
      setPage(1)
    }, 350)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    let cancelled = false
    async function fetchRows() {
      setLoading(true)
      setError(null)
      try {
        const res = await attendanceApi.list({ ...filters, q: query, page, per_page: 20 })
        if (!cancelled) {
          setRows(res.data ?? [])
          setMeta(res.meta)
        }
      } catch (e) {
        if (!cancelled) setError(e)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    fetchRows()
    return () => {
      cancelled = true
    }
  }, [filters, query, page, refreshKey])

  const setFilter = (key) => (e) => {
    setFilters({ ...filters, [key]: e.target.value })
    setPage(1)
  }

  async function confirmExempt(reason) {
    setSaving(true)
    setExemptError(null)
    try {
      const res = await attendanceApi.exempt(target.id, reason)
      setToast({ type: 'success', message: `${res.message} · ${target.employee?.name ?? ''}` })
      setTarget(null)
      setRefreshKey((k) => k + 1)
    } catch (e) {
      setExemptError(e)
    } finally {
      setSaving(false)
    }
  }

  const columns = [
    { key: 'work_date', label: 'วันที่', render: (r) => formatDate(r.work_date) },
    {
      key: 'employee',
      label: 'พนักงาน',
      render: (r) => (
        <div className="att-cell">
          <span className="att-cell__main">{r.employee?.name}</span>
          <span className="att-cell__sub">
            {r.employee?.employee_code} · {r.employee?.team ?? 'ไม่มีทีม'}
          </span>
        </div>
      ),
    },
    { key: 'check_in', label: 'เข้า', render: (r) => formatTime(r.check_in, true) },
    { key: 'check_out', label: 'ออก', render: (r) => formatTime(r.check_out) },
    { key: 'status', label: 'สถานะ', render: (r) => <AttendanceStatusBadge row={r} /> },
    {
      key: 'location',
      label: 'จุด / IP',
      render: (r) => (
        <div className="att-cell">
          <span>{r.location?.name ?? '-'}</span>
          <span className="att-cell__sub">{r.ip_address ?? '-'}</span>
        </div>
      ),
    },
    {
      key: 'note',
      label: 'เหตุผลยกเว้น',
      render: (r) => <span className="att-note">{r.is_exempt ? r.exception_note : '-'}</span>,
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (r) =>
        ['late', 'absent_half_morning'].includes(r.status) && !r.is_exempt ? (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setExemptError(null)
              setTarget(r)
            }}
          >
            ยกเว้น
          </button>
        ) : null,
    },
  ]

  const isAbsent = target?.status === 'absent_half_morning'

  return (
    <div className="att-page">
      <header className="att-header">
        <div>
          <h1 className="att-header__title">การลงเวลาของพนักงาน</h1>
          <p className="att-header__sub">
            ตรวจสอบการลงเวลาและพิจารณายกเว้นการสาย
            {meta ? ` · ${formatDate(meta.date_from)}${meta.date_to !== meta.date_from ? ` ถึง ${formatDate(meta.date_to)}` : ''}` : ''}
          </p>
        </div>
      </header>

      <Toast toast={toast} onClose={() => setToast(null)} />
      {error && <ErrorMessage error={error} showCode onRetry={() => setRefreshKey((k) => k + 1)} />}

      <section className="att-card">
        <DataTable
          columns={columns}
          rows={rows}
          loading={loading}
          emptyMessage="ไม่พบการลงเวลาตามเงื่อนไขที่เลือก"
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="ค้นหารหัสหรือชื่อพนักงาน"
          filters={
            <div className="att-filters">
              <input type="date" className="input-control" aria-label="ตั้งแต่วันที่" value={filters.date_from} onChange={setFilter('date_from')} />
              <span className="att-cell__sub">ถึง</span>
              <input type="date" className="input-control" aria-label="ถึงวันที่" value={filters.date_to} min={filters.date_from} onChange={setFilter('date_to')} />
              <select className="input-control" aria-label="สถานะ" value={filters.status} onChange={setFilter('status')}>
                <option value="">ทุกสถานะ</option>
                {Object.entries(STATUS_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
              <select className="input-control" aria-label="การยกเว้น" value={filters.exempt} onChange={setFilter('exempt')}>
                <option value="">ทั้งหมด</option>
                <option value="0">ยังไม่ยกเว้น</option>
                <option value="1">ยกเว้นแล้ว</option>
              </select>
            </div>
          }
          pagination={
            meta && {
              page: meta.current_page,
              totalPages: meta.last_page,
              total: meta.total,
              onPageChange: setPage,
            }
          }
        />
      </section>

      <ConfirmDialog
        open={Boolean(target)}
        title={isAbsent ? 'ยกเว้นขาดครึ่งเช้า (เหตุสุดวิสัย)' : 'ยกเว้นการสาย'}
        description={
          target &&
          `${target.employee?.name} · ${formatDate(target.work_date)} · เข้า ${formatTime(target.check_in, true)}${
            isAbsent ? ' · การเข้างานหลังเวลาตัดขาดครึ่งเช้ายกเว้นได้เฉพาะเหตุสุดวิสัย' : ''
          }${exemptError ? ` — ไม่สำเร็จ: ${exemptError.message}` : ''}`
        }
        confirmLabel="ยืนยันการยกเว้น"
        showReason
        requireReason
        reasonLabel="เหตุผลการยกเว้น"
        reasonPlaceholder={isAbsent ? 'ระบุเหตุสุดวิสัย เช่น น้ำท่วมฉับพลัน' : 'เช่น รถไฟฟ้าขัดข้อง'}
        loading={saving}
        onConfirm={confirmExempt}
        onCancel={() => setTarget(null)}
      />
    </div>
  )
}
