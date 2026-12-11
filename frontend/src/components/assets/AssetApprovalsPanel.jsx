import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ASSET_REQUEST_TYPES,
  approveAssetRequest,
  listAllAssetRequests,
  listAvailableAssets,
  mapAssetError,
  rejectAssetRequest,
} from '../../api/assets.js'
import { DataTable, ErrorMessage, StatusBadge } from '../common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { Toast } from '../../pages/attendanceShared.jsx'
import '../../pages/admin/assets.css'

const REQ_STATUS = {
  pending: { label: 'รออนุมัติ', variant: 'warning' },
  approved: { label: 'อนุมัติแล้ว', variant: 'success' },
  rejected: { label: 'ไม่อนุมัติ', variant: 'danger' },
}

/** onChanged: เรียกหลังอนุมัติหรือปฏิเสธสำเร็จ ให้หน้าที่ใช้แผงนี้อัปเดตจำนวนคำขอค้าง */
export default function AssetApprovalsPanel({ onChanged } = {}) {
  const { user, role } = useAuth()
  const isSuperAdmin = role === 'SA'
  const companyId = isSuperAdmin ? undefined : Number(user?.company_id || 1)

  const [statusFilter, setStatusFilter] = useState('pending')
  const [requests, setRequests] = useState([])
  const [availableStock, setAvailableStock] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [toast, setToast] = useState(null)

  const [selected, setSelected] = useState(null)
  const [returnedStatus, setReturnedStatus] = useState('repair')
  const [returnedCondition, setReturnedCondition] = useState('')
  const [replacementId, setReplacementId] = useState('')
  const [comment, setComment] = useState('')
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [reqRes, stockRes] = await Promise.all([
        listAllAssetRequests({ company_id: companyId, status: statusFilter }),
        listAvailableAssets({ company_id: companyId }),
      ])
      setRequests(reqRes?.data || [])
      setAvailableStock(stockRes?.data || [])
    } catch (err) {
      setError(mapAssetError(err))
    } finally {
      setLoading(false)
    }
  }, [companyId, statusFilter])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) loadData()
    })
    return () => {
      cancelled = true
    }
  }, [loadData])

  useEffect(() => {
    if (!selected) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setSelected(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selected])

  function openDetail(req) {
    setActionError(null)
    setComment('')
    setReturnedStatus(req.type === 'replace' ? 'repair' : 'available')
    setReturnedCondition(req.asset_condition || '')
    const companyStock = availableStock.filter((a) => a.company_id === req.company_id)
    setReplacementId(
      req.replacement_asset_id
        ? String(req.replacement_asset_id)
        : companyStock[0]
          ? String(companyStock[0].id)
          : '',
    )
    setSelected(req)
  }

  async function handleApprove() {
    if (!selected) return
    setActionError(null)
    setSaving(true)
    try {
      const res = await approveAssetRequest(selected.id, {
        comment,
        returned_status: returnedStatus,
        returned_condition: returnedCondition,
        replacement_asset_id:
          selected.type === 'replace' && replacementId ? Number(replacementId) : null,
        actorName: user?.name || role,
      })
      setToast({ type: 'success', message: res?.message || 'อนุมัติคำขอทรัพย์สินเรียบร้อยแล้ว' })
      setSelected(null)
      await loadData()
      onChanged?.()
    } catch (err) {
      setActionError(mapAssetError(err))
    } finally {
      setSaving(false)
    }
  }

  async function handleReject() {
    if (!selected) return
    if (!comment.trim()) {
      setActionError({ code: 'VALIDATION_ERROR', message: 'กรุณาระบุเหตุผลการปฏิเสธก่อนยืนยัน' })
      return
    }
    setActionError(null)
    setSaving(true)
    try {
      const res = await rejectAssetRequest(selected.id, {
        comment: comment.trim(),
        actorName: user?.name || role,
      })
      setToast({ type: 'success', message: res?.message || 'ปฏิเสธคำขอทรัพย์สินเรียบร้อยแล้ว' })
      setSelected(null)
      await loadData()
      onChanged?.()
    } catch (err) {
      setActionError(mapAssetError(err))
    } finally {
      setSaving(false)
    }
  }

  const columns = useMemo(
    () => [
      {
        key: 'request_code',
        label: 'รหัส / พนักงาน',
        render: (r) => (
          <div>
            <strong className="ast-mono">{r.request_code}</strong> · <strong>{r.employee_name}</strong>
            <div className="ast-muted">
              {r.employee_code} · {r.team_name} · {r.company_name}
            </div>
          </div>
        ),
      },
      {
        key: 'type',
        label: 'ประเภทคำขอ',
        render: (r) => (
          <StatusBadge
            variant={r.type === 'borrow' ? 'info' : r.type === 'replace' ? 'warning' : 'neutral'}
            showDot={false}
            label={ASSET_REQUEST_TYPES[r.type] || r.type}
          />
        ),
      },
      {
        key: 'asset',
        label: 'ทรัพย์สิน',
        render: (r) => (
          <div>
            <strong className="ast-mono">{r.asset_code}</strong> · {r.asset_name}
            <div className="ast-muted">{r.asset_condition}</div>
          </div>
        ),
      },
      {
        key: 'reason',
        label: 'เหตุผล',
        render: (r) => r.reason,
      },
      {
        key: 'status',
        label: 'สถานะ',
        render: (r) => {
          const st = REQ_STATUS[r.status] || { label: r.status, variant: 'neutral' }
          return <StatusBadge variant={st.variant} label={st.label} />
        },
      },
      {
        key: 'actions',
        label: 'จัดการ',
        align: 'right',
        render: (r) => (
          <button
            type="button"
            className="ast-btn ast-btn--secondary"
            onClick={() => openDetail(r)}
          >
            ดูรายละเอียด
          </button>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [availableStock],
  )

  const matchingStock = selected
    ? availableStock.filter((a) => a.company_id === selected.company_id)
    : []

  return (
    <section className="ast-card" aria-label="คำขอทรัพย์สินรออนุมัติ">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <div className="ast-card__head">
        <div>
          <h2 className="ast-card__title">คำขอทรัพย์สินรออนุมัติ</h2>
          <p className="ast-muted">
            HR / Admin / Super admin อนุมัติคำขอยืม ขอคืน และขอเปลี่ยนทรัพย์สิน (อัปเดตผู้ถือครองอัตโนมัติ)
          </p>
        </div>
        <select
          className="ast-select"
          aria-label="กรองสถานะคำขอทรัพย์สิน"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="pending">รออนุมัติ</option>
          <option value="approved">อนุมัติแล้ว</option>
          <option value="rejected">ไม่อนุมัติ</option>
          <option value="all">ทุกสถานะ</option>
        </select>
      </div>

      {error && <ErrorMessage error={error} showCode onRetry={loadData} />}

      <DataTable
        columns={columns}
        rows={requests}
        rowKey={(r) => r.id}
        loading={loading}
        emptyMessage="ไม่มีคำขอทรัพย์สินตามเงื่อนไขที่เลือก"
      />

      {selected && (
        <div
          className="ast-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="รายละเอียดคำขอทรัพย์สิน"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelected(null)
          }}
        >
          <div className="ast-modal">
            <div className="ast-modal__head">
              <div>
                <h2 className="ast-card__title">
                  คำขอทรัพย์สิน ({selected.request_code}) · {ASSET_REQUEST_TYPES[selected.type]}
                </h2>
                <p className="ast-muted">
                  ยื่นโดย {selected.employee_name} ({selected.employee_code}) · {selected.company_name}
                </p>
              </div>
              <button
                type="button"
                className="ast-btn ast-btn--secondary"
                onClick={() => setSelected(null)}
              >
                ปิด
              </button>
            </div>

            {actionError && <ErrorMessage error={actionError} showCode />}

            <div className="ast-scan-result">
              <div className="ast-kv-grid">
                <div>
                  <div className="ast-kv-label">ทรัพย์สินชิ้นเดิม</div>
                  <div className="ast-kv-val">
                    <span className="ast-mono">{selected.asset_code}</span> · {selected.asset_name}
                  </div>
                </div>
                <div>
                  <div className="ast-kv-label">สถานะคำขอ</div>
                  <div className="ast-kv-val">
                    <StatusBadge
                      variant={(REQ_STATUS[selected.status] || {}).variant || 'neutral'}
                      label={(REQ_STATUS[selected.status] || {}).label || selected.status}
                    />
                  </div>
                </div>
                <div className="ast-field--full">
                  <div className="ast-kv-label">เหตุผลจากพนักงาน</div>
                  <div className="ast-kv-val">{selected.reason}</div>
                </div>
              </div>
            </div>

            {selected.status === 'pending' && (selected.type === 'return' || selected.type === 'replace') && (
              <div className="ast-form-grid ast-form-grid--2">
                <div className="ast-field">
                  <label htmlFor="ast-ret-status">สถานะทรัพย์สินชิ้นเดิมหลังรับคืน *</label>
                  <select
                    id="ast-ret-status"
                    className="ast-select"
                    value={returnedStatus}
                    onChange={(e) => setReturnedStatus(e.target.value)}
                  >
                    <option value="available">พร้อมใช้งาน (กลับเข้าคลัง)</option>
                    <option value="repair">ส่งซ่อม</option>
                    <option value="retired">ปลดระวาง</option>
                  </select>
                </div>
                <div className="ast-field">
                  <label htmlFor="ast-ret-cond">สภาพหลังรับคืน</label>
                  <input
                    id="ast-ret-cond"
                    type="text"
                    className="ast-input"
                    value={returnedCondition}
                    onChange={(e) => setReturnedCondition(e.target.value)}
                  />
                </div>
                {selected.type === 'replace' && (
                  <div className="ast-field ast-field--full">
                    <label htmlFor="ast-rep-asset">เลือกทรัพย์สินชิ้นใหม่จ่ายแทน (คลังบริษัทเดียวกัน)</label>
                    <select
                      id="ast-rep-asset"
                      className="ast-select"
                      value={replacementId}
                      onChange={(e) => setReplacementId(e.target.value)}
                    >
                      {matchingStock.length === 0 && (
                        <option value="">ไม่มีอุปกรณ์ว่างในคลังบริษัทนี้</option>
                      )}
                      {matchingStock.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.asset_code} — {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            {selected.status === 'pending' && (
              <>
                <div className="ast-field">
                  <label htmlFor="ast-apr-comment">
                    ความเห็นผู้อนุมัติ (บังคับกรอกเมื่อปฏิเสธ)
                  </label>
                  <textarea
                    id="ast-apr-comment"
                    className="ast-textarea"
                    placeholder="ระบุความเห็นหรือเหตุผลการปฏิเสธ..."
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                  />
                </div>
                <div className="ast-form-foot">
                  <button
                    type="button"
                    className="ast-btn ast-btn--secondary"
                    disabled={saving}
                    onClick={handleReject}
                  >
                    ปฏิเสธคำขอ
                  </button>
                  <button
                    type="button"
                    className="ast-btn ast-btn--primary"
                    disabled={saving}
                    onClick={handleApprove}
                  >
                    {saving ? 'กำลังดำเนินการ...' : 'อนุมัติคำขอ'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
