import { useCallback, useEffect, useMemo, useState } from 'react'
import { internLeavesApi, openAttachment } from '../../api/approvals.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { getLeaveTypeDisplayName } from '../../utils/leaveTypeDisplay.js'
import { ConfirmDialog, DataTable, EmployeeAvatar, ErrorMessage, StatusBadge, Toast } from '../common/index.js'

const STATUS_VARIANTS = { pending: 'neutral', need_reason: 'purple', approved: 'success', rejected: 'danger' }
const ATTACHMENT_BASE = '/v1/approvals/intern-leaves'

/**
 * แผงอนุมัติใบลานักศึกษาฝึกงาน 2 ขั้น (21 ธ.ค. 2569)
 * - Lead: ขั้นที่ 1 เฉพาะทีมที่ตนเป็นหัวหน้า · HR และ Admin: ขั้นที่ 2 บริษัทตน
 * - ปุ่มแสดงตาม can_decide ที่ Backend คำนวณ (Backend ตรวจสิทธิ์ซ้ำทุกครั้งที่กด)
 * onChanged(awaitingCount): เรียกหลังโหลดรายการ ให้หน้าที่ใช้แผงนี้อัปเดตตัวเลขบนเมนู
 */
export default function InternLeaveApprovalsPanel({ onChanged } = {}) {
  const { role } = useAuth()
  const { t, lang } = useLang()
  const isLead = role === 'LEAD'

  const [statusFilter, setStatusFilter] = useState('pending')
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [toast, setToast] = useState('')
  const [action, setAction] = useState(null) // { type: 'approve' | 'reject' | 'askReason', row }
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await internLeavesApi.list({ status: statusFilter })
      setRows(Array.isArray(res?.data) ? res.data : [])
      onChanged?.(res?.meta?.awaiting_me_count ?? 0)
    } catch (err) {
      setError(err)
    } finally {
      setLoading(false)
    }
  }, [statusFilter, onChanged])

  useEffect(() => {
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) load()
    })
    return () => {
      cancelled = true
    }
  }, [load])

  const summaryOf = useCallback(
    (row) => {
      const d = row?.detail || {}
      const name = getLeaveTypeDisplayName({ name: d.leave_type_name, name_en: d.leave_type_name_en }, lang, t)
      const range = d.start_date === d.end_date ? formatDate(d.start_date) : `${formatDate(d.start_date)} – ${formatDate(d.end_date)}`
      const days =
        Number(d.unpaid_days) > 0
          ? t('approvals.daysWithUnpaid', { days: d.total_days, unpaid: d.unpaid_days })
          : t('leave.page.daysUnit', { days: d.total_days })
      return `${name} · ${range} · ${days}`
    },
    [lang, t],
  )

  async function confirmAction(comment) {
    if (!action) return
    const fn = { approve: internLeavesApi.approve, reject: internLeavesApi.reject, askReason: internLeavesApi.askReason }[action.type]
    setSaving(true)
    setError(null)
    try {
      const res = await fn(action.row.id, comment)
      setToast(`${res?.message || ''} · ${action.row.employee?.name || ''}`)
      setAction(null)
      await load()
    } catch (err) {
      setError(err)
      setAction(null)
    } finally {
      setSaving(false)
    }
  }

  const columns = useMemo(
    () => [
      {
        key: 'employee',
        label: t('approvals.colEmployee'),
        render: (row) => (
          <div className="person-cell">
            <EmployeeAvatar employeeId={row.employee?.id} name={row.employee?.name} />
            <div className="att-cell">
              <span className="att-cell__main">{row.employee?.name || '-'}</span>
              <span className="att-cell__sub">
                {[row.employee?.employee_code, row.employee?.team || t('approvals.noTeam'), row.employee?.company].filter(Boolean).join(' · ')}
              </span>
            </div>
          </div>
        ),
      },
      {
        key: 'summary',
        label: t('approvals.colSummary'),
        render: (row) => (
          <div className="att-cell">
            <span className="att-note">{summaryOf(row)}</span>
            {row.detail?.reason && <span className="att-cell__sub">{row.detail.reason}</span>}
            {Array.isArray(row.detail?.attachments) && row.detail.attachments.length > 0 && (
              <span>
                {row.detail.attachments.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className="btn btn-ghost btn-sm att-attachment apr-touch-btn"
                    title={a.name}
                    onClick={() => openAttachment(a.id, ATTACHMENT_BASE).catch((e) => setError(e))}
                  >
                    <span className="att-attachment__name">{a.name}</span>
                  </button>
                ))}
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'step',
        label: t('approvals.intern.colStep'),
        render: (row) => (
          <div className="att-cell">
            {row.is_open ? (
              <StatusBadge
                variant={row.approval_step === 'lead' ? 'warning' : 'info'}
                showDot={false}
                label={row.approval_step === 'lead' ? t('approvals.intern.stepLead') : t('approvals.intern.stepHr')}
              />
            ) : (
              <span>-</span>
            )}
            {row.lead_approver && (
              <span className="att-cell__sub">{t('approvals.intern.leadApprovedBy', { name: row.lead_approver })}</span>
            )}
          </div>
        ),
      },
      {
        key: 'status',
        label: t('approvals.colStatus'),
        render: (row) => (
          <StatusBadge variant={STATUS_VARIANTS[row.status] || 'neutral'} label={t(`approvals.status.${row.status}`)} />
        ),
      },
      {
        key: 'actions',
        label: t('approvals.colAction'),
        align: 'right',
        render: (row) => {
          if (!row.can_decide) {
            if (!row.is_open) return '-'
            return (
              <span className="att-cell__sub">
                {row.employee?.is_own ? t('approvals.ownRequest') : t('approvals.intern.waitingOther')}
              </span>
            )
          }
          const pending = row.status === 'pending'
          return (
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              {pending && (
                <button type="button" className="btn btn-secondary btn-sm apr-touch-btn" onClick={() => setAction({ type: 'askReason', row })}>
                  {t('approvals.askReasonBtn')}
                </button>
              )}
              <button type="button" className="btn btn-danger btn-sm apr-touch-btn" onClick={() => setAction({ type: 'reject', row })}>
                {t('approvals.rejectBtn')}
              </button>
              {pending && (
                <button type="button" className="btn btn-primary btn-sm apr-touch-btn" onClick={() => setAction({ type: 'approve', row })}>
                  {t('approvals.approveBtn')}
                </button>
              )}
            </div>
          )
        },
      },
    ],
    [summaryOf, t],
  )

  const actionConfig = {
    approve: { title: t('approvals.actions.approveTitle'), confirm: t('approvals.actions.approveConfirm'), variant: 'primary', requireReason: false, label: t('approvals.actions.approveLabel') },
    reject: { title: t('approvals.actions.rejectTitle'), confirm: t('approvals.actions.rejectConfirm'), variant: 'danger', requireReason: true, label: t('approvals.actions.rejectLabel') },
    askReason: { title: t('approvals.actions.askReasonTitle'), confirm: t('approvals.actions.askReasonConfirm'), variant: 'primary', requireReason: true, label: t('approvals.actions.askReasonLabel') },
  }
  const current = action ? actionConfig[action.type] : null

  return (
    <section className="att-card" aria-label={t('approvals.intern.title')}>
      <Toast message={toast} onClose={() => setToast('')} />

      <div className="att-card__header">
        <div>
          <h2 className="att-card__title">{t('approvals.intern.title')}</h2>
          <p className="att-card__desc">{isLead ? t('approvals.intern.descLead') : t('approvals.intern.descHr')}</p>
        </div>
        <select
          className="att-select"
          aria-label={t('approvals.intern.filterAria')}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="pending">{t('approvals.intern.pendingMine')}</option>
          <option value="need_reason">{t('approvals.status.need_reason')}</option>
          <option value="approved">{t('approvals.status.approved')}</option>
          <option value="rejected">{t('approvals.status.rejected')}</option>
          <option value="all">{t('approvals.allStatuses')}</option>
        </select>
      </div>

      {error && <ErrorMessage error={error} onRetry={load} showCode />}

      <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} loading={loading} emptyMessage={t('approvals.intern.empty')} />

      <ConfirmDialog
        open={Boolean(action)}
        title={current?.title || ''}
        description={action ? t('approvals.intern.confirmDesc', { name: action.row.employee?.name || '-', summary: summaryOf(action.row) }) : ''}
        confirmLabel={current?.confirm || t('common.confirm')}
        variant={current?.variant || 'primary'}
        showReason
        requireReason={current?.requireReason || false}
        reasonLabel={current?.label || ''}
        loading={saving}
        onConfirm={confirmAction}
        onCancel={() => setAction(null)}
      />
    </section>
  )
}
