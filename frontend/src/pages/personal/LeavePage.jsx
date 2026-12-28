import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLocation, useOutletContext } from 'react-router-dom'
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
import { ConfirmDialog, DataTable, ErrorMessage, StatusBadge, SelectDropdown, Toast } from '../../components/common/index.js'
import EditLeaveRequestModal from '../../components/leave/EditLeaveRequestModal.jsx'
import LeaveDetailModal from '../../components/leave/LeaveDetailModal.jsx'
import LeavePolicyModal from '../../components/leave/LeavePolicyModal.jsx'
import LeaveQuotaCards from '../../components/leave/LeaveQuotaCards.jsx'
import LeaveQuotaTable from '../../components/leave/LeaveQuotaTable.jsx'
import LeaveRequestForm from '../../components/leave/LeaveRequestForm.jsx'
import TeamLeaveCalendar from '../../components/leave/TeamLeaveCalendar.jsx'
import {
  leaveDateRange,
  leavePeriodText,
  leaveStatusLabel,
  leaveStatusVariant,
} from '../../components/leave/leaveDisplay.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useScrollToHash from '../../hooks/useScrollToHash.js'
import { formatDate } from '../attendanceFormat.js'
import '../../components/leave/leave-quota.css'

/** ค่าเริ่มต้นของฟอร์มเมื่อเลือกวันจากปฏิทินการลา: ลาเต็มวัน 1 วัน */
const draftOfDate = (isoDate) => ({ start_date: isoDate, end_date: isoDate, period: 'full' })

export default function LeavePage() {
  const { t } = useLang()
  const location = useLocation()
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
  // HR ขึ้นไปได้ใบลาทั้งบริษัทสำหรับปฏิทิน แต่การเตือนลาซ้อนในฟอร์มใช้เฉพาะคนในทีม (25 ธ.ค. 2569)
  const teammateLeaves = useMemo(() => teamLeaves.filter((leave) => leave.is_teammate !== false), [teamLeaves])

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
  // วันที่เลือกจากปฏิทินในหน้าแรกส่งมาทาง location.state (28 ธ.ค. 2569)
  const [formDraft, setFormDraft] = useState(() =>
    location.state?.leaveDate ? draftOfDate(location.state.leaveDate) : null,
  )
  const formSectionRef = useRef(null)
  const [dateSelectTick, setDateSelectTick] = useState(0)

  const [viewingLeave, setViewingLeave] = useState(null)
  const [editingRequest, setEditingRequest] = useState(null)
  const [cancellingLeave, setCancellingLeave] = useState(null)
  const [cancelLoading, setCancelLoading] = useState(false)
  // ผลการทำรายการทุกอย่างในหน้านี้แจ้งด้วย pop up เดียวกัน (ผู้ใช้สั่ง 25 ธ.ค. 2569)
  const [notice, setNotice] = useState(null) // { message, variant }
  const closeNotice = useCallback(() => setNotice(null), [])
  const showError = useCallback(
    (err) => setNotice({ message: err?.message || t('common.unexpectedError'), variant: 'danger' }),
    [t],
  )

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
    setFormDraft(draftOfDate(isoDate))
    setFormKey((k) => k + 1)
    setDateSelectTick((tick) => tick + 1)
  }

  // ฟอร์มอยู่เหนือปฏิทิน จึงเลื่อนไปให้เห็นวันที่ที่เติม · ทำใน effect เพื่อให้หน้าต่างรายชื่อปิดและปลดล็อกการเลื่อนก่อน
  useEffect(() => {
    if (dateSelectTick > 0) formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [dateSelectTick])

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
      setNotice({
        message: replaces ? t('leave.page.prefillReplaceBanner') : t('leave.page.prefillNewBanner'),
        variant: 'info',
      })
    },
    [t],
  )

  function reloadLeaves() {
    setLeavesLoading(true)
    setLeavesReloadTick((tick) => tick + 1)
  }

  function handleLeaveSaved(message) {
    setEditingRequest(null)
    setNotice({ message, variant: 'success' })
    reloadLeaves()
  }

  // 409 = สถานะใบลาเปลี่ยนไปแล้ว ข้อมูลบนหน้าจอจึงเก่า ต้องปิดหน้าต่างและโหลดรายการใหม่
  function handleActionError(mapped) {
    showError(mapped)
    if (mapped.status === 409) {
      setEditingRequest(null)
      reloadLeaves()
    }
  }

  async function handleConfirmCancel() {
    if (!cancellingLeave) return
    setCancelLoading(true)
    try {
      const res = await cancelLeaveRequest(cancellingLeave.id)
      setCancellingLeave(null)
      setNotice({ message: res?.message || t('leave.page.cancelSuccessFallback'), variant: 'success' })
      reloadLeaves()
      setQuotaRefreshKey((k) => k + 1)
    } catch (err) {
      handleActionError(mapLeaveError(err))
      setCancellingLeave(null)
    } finally {
      setCancelLoading(false)
    }
  }

  const reasonEditLimit = Number(leavesMeta.reason_edit_limit ?? 1)
  const quotas = quotaPayload?.quotas || []
  const isProbation = Boolean(quotaPayload?.is_probation)

  // ผู้อนุมัติขอเหตุผลเพิ่ม และยังเหลือสิทธิ์ตอบ
  const needsReason = useCallback(
    (row) => row.status === 'need_reason' && Number(row.edit_count || 0) < reasonEditLimit,
    [reasonEditLimit],
  )
  // ปุ่มแก้ไขปุ่มเดียวใช้ทั้งแก้เหตุผลและแนบไฟล์ อยู่ในหน้าต่างรายละเอียด
  // ในตารางแสดงเฉพาะใบที่ถูกขอเหตุผลเพิ่ม (ผู้ใช้สั่ง 25 ธ.ค. 2569)
  const canOpenEdit = (row) => Boolean(row.can_edit || row.can_attach || needsReason(row))

  const leaveColumns = useMemo(
    () => [
      {
        // คอลัมน์เดิม ใช้เฉพาะรูปแบบตัวอักษรของหน้ารออนุมัติ (ผู้ใช้สั่ง 25 ธ.ค. 2569)
        key: 'leave_type_name',
        label: t('leave.page.colType'),
        render: (row) => (
          <div className="apr-summary">
            <span className="apr-summary__main">{row.leave_type_name}</span>
            <span className="att-note">{leavePeriodText(row, t)}</span>
          </div>
        ),
      },
      {
        key: 'dates',
        label: t('leave.page.colDates'),
        render: (row) => <strong className="apr-summary__date lq-num">{leaveDateRange(row)}</strong>,
      },
      {
        key: 'total_days',
        label: t('leave.page.colDays'),
        align: 'right',
        render: (row) => (
          <div>
            <span className="lq-num">{t('leave.page.daysUnit', { days: formatDays(row.total_days) })}</span>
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
        render: (row) => (
          <StatusBadge variant={leaveStatusVariant(row.status)} label={leaveStatusLabel(row.status, t)} />
        ),
      },
      {
        key: 'actions',
        label: t('leave.page.colAction'),
        align: 'right',
        render: (row) => {
          const canRequestFullDay =
            row.period !== 'full' &&
            (row.status === 'rejected' || REPLACEABLE_STATUSES.includes(row.status))

          return (
            <div className="lq-row-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm lq-action-btn"
                onClick={() => setViewingLeave(row)}
              >
                {t('leave.page.viewDetailsBtn')}
              </button>
              {needsReason(row) && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm lq-action-btn"
                  onClick={() => setEditingRequest(row)}
                >
                  {t('requestEdit.editBtn')}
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
            </div>
          )
        },
      },
    ],
    [handlePrefillFullDay, needsReason, t],
  )

  return (
    <div className="page-stack">
      <Toast message={notice?.message} variant={notice?.variant} onClose={closeNotice} />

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

      <div id="leave-request" ref={formSectionRef}>
        <LeaveRequestForm
          key={formKey}
          leaveTypes={leaveTypes}
          quotas={quotas}
          holidays={holidays}
          teamLeaves={teammateLeaves}
          isProbation={isProbation}
          quotaYear={quotaPayload?.year ?? null}
          timeRules={leavesMeta.leave_time_rules ?? null}
          initialValues={formDraft}
          onSubmitted={handleFormSubmitted}
          onError={showError}
        />
      </div>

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

      {/* ปิดหน้าต่างรายละเอียดก่อนเปิดฟอร์มแก้ไข เพื่อไม่ให้ Escape ปิดทั้งสองหน้าต่างพร้อมกัน */}
      <LeaveDetailModal
        leave={viewingLeave}
        canEdit={Boolean(viewingLeave) && canOpenEdit(viewingLeave)}
        canCancel={LEAVE_CANCEL_ENABLED && ['pending', 'need_reason'].includes(viewingLeave?.status)}
        onCancel={(row) => {
          setViewingLeave(null)
          setCancellingLeave(row)
        }}
        onClose={() => setViewingLeave(null)}
        onEdit={(row) => {
          setViewingLeave(null)
          setEditingRequest(row)
        }}
        onError={showError}
      />

      {editingRequest && (
        <EditLeaveRequestModal
          key={editingRequest.id}
          leave={editingRequest}
          needsReason={needsReason(editingRequest)}
          remainingEdits={Math.max(0, reasonEditLimit - Number(editingRequest.edit_count || 0))}
          onClose={(changed) => {
            setEditingRequest(null)
            if (changed) reloadLeaves()
          }}
          onSaved={handleLeaveSaved}
          onError={handleActionError}
        />
      )}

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
