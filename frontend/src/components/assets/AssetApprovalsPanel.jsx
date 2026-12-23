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
import { DataTable, EmployeeAvatar, ErrorMessage, StatusBadge } from '../common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { Toast } from '../../pages/attendanceShared.jsx'
import '../../pages/admin/assets.css'
// รูปแบบหน้ารายละเอียดคำขอ (กล่องประเภทคำขอ ตารางข้อมูล ชื่อผู้ยื่น) ใช้ร่วมกับหน้าอนุมัติใบลา
import '../../pages/admin/approvals.css'

// ชื่อสถานะอ่านจาก i18n assets.reqStatus.<status>
const REQ_STATUS_VARIANTS = { pending: 'neutral', approved: 'success', rejected: 'danger', cancelled: 'neutral' }

/** onChanged: เรียกหลังอนุมัติหรือปฏิเสธสำเร็จ ให้หน้าที่ใช้แผงนี้อัปเดตจำนวนคำขอค้าง */
export default function AssetApprovalsPanel({ onChanged } = {}) {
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
      setToast({ type: 'success', message: res?.message || t('assets.approvals.approvedFallback') })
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
      setToast({ type: 'success', message: res?.message || t('assets.approvals.rejectedFallback') })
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
        label: t('assets.approvals.colCode'),
        render: (r) => (
          <div className="person-cell">
            <EmployeeAvatar code={r.employee_code} name={r.employee_name} />
            <div>
              <strong className="ast-mono">{r.request_code}</strong> · <strong>{r.employee_name}</strong>
              <div className="ast-muted">
                {r.employee_code} · {r.team_name} · {r.company_name}
              </div>
            </div>
          </div>
        ),
      },
      {
        key: 'type',
        label: t('assets.approvals.colType'),
        render: (r) => (
          <StatusBadge
            variant={r.type === 'borrow' ? 'info' : r.type === 'replace' ? 'warning' : 'neutral'}
            showDot={false}
            label={requestTypeLabel(r.type)}
          />
        ),
      },
      {
        key: 'asset',
        label: t('assets.approvals.colAsset'),
        render: (r) => (
          <div>
            <strong className="ast-mono">{r.asset_code}</strong> · {r.asset_name}
            <div className="ast-muted">{r.asset_condition}</div>
          </div>
        ),
      },
      {
        key: 'reason',
        label: t('assets.approvals.colReason'),
        render: (r) => r.reason,
      },
      {
        key: 'status',
        label: t('assets.approvals.colStatus'),
        render: (r) => {
          const st = reqStatus(r.status)
          return <StatusBadge variant={st.variant} label={st.label} />
        },
      },
      {
        key: 'actions',
        label: t('assets.approvals.colActions'),
        align: 'right',
        render: (r) => (
          <button
            type="button"
            className="ast-btn ast-btn--secondary"
            onClick={() => openDetail(r)}
          >
            {t('assets.approvals.viewDetail')}
          </button>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [availableStock, t],
  )

  const matchingStock = selected
    ? availableStock.filter((a) => a.company_id === selected.company_id)
    : []

  return (
    <section className="ast-card" aria-label={t('assets.approvals.title')}>
      <Toast toast={toast} onClose={() => setToast(null)} />

      <div className="ast-card__head">
        <div>
          <h2 className="ast-card__title">{t('assets.approvals.title')}</h2>
          <p className="ast-muted">
            {t('assets.approvals.sub')}
          </p>
        </div>
        <SelectDropdown
          className="ast-select"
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

      {error && <ErrorMessage error={error} showCode onRetry={loadData} />}

      <DataTable
        columns={columns}
        rows={requests}
        rowKey={(r) => r.id}
        loading={loading}
        emptyMessage={t('assets.approvals.empty')}
      />

      {selected && (
        <div
          className="ast-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t('assets.approvals.detailAria')}
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelected(null)
          }}
        >
          <div className="ast-modal">
            <div className="ast-modal__head">
              <div>
                <h2 className="ast-card__title">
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
              </div>
            </div>

            {actionError && <ErrorMessage error={actionError} showCode />}

            <div className="apr-leave-hero apr-leave-hero--asset">
              <span className="apr-leave-hero__label">{t('assets.approvals.colType')}</span>
              <span className="apr-leave-hero__type">{requestTypeLabel(selected.type)}</span>
            </div>

            <dl className="apr-leave-facts">
              <div className="apr-leave-facts__row">
                <dt>{t('assets.approvals.originalAsset')}</dt>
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
            </dl>

            <section className="apr-leave-section">
              <h3 className="apr-leave-section__title">{t('assets.approvals.employeeReason')}</h3>
              <p className="apr-leave-section__text">{selected.reason || '-'}</p>
            </section>

            {selected.status === 'pending' && (selected.type === 'return' || selected.type === 'replace') && (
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

            {selected.status === 'pending' && (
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
            <div className="ast-form-foot">
              <button
                type="button"
                className="ast-btn ast-btn--secondary"
                disabled={saving}
                onClick={() => setSelected(null)}
              >
                {t('common.cancel')}
              </button>
              {selected.status === 'pending' && (
                <>
                  <button
                    type="button"
                    className="ast-btn ast-btn--secondary"
                    disabled={saving}
                    onClick={handleReject}
                  >
                    {t('assets.approvals.rejectBtn')}
                  </button>
                  <button
                    type="button"
                    className="ast-btn ast-btn--primary"
                    disabled={saving}
                    onClick={handleApprove}
                  >
                    {saving ? t('assets.approvals.processing') : t('assets.approvals.approveBtn')}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
