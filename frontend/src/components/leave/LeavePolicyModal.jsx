import { useEffect, useState } from 'react'
import { listLeaveTypes } from '../../api/settings.js'
import { DataTable, ErrorMessage, StatusBadge } from '../common/index.js'
import './leave-quota.css'

/** Modal ดูกติกาวันลา (อ้างอิง mockup leave.html · อ่านค่าจาก API listLeaveTypes ไม่ hard-code) */
export default function LeavePolicyModal({ open, onClose }) {
  const [leaveTypes, setLeaveTypes] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    if (!open) return undefined
    let cancelled = false
    Promise.resolve()
      .then(() => {
        if (cancelled) return null
        setLoading(true)
        setError(null)
        return listLeaveTypes()
      })
      .then((res) => {
        if (cancelled || !res) return
        const items = Array.isArray(res?.data) ? res.data : []
        setLeaveTypes(items)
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
  }, [open, reloadTick])

  useEffect(() => {
    if (!open) return undefined
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        onClose?.()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open) return null

  const columns = [
    {
      key: 'name',
      label: 'ประเภทการลา',
      render: (row) => (
        <div className="lq-type-cell">
          <span className="lq-type-name">{row.name}</span>
          {row.code && <span className="lq-type-code">{row.code}</span>}
        </div>
      ),
    },
    {
      key: 'max_days_per_year',
      label: 'สิทธิ์ต่อปี',
      // วันรับค่าจ้าง และวันลาสูงสุดรวมไม่รับค่าจ้าง (11 ธ.ค. 2569)
      render: (row) => (
        <div>
          <span className="lq-num lq-num--strong">
            {row.max_days_per_year !== null && row.max_days_per_year !== undefined
              ? `รับค่าจ้าง ${row.max_days_per_year} วัน`
              : 'ตามที่บริษัทกำหนด'}
          </span>
          {row.max_days === null ? (
            <span className="lq-sub-note">เกินนี้ลาไม่รับค่าจ้างได้ไม่จำกัด</span>
          ) : Number(row.max_days) > Number(row.paid_days) ? (
            <span className="lq-sub-note">
              ลาได้สูงสุด {row.max_days} วัน (ไม่รับค่าจ้าง {Number(row.max_days) - Number(row.paid_days)} วัน)
            </span>
          ) : (
            <span className="lq-sub-note">ไม่มีลาไม่รับค่าจ้าง</span>
          )}
        </div>
      ),
    },
    {
      key: 'count_holidays',
      label: 'การนับวันหยุด',
      render: (row) => (
        <StatusBadge
          variant={row.count_holidays ? 'warning' : 'neutral'}
          label={row.count_holidays ? 'นับรวมวันหยุด' : 'ไม่นับวันหยุด'}
          showDot={false}
        />
      ),
    },
    {
      key: 'require_medical_cert_days',
      label: 'ใบรับรองแพทย์',
      render: (row) =>
        row.require_medical_cert_days
          ? `ลาติดกันตั้งแต่ ${row.require_medical_cert_days} วันขึ้นไป`
          : 'ไม่บังคับ',
    },
    {
      key: 'allow_team_overlap',
      label: 'การลาซ้อนในทีม',
      render: (row) => (
        <StatusBadge
          variant={row.allow_team_overlap ? 'success' : 'warning'}
          label={row.allow_team_overlap ? 'ลาซ้อนทีมได้' : 'ห้ามลาซ้อนในทีม'}
          showDot={false}
        />
      ),
    },
    {
      key: 'allow_during_probation',
      label: 'ช่วงทดลองงาน',
      render: (row) => (
        <StatusBadge
          variant={row.allow_during_probation ? 'info' : 'neutral'}
          label={row.allow_during_probation ? 'ใช้สิทธิ์ได้ทันที' : 'หลังผ่านทดลองงาน'}
          showDot={false}
        />
      ),
    },
  ]

  return (
    <div
      className="lq-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.()
      }}
    >
      <div
        className="lq-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="leave-policy-modal-title"
      >
        <div className="lq-modal__head">
          <div>
            <h2 id="leave-policy-modal-title" className="lq-modal__title">
              กติกาและเงื่อนไขการลาของบริษัท
            </h2>
            <p className="lq-modal__sub">
              อ่านค่าจากประเภทการลาที่ตั้งค่าในระบบโดยอัตโนมัติ · รีเซ็ตโควตาทุกวันที่ 31 ธันวาคม
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm lq-touch-btn"
            onClick={onClose}
            aria-label="ปิดหน้าต่างกติกาวันลา"
          >
            ปิด
          </button>
        </div>

        <div className="lq-modal__body">
          {error && (
            <ErrorMessage
              error={error}
              showCode
              onRetry={() => setReloadTick((t) => t + 1)}
              onDismiss={() => setError(null)}
            />
          )}

          <DataTable
            columns={columns}
            rows={leaveTypes}
            loading={loading}
            emptyMessage="ไม่พบข้อมูลกติกาการลาในระบบ"
          />
        </div>

        <div className="lq-modal__foot">
          <button type="button" className="btn btn-primary btn-sm lq-touch-btn" onClick={onClose}>
            รับทราบ
          </button>
        </div>
      </div>
    </div>
  )
}
