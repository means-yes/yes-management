import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { formatDays } from '../../api/leaveQuota.js'
import {
  cancelLeaveRequest,
  LEAVE_CANCEL_ENABLED,
  REPLACEABLE_STATUSES,
  listCompanyHolidays,
  listMyLeaves,
  listTeamLeaves,
  mapLeaveError,
  normalizeLeaveTypeRule,
} from '../../api/leaves.js'
import { listLeaveTypes } from '../../api/settings.js'
import { ConfirmDialog, DataTable, ErrorMessage, StatusBadge, SelectDropdown } from '../../components/common/index.js'
import EditLeaveReasonModal from '../../components/leave/EditLeaveReasonModal.jsx'
import UploadMedicalCertModal from '../../components/leave/UploadMedicalCertModal.jsx'
import LeavePolicyModal from '../../components/leave/LeavePolicyModal.jsx'
import LeaveQuotaCards from '../../components/leave/LeaveQuotaCards.jsx'
import LeaveQuotaTable from '../../components/leave/LeaveQuotaTable.jsx'
import LeaveRequestForm from '../../components/leave/LeaveRequestForm.jsx'
import TeamLeaveCalendar from '../../components/leave/TeamLeaveCalendar.jsx'
import { useLang } from '../../contexts/languageContextValue.js'
import useScrollToHash from '../../hooks/useScrollToHash.js'
import { formatDate } from '../attendanceFormat.js'
import '../../components/leave/leave-quota.css'

const STATUS_VARIANTS = {
  pending: 'warning',
  need_reason: 'info',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
}

/**
 * ป้ายช่วงเวลาที่ลา · ใบเต็มวันที่คร่อมหลายวันแสดงเป็น "หลายวัน" · รายชั่วโมงแสดงเวลา (11 ธ.ค. 2569)
 * ชื่อช่วงเวลาอ่านจาก i18n leave.period.<period>
 */
function periodLabel(row, t) {
  if (row.period === 'hourly' && row.start_time && row.end_time) {
    return t('leave.page.hourlyPeriod', { start: row.start_time, end: row.end_time, hours: formatDays(row.hours) })
  }
  const key = row.period === 'full' && row.end_date && row.end_date !== row.start_date ? 'multi' : row.period
  const text = t(`leave.period.${key}`)
  return text !== `leave.period.${key}` ? text : row.period
}

export default function LeavePage() {
  const { t } = useLang()
  const outletCtx = useOutletContext()
  const updateNavBadge = outletCtx?.updateNavBadge
  const yearFilterId = useId()
  const statusFilterId = useId()

  const [policyOpen, setPolicyOpen] = useState(false)
  const [showQuotaTable, setShowQuotaTable] = useState(true)
  const [quotaRefreshKey, setQuotaRefreshKey] = useState(0)

  const [quotaPayload, setQuotaPayload] = useState(null)
  const [leaveTypes, setLeaveTypes] = useState([])
  const [holidays, setHolidays] = useState([])
  const [teamLeaves, setTeamLeaves] = useState([])

  const [myLeaves, setMyLeaves] = useState([])
  const [leavesMeta, setLeavesMeta] = useState({
    reason_edit_limit: 1,
    server_date: null,
    current_year: null,
    available_years: [],
  })
  const [leavesLoading, setLeavesLoading] = useState(true)
  const [leavesError, setLeavesError] = useState(null)
  const [leavesReloadTick, setLeavesReloadTick] = useState(0)

  const [filterYear, setFilterYear] = useState('')
  const [filterStatus, setFilterStatus] = useState('')

  const [formKey, setFormKey] = useState(0)
  const [formDraft, setFormDraft] = useState(null)

  const [editingLeave, setEditingLeave] = useState(null)
  const [attachingLeave, setAttachingLeave] = useState(null)
  const [cancellingLeave, setCancellingLeave] = useState(null)
  const [cancelLoading, setCancelLoading] = useState(false)
  const [actionBanner, setActionBanner] = useState('')
  const [actionError, setActionError] = useState(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      listLeaveTypes(),
      listCompanyHolidays(),
      listTeamLeaves(),
      listMyLeaves({}).catch(() => null),
    ])
      .then(([typesRes, holidaysRes, teamRes, allMyRes]) => {
        if (cancelled) return
        const normalizedTypes = (Array.isArray(typesRes?.data) ? typesRes.data : [])
          .map(normalizeLeaveTypeRule)
          .filter(Boolean)
        setLeaveTypes(normalizedTypes)
        setHolidays(Array.isArray(holidaysRes?.data) ? holidaysRes.data : [])
        setTeamLeaves(Array.isArray(teamRes?.data) ? teamRes.data : [])
        if (allMyRes) {
          const allRows = Array.isArray(allMyRes?.data) ? allMyRes.data : []
          const actionCount = allRows.filter(
            (r) => r.status === 'pending' || r.status === 'need_reason',
          ).length
          updateNavBadge?.('/leave', actionCount)
        }
      })
      .catch(() => {
        // Keep existing state on auxiliary fetch failure
      })
    return () => {
      cancelled = true
    }
  }, [leavesReloadTick, updateNavBadge])

  useEffect(() => {
    let cancelled = false
    listMyLeaves({ year: filterYear, status: filterStatus })
      .then((res) => {
        if (cancelled) return
        const rows = Array.isArray(res?.data) ? res.data : []
        setMyLeaves(rows)
        if (res?.meta) {
          setLeavesMeta((prev) => ({ ...prev, ...res.meta }))
        }
        setLeavesError(null)
      })
      .catch((err) => {
        if (cancelled) return
        setLeavesError(mapLeaveError(err))
      })
      .finally(() => {
        if (!cancelled) setLeavesLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [filterYear, filterStatus, leavesReloadTick])

  useScrollToHash(Boolean(quotaPayload) && leaveTypes.length > 0 && !leavesLoading)

  const handleQuotaDataLoaded = useCallback((payload) => {
    setQuotaPayload(payload)
  }, [])

  function handleFormSubmitted() {
    setLeavesLoading(true)
    setLeavesReloadTick((tick) => tick + 1)
    setQuotaRefreshKey((k) => k + 1)
  }

  function handleSelectCalendarDate(isoDate) {
    setFormDraft({
      start_date: isoDate,
      end_date: isoDate,
      period: 'full',
    })
    setFormKey((k) => k + 1)
  }

  const handlePrefillFullDay = useCallback(
    (row) => {
      const replaces = REPLACEABLE_STATUSES.includes(row.status)
      setFormDraft({
        leave_type_id: row.leave_type_id,
        period: 'full',
        start_date: row.start_date,
        end_date: row.start_date,
        reason: row.reason || '',
        ...(replaces
          ? {
              replaces_leave_id: row.id,
              original_period: row.period,
              replace_credit: row.status === 'approved' ? Number(row.total_days || 0) : 0,
            }
          : {}),
      })
      setFormKey((k) => k + 1)
      setActionBanner(
        replaces ? t('leave.page.prefillReplaceBanner') : t('leave.page.prefillNewBanner'),
      )
    },
    [t],
  )

  function handleReasonSaved(_updated, message) {
    setEditingLeave(null)
    setActionBanner(message || t('leave.page.reasonSavedFallback'))
    setLeavesLoading(true)
    setLeavesReloadTick((tick) => tick + 1)
  }

  function handleMedCertUploaded(_updated, message) {
    setAttachingLeave(null)
    setActionBanner(message || t('leave.medCertModal.savedFallback'))
    setLeavesLoading(true)
    setLeavesReloadTick((tick) => tick + 1)
  }

  async function handleConfirmCancel() {
    if (!cancellingLeave) return
    setCancelLoading(true)
    setActionError(null)
    try {
      const res = await cancelLeaveRequest(cancellingLeave.id)
      setCancellingLeave(null)
      setActionBanner(res?.message || t('leave.page.cancelSuccessFallback'))
      setLeavesLoading(true)
      setLeavesReloadTick((tick) => tick + 1)
      setQuotaRefreshKey((k) => k + 1)
    } catch (err) {
      setActionError(mapLeaveError(err))
      setCancellingLeave(null)
    } finally {
      setCancelLoading(false)
    }
  }

  const reasonEditLimit = Number(leavesMeta.reason_edit_limit ?? 1)
  const quotas = quotaPayload?.quotas || []
  const isProbation = Boolean(quotaPayload?.is_probation)

  const leaveColumns = useMemo(
    () => [
      {
        key: 'leave_type_name',
        label: t('leave.page.colType'),
        render: (row) => {
          const origPeriodText = row.original_period ? t(`leave.period.${row.original_period}`) : ''
          return (
            <div className="lq-type-cell">
              <span className="lq-type-cell__name">{row.leave_type_name}</span>
              <span className="lq-sub-note">
                {periodLabel(row, t)}
                {row.original_period &&
                  t('leave.page.changedFrom', {
                    period:
                      origPeriodText !== `leave.period.${row.original_period}`
                        ? origPeriodText
                        : row.original_period,
                  })}
              </span>
            </div>
          )
        },
      },
      {
        key: 'dates',
        label: t('leave.page.colDates'),
        render: (row) => (
          <span className="lq-num">
            {formatDate(row.start_date)}
            {row.end_date && row.end_date !== row.start_date ? ` – ${formatDate(row.end_date)}` : ''}
          </span>
        ),
      },
      {
        key: 'total_days',
        label: t('leave.page.colDays'),
        align: 'right',
        render: (row) => (
          <div>
            <span className="lq-num">
              {t('leave.page.daysUnit', { days: formatDays(row.total_days) })}
            </span>
            {Number(row.unpaid_days) > 0 && (
              <span className="lq-sub-note">
                {t('leave.page.unpaidDaysNote', { days: formatDays(row.unpaid_days) })}
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'reason',
        label: t('leave.page.colReason'),
        render: (row) => (
          <div>
            <span>{row.reason || '-'}</span>
            {row.period_change_reason && (
              <span className="lq-sub-note">
                {t('leave.page.periodChangeReasonPrefix')}
                {row.period_change_reason}
              </span>
            )}
            {row.ceo_comment && (
              <span className="lq-ceo-comment-note">
                {t('leave.page.ceoCommentPrefix')}
                {row.ceo_comment}
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'status',
        label: t('leave.page.colStatus'),
        render: (row) => {
          const variant = STATUS_VARIANTS[row.status] || 'neutral'
          const labelKey = `leave.status.${row.status}`
          const label = t(labelKey)
          return <StatusBadge variant={variant} label={label !== labelKey ? label : row.status} />
        },
      },
      {
        key: 'actions',
        label: t('leave.page.colAction'),
        align: 'right',
        render: (row) => {
          const canEditReason =
            row.status === 'need_reason' && Number(row.edit_count || 0) < reasonEditLimit
          const hasAttachment = Boolean(
            row.has_attachment || (Array.isArray(row.attachments) && row.attachments.length > 0),
          )
          const leaveTypeRule = leaveTypes.find((lt) => Number(lt.id) === Number(row.leave_type_id))
          const isSickLeave =
            /ป่วย|sick/i.test(String(row.leave_type_name || '')) ||
            Number(leaveTypeRule?.cert_required_days || 0) > 0
          const canAttachMedCert =
            isSickLeave &&
            !hasAttachment &&
            !['cancelled', 'rejected'].includes(row.status)
          const canCancel =
            LEAVE_CANCEL_ENABLED && (row.status === 'pending' || row.status === 'need_reason')
          const canRequestFullDay =
            row.period !== 'full' &&
            (row.status === 'rejected' || REPLACEABLE_STATUSES.includes(row.status))

          if (!canEditReason && !canAttachMedCert && !canCancel && !canRequestFullDay) {
            return <span className="lq-sub-note">-</span>
          }

          return (
            <div className="lq-row-actions">
              {canEditReason && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm lq-action-btn"
                  onClick={() => setEditingLeave(row)}
                >
                  {t('leave.page.editReasonBtn')}
                </button>
              )}
              {canAttachMedCert && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm lq-action-btn"
                  onClick={() => setAttachingLeave(row)}
                >
                  {t('leave.page.attachMedCertBtn')}
                </button>
              )}
              {canRequestFullDay && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm lq-action-btn"
                  onClick={() => handlePrefillFullDay(row)}
                >
                  {t('leave.page.requestFullDayBtn')}
                </button>
              )}
              {canCancel && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm lq-action-btn"
                  onClick={() => setCancellingLeave(row)}
                >
                  {t('leave.page.cancelBtn')}
                </button>
              )}
            </div>
          )
        },
      },
    ],
    [reasonEditLimit, handlePrefillFullDay, leaveTypes, t],
  )

  return (
    <div className="page-stack">
      <div className="lq-page-head">
        <div className="lq-toolbar__controls">
          <button
            type="button"
            className="btn btn-secondary lq-touch-btn"
            onClick={() => setShowQuotaTable((v) => !v)}
          >
            {showQuotaTable ? t('leave.page.hideQuotaTable') : t('leave.page.showQuotaTable')}
          </button>
          <button
            type="button"
            className="btn btn-secondary lq-touch-btn"
            onClick={() => setPolicyOpen(true)}
          >
            {t('leave.page.viewPolicy')}
          </button>
        </div>
      </div>

      <LeaveQuotaCards quotas={quotas} myLeaves={myLeaves} loading={!quotaPayload} />

      {showQuotaTable && (
        <section className="card card-stack" aria-label={t('leaveQuota.titleDefault')}>
          <LeaveQuotaTable
            mode="self"
            refreshKey={quotaRefreshKey}
            onDataLoaded={handleQuotaDataLoaded}
          />
        </section>
      )}

      <LeaveRequestForm
        key={formKey}
        leaveTypes={leaveTypes}
        quotas={quotas}
        holidays={holidays}
        teamLeaves={teamLeaves}
        isProbation={isProbation}
        quotaYear={quotaPayload?.year ?? null}
        timeRules={leavesMeta.leave_time_rules ?? null}
        initialValues={formDraft}
        onSubmitted={handleFormSubmitted}
      />

      {leavesMeta.server_date && (
        <TeamLeaveCalendar
          key={leavesMeta.server_date}
          serverDate={leavesMeta.server_date}
          myLeaves={myLeaves}
          teamLeaves={teamLeaves}
          holidays={holidays}
          onSelectDate={handleSelectCalendarDate}
        />
      )}

      <section id="leave-history" className="card card-stack" aria-label={t('leave.page.historyTitle')}>
        <div className="lq-toolbar">
          <div className="lq-toolbar__title-group">
            <h3 className="lq-toolbar__title">{t('leave.page.historyTitle')}</h3>
            {!leavesLoading && !leavesError && (
              <StatusBadge
                variant="neutral"
                label={t('leave.page.itemCount', { count: myLeaves.length })}
                showDot={false}
              />
            )}
          </div>

          <div className="lq-filter-row">
            <label htmlFor={yearFilterId} className="sr-only">
              {t('leave.page.filterYearAria')}
            </label>
            <SelectDropdown
              id={yearFilterId}
              className="input-control lq-touch-input"
              aria-label={t('leave.page.filterYearAria')}
              value={filterYear}
              onChange={(e) => {
                setLeavesLoading(true)
                setFilterYear(e.target.value)
              }}
            >
              <option value="">{t('leave.page.allYears')}</option>
              {(leavesMeta.available_years || []).map((yr) => (
                <option key={yr} value={String(yr)}>
                  {t('leave.page.yearOption', { year: yr })}
                </option>
              ))}
            </SelectDropdown>

            <label htmlFor={statusFilterId} className="sr-only">
              {t('leave.page.filterStatusAria')}
            </label>
            <SelectDropdown
              id={statusFilterId}
              className="input-control lq-touch-input"
              aria-label={t('leave.page.filterStatusAria')}
              value={filterStatus}
              onChange={(e) => {
                setLeavesLoading(true)
                setFilterStatus(e.target.value)
              }}
            >
              <option value="">{t('leave.page.allStatuses')}</option>
              <option value="pending">{t('leave.status.pending')}</option>
              <option value="need_reason">{t('leave.status.need_reason')}</option>
              <option value="approved">{t('leave.status.approved')}</option>
              <option value="rejected">{t('leave.status.rejected')}</option>
              {LEAVE_CANCEL_ENABLED && (
                <option value="cancelled">{t('leave.status.cancelled')}</option>
              )}
            </SelectDropdown>
          </div>
        </div>

        {actionBanner && (
          <div className="lq-banner lq-banner--success" role="status">
            <span>{actionBanner}</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setActionBanner('')}
            >
              {t('common.close')}
            </button>
          </div>
        )}

        {actionError && (
          <ErrorMessage
            title={t('leave.page.actionErrorTitle')}
            error={actionError}
            showCode
            onDismiss={() => setActionError(null)}
          />
        )}

        {leavesError ? (
          <ErrorMessage
            title={t('leave.page.loadErrorTitle')}
            error={leavesError}
            showCode
            onRetry={() => {
              setLeavesLoading(true)
              setLeavesReloadTick((tick) => tick + 1)
            }}
          />
        ) : (
          <DataTable
            columns={leaveColumns}
            rows={myLeaves}
            rowKey="id"
            loading={leavesLoading}
            emptyMessage={t('leave.page.emptyHistory')}
            mobileStack
          />
        )}
      </section>

      <LeavePolicyModal open={policyOpen} onClose={() => setPolicyOpen(false)} />

      <EditLeaveReasonModal
        open={Boolean(editingLeave)}
        leave={editingLeave}
        reasonEditLimit={reasonEditLimit}
        onClose={() => setEditingLeave(null)}
        onSaved={handleReasonSaved}
      />

      <UploadMedicalCertModal
        open={Boolean(attachingLeave)}
        leave={attachingLeave}
        onClose={() => setAttachingLeave(null)}
        onUploaded={handleMedCertUploaded}
      />

      <ConfirmDialog
        open={Boolean(cancellingLeave)}
        title={t('leave.page.cancelDialogTitle')}
        description={
          cancellingLeave
            ? t('leave.page.cancelDialogDesc', {
                type: cancellingLeave.leave_type_name,
                date: formatDate(cancellingLeave.start_date),
              })
            : ''
        }
        confirmLabel={t('leave.page.cancelConfirm')}
        cancelLabel={t('leave.page.cancelKeep')}
        variant="danger"
        loading={cancelLoading}
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancellingLeave(null)}
      />
    </div>
  )
}
