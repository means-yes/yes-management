import { SelectDropdown } from '../common/index.js'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ASSET_REQUEST_TYPES,
  approveAssetRequest,
  listAllAssetRequests,
  listAvailableAssets,
  mapAssetError,
  rejectAssetRequest,
} from '../../api/assets.js'
import { DataTable, EmployeeAvatar, ErrorMessage, InternTag, StatusBadge } from '../common/index.js'
import ApprovalStep from '../approvals/ApprovalStep.jsx'
import RequestSummary from '../approvals/RequestSummary.jsx'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { showsApprovalStep } from '../../utils/approvalStep.js'
import { Toast } from '../../pages/attendanceShared.jsx'
import '../../pages/admin/assets.css'
// รูปแบบหน้ารายละเอียดคำขอ (กล่องประเภทคำขอ ตารางข้อมูล ชื่อผู้ยื่น) ใช้ร่วมกับหน้าอนุมัติใบลา
import '../../pages/admin/approvals.css'

// ชื่อสถานะอ่านจาก i18n assets.reqStatus.<status>
const REQ_STATUS_VARIANTS = { pending: 'neutral', approved: 'success', rejected: 'danger', cancelled: 'neutral' }

// รายการที่เลือกจ่ายแทนได้: ชิ้นว่างของบริษัทเดียวกัน รวมชิ้นที่ผู้ยื่นขอไว้หากยังว่าง
// รายการว่างจาก Backend ไม่รวมชิ้นที่มีคำขอรออนุมัติ ชิ้นที่ขอไว้ในคำขอนี้จึงต้องเพิ่มเอง
function replacementOptions(req, stock) {
  const usable = stock.filter((a) => a.company_id === req.company_id)
  if (req.replacement_asset_status !== 'available' || usable.some((a) => a.id === req.replacement_asset_id)) {
    return usable
  }
  return [
    {
      id: req.replacement_asset_id,
      asset_code: req.replacement_asset_code,
      name: req.replacement_asset_name,
      company_id: req.company_id,
    },
    ...usable,
  ]
}

// ทรัพย์สินทดแทนเริ่มต้น: ที่ผู้ยื่นเลือกไว้หากยังว่าง ไม่ว่างให้ใช้รายการแรกที่ว่างของบริษัทเดียวกัน
// ค่าต้องเป็นชิ้นที่มีในรายการเสมอ ไม่เช่นนั้นช่องเลือกจะแสดงชิ้นหนึ่งแต่ส่งอีกชิ้น
function defaultReplacementId(req, stock) {
  const usable = replacementOptions(req, stock)
  const chosen = usable.find((a) => a.id === req.replacement_asset_id) || usable[0]
  return chosen ? String(chosen.id) : ''
}

/**
 * onChanged: เรียกหลังอนุมัติหรือปฏิเสธสำเร็จ ให้หน้าที่ใช้แผงนี้อัปเดตจำนวนคำขอค้าง
 * request + onClose: แสดงเฉพาะหน้าต่างรายละเอียดของคำขอนั้น ใช้จากแท็บ "ทั้งหมด" (23 ธ.ค. 2569) · onChanged ได้ข้อความผลการตัดสิน
 */
export default function AssetApprovalsPanel({ request = null, onClose, onChanged } = {}) {
  const { user, role } = useAuth()
  const { t } = useLang()
  const reqStatus = (status) => ({
    variant: REQ_STATUS_VARIANTS[status] || 'neutral',
    label: REQ_STATUS_VARIANTS[status] ? t(`assets.reqStatus.${status}`) : status,
  })
  const requestTypeLabel = (type) => (ASSET_REQUEST_TYPES[type] ? t(`assets.requestTypes.${type}`) : type)
  const isSuperAdmin = role === 'SA'
  const companyId = isSuperAdmin ? undefined : Number(user?.company_id || 1)

  const [statusFilter, setStatusFilter] = useState('pending')
  const [requests, setRequests] = useState([])
  const [availableStock, setAvailableStock] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [toast, setToast] = useState(null)

  const [selected, setSelected] = useState(request)
  const [returnedStatus, setReturnedStatus] = useState(request && request.type !== 'replace' ? 'available' : 'repair')

  useBodyScrollLock(Boolean(selected))
  const [returnedCondition, setReturnedCondition] = useState(request?.asset_condition || '')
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
    if (request) {
      // เปิดจากแท็บ "ทั้งหมด": โหลดเฉพาะทรัพย์สินว่างสำหรับเลือกทดแทน
      listAvailableAssets({ company_id: companyId })
        .then((res) => {
          if (cancelled) return
          const stock = res?.data || []
          setAvailableStock(stock)
          setReplacementId(defaultReplacementId(request, stock))
        })
        .catch((err) => {
          if (!cancelled) setActionError(mapAssetError(err))
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    } else {
      Promise.resolve().then(() => {
        if (!cancelled) loadData()
      })
    }
    return () => {
      cancelled = true
    }
  }, [loadData, request, companyId])

  const closeDetail = useCallback(() => {
    setSelected(null)
    onClose?.()
  }, [onClose])

  useEffect(() => {
    if (!selected) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeDetail()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selected, closeDetail])

  function openDetail(req) {
    setActionError(null)
    setComment('')
    setReturnedStatus(req.type === 'replace' ? 'repair' : 'available')
    setReturnedCondition(req.asset_condition || '')
    setReplacementId(defaultReplacementId(req, availableStock))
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
      const message = res?.message || t('assets.approvals.approvedFallback')
      setToast({ type: 'success', message })
      closeDetail()
      if (!request) await loadData()
      onChanged?.(message)
    } catch (err) {
      setActionError(mapAssetError(err))
    } finally {
      setSaving(false)
    }
  }

  async function handleReject() {
    if (!selected) return
    if (!comment.trim()) {
      setActionError({ code: 'VALIDATION_ERROR', message: t('assets.approvals.rejectReasonRequired') })
      return
    }
    setActionError(null)
    setSaving(true)
    try {
      const res = await rejectAssetRequest(selected.id, {
        comment: comment.trim(),
        actorName: user?.name || role,
      })
      const message = res?.message || t('assets.approvals.rejectedFallback')
      setToast({ type: 'success', message })
      closeDetail()
      if (!request) await loadData()
      onChanged?.(message)
    } catch (err) {
      setActionError(mapAssetError(err))
    } finally {
      setSaving(false)
    }
  }

  const columns = useMemo(
    () => [
      {
        key: 'employee',
        label: t('approvals.colEmployee'),
        render: (r) => (
          <div className="person-cell">
            <EmployeeAvatar code={r.employee_code} name={r.employee_name} />
            <div className="att-cell">
              <span className="att-cell__main">{r.employee_name || '-'}</span>
              <InternTag code={r.employee_code} />
              <span className="att-cell__sub">
                {[r.employee_code, r.team_name || t('approvals.noTeam'), r.company_name].filter(Boolean).join(' · ')}
              </span>
            </div>
          </div>
        ),
      },
      {
        key: 'summary',
        label: t('approvals.colSummary'),
        render: (r) => (
          <RequestSummary
            title={requestTypeLabel(r.type)}
            highlight={r.asset_code}
            parts={[r.asset_name, r.asset_condition, r.request_code]}
            lines={[r.reason]}
          />
        ),
      },
      {
        key: 'status',
        label: t('assets.approvals.colStatus'),
        className: 'apr-col-status',
        render: (r) => {
          const st = reqStatus(r.status)
          return (
            <div className="att-cell">
              <span>
                <StatusBadge variant={st.variant} label={st.label} />
              </span>
              {showsApprovalStep(r.approval, r.is_own) && <ApprovalStep approval={r.approval} isOwn={r.is_own} />}
            </div>
          )
        },
      },
      {
        key: 'actions',
        label: t('assets.approvals.colActions'),
        align: 'right',
        render: (r) => (
          <button
            type="button"
            className="btn btn-secondary btn-sm apr-touch-btn"
            onClick={() => openDetail(r)}
          >
            {t('approvals.viewDetails')}
          </button>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [availableStock, t],
  )

  const canDecide = Boolean(selected?.approval?.can_decide)
  const matchingStock = selected ? replacementOptions(selected, availableStock) : []

  const list = (
    <>
      <Toast toast={toast} onClose={() => setToast(null)} />

      <div className="ast-card__head">
        <div>
          <h2 className="ast-card__title">{t('assets.approvals.title')}</h2>
          <p className="ast-muted">
            {t('assets.approvals.sub')}
          </p>
        </div>
      </div>

      {error && <ErrorMessage error={error} showCode onRetry={loadData} />}

      <DataTable
        columns={columns}
        rows={requests}
        rowKey={(r) => r.id}
        loading={loading}
        emptyMessage={t('assets.approvals.empty')}
        mobileStack
        tabletStack
        filters={
          <div className="att-filters apr-panel-filters">
            <SelectDropdown
              className="input-control"
              aria-label={t('assets.approvals.filterAria')}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="pending">{t('assets.reqStatus.pending')}</option>
              <option value="approved">{t('assets.reqStatus.approved')}</option>
              <option value="rejected">{t('assets.reqStatus.rejected')}</option>
              <option value="cancelled">{t('assets.reqStatus.cancelled')}</option>
              <option value="all">{t('assets.approvals.allStatuses')}</option>
            </SelectDropdown>
          </div>
        }
      />
    </>
  )

  const dialog = selected && (
        <div
          className="apr-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t('assets.approvals.detailAria')}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDetail()
          }}
        >
          <div className="apr-modal">
            <div className="apr-modal__head">
              <div>
                <h2 className="att-card__title">
                  {t('assets.approvals.detailTitle', { code: selected.request_code })}
                </h2>
                {/* ผู้ยื่นคำขอแสดงชื่อตัวใหญ่แบบเดียวกับหน้ารายละเอียดใบลา (approvals.css) */}
                <p className="apr-person">
                  <span className="apr-person__name">
                    <EmployeeAvatar code={selected.employee_code} name={selected.employee_name} size="sm" />
                    {selected.employee_name}
                  </span>
                  <span className="apr-person__code">
                    {selected.employee_code}
                    {selected.company_name ? ` · ${selected.company_name}` : ''}
                  </span>
                </p>
                <InternTag code={selected.employee_code} />
              </div>
              <button
                type="button"
                className="dialog-panel__close"
                disabled={saving}
                onClick={closeDetail}
                aria-label={t('common.close')}
                title={t('common.close')}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {actionError && <ErrorMessage error={actionError} showCode />}

            <div className="apr-leave-hero apr-leave-hero--asset">
              <span className="apr-leave-hero__label">{t('assets.approvals.colType')}</span>
              <span className="apr-leave-hero__type">{requestTypeLabel(selected.type)}</span>
            </div>

            <dl className="apr-leave-facts">
              <div className="apr-leave-facts__row">
                <dt>{t(selected.type === 'replace' ? 'assets.approvals.originalAsset' : 'assets.approvals.colAsset')}</dt>
                <dd>
                  <span className="ast-mono">{selected.asset_code}</span> · {selected.asset_name}
                </dd>
              </div>
              <div className="apr-leave-facts__row">
                <dt>{t('assets.approvals.requestStatus')}</dt>
                <dd>
                  <StatusBadge
                    variant={reqStatus(selected.status).variant}
                    label={reqStatus(selected.status).label}
                  />
                </dd>
              </div>
              {showsApprovalStep(selected.approval, selected.is_own) && (
                <div className="apr-leave-facts__row">
                  <dt>{t('approvals.intern.colStep')}</dt>
                  <dd>
                    <ApprovalStep approval={selected.approval} isOwn={selected.is_own} />
                  </dd>
                </div>
              )}
            </dl>

            <section className="apr-leave-section">
              <h3 className="apr-leave-section__title">{t('assets.approvals.employeeReason')}</h3>
              <p className="apr-leave-section__text">{selected.reason || '-'}</p>
            </section>

            {/* สภาพที่รับคืนและทรัพย์สินทดแทนกรอกเฉพาะขั้นสุดท้าย เพราะทรัพย์สินเปลี่ยนเมื่ออนุมัติครบทุกขั้น */}
            {canDecide && selected.approval.is_final && (selected.type === 'return' || selected.type === 'replace') && (
              <div className="ast-form-grid ast-form-grid--2">
                <div className="ast-field">
                  <label htmlFor="ast-ret-status">{t('assets.approvals.returnedStatus')}</label>
                  <SelectDropdown
                    id="ast-ret-status"
                    className="ast-select"
                    value={returnedStatus}
                    onChange={(e) => setReturnedStatus(e.target.value)}
                  >
                    <option value="available">{t('assets.approvals.optAvailable')}</option>
                    <option value="repair">{t('assets.approvals.optRepair')}</option>
                    <option value="retired">{t('assets.approvals.optRetired')}</option>
                  </SelectDropdown>
                </div>
                <div className="ast-field">
                  <label htmlFor="ast-ret-cond">{t('assets.approvals.returnedCondition')}</label>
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
                    <label htmlFor="ast-rep-asset">{t('assets.approvals.replacementLabel')}</label>
                    <SelectDropdown
                      id="ast-rep-asset"
                      className="ast-select"
                      value={replacementId}
                      onChange={(e) => setReplacementId(e.target.value)}
                    >
                      {matchingStock.length === 0 && (
                        <option value="">{t('assets.approvals.noStock')}</option>
                      )}
                      {matchingStock.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.asset_code} — {a.name}
                        </option>
                      ))}
                    </SelectDropdown>
                  </div>
                )}
              </div>
            )}

            {canDecide && (
              <div className="ast-field">
                <label htmlFor="ast-apr-comment">
                  {t('assets.approvals.commentLabel')}
                </label>
                <textarea
                  id="ast-apr-comment"
                  className="ast-textarea"
                  placeholder={t('assets.approvals.commentPlaceholder')}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
              </div>
            )}
            {canDecide && (
              <div className="apr-modal__foot">
                <button
                  type="button"
                  className="btn btn-danger apr-touch-btn"
                  disabled={saving}
                  onClick={handleReject}
                >
                  {t('assets.approvals.rejectBtn')}
                </button>
                <button
                  type="button"
                  className="btn btn-primary apr-touch-btn"
                  disabled={saving || (Boolean(request) && loading)}
                  onClick={handleApprove}
                >
                  {saving ? t('assets.approvals.processing') : t('assets.approvals.approveBtn')}
                </button>
              </div>
            )}
          </div>
        </div>
  )

  if (request) return dialog

  return (
    <section className="ast-card" aria-label={t('assets.approvals.title')}>
      {list}
      {dialog}
    </section>
  )
}
