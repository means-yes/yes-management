import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { listAdminAttendance, resetAllAttendances, toMappedError } from '../../api/attendance.js'
import { listCompanies, listTeams } from '../../api/organization.js'
import LateExemptionModal from '../../components/attendance/LateExemptionModal.jsx'
import {
  ConfirmDialog,
  DataTable,
  DateInput,
  ErrorMessage,
  StatusBadge,
  Toast,
  SelectDropdown,
} from '../../components/common/index.js'
import { ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useAutoRefresh from '../../hooks/useAutoRefresh.js'
import { formatDate } from '../attendanceFormat.js'
import './attendance.css'

const STATUS_VARIANTS = {
  on_time: 'success',
  late: 'warning',
  absent_half_morning: 'danger',
  absent: 'danger',
  exempted: 'info',
  on_leave: 'info',
  not_checked_in: 'neutral',
}

export default function AdminAttendancePage() {
  const { user, role } = useAuth()
  const { t } = useLang()
  const outletCtx = useOutletContext()
  const setHeaderActions = outletCtx?.setHeaderActions
  const isSuperAdmin = role === ROLES.SA
  const canManageExemption = [ROLES.SA, ROLES.ADMIN, ROLES.HR].includes(role)

  const searchId = useId()
  const companyId = useId()
  const teamId = useId()
  const statusId = useId()
  const dateFromId = useId()
  const dateToId = useId()

  const [companies, setCompanies] = useState([])
  const [teams, setTeams] = useState([])

  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [selectedCompany, setSelectedCompany] = useState('')
  const [selectedTeam, setSelectedTeam] = useState('')
  const [selectedStatus, setSelectedStatus] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const [rows, setRows] = useState([])
  const [kpi, setKpi] = useState({
    on_time: 0,
    late: 0,
    absent_or_half: 0,
    leave_or_exempted: 0,
  })
  const [rules, setRules] = useState(null)
  const [meta, setMeta] = useState({ current_page: 1, last_page: 1, total: 0 })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)

  const [exemptModal, setExemptModal] = useState({
    open: false,
    record: null,
    key: 0,
  })
  const [successBanner, setSuccessBanner] = useState('')
  const [showResetConfirm, setShowResetConfirm] = useState(false)
  const [resetting, setResetting] = useState(false)

  useEffect(() => {
    if (!setHeaderActions || !isSuperAdmin) return undefined
    setHeaderActions(
      <button
        type="button"
        className="btn btn-danger-outline btn-sm"
        disabled={resetting}
        onClick={() => setShowResetConfirm(true)}
      >
        {t('adminAttendance.resetAllBtn')}
      </button>,
    )
    return () => setHeaderActions(null)
  }, [setHeaderActions, isSuperAdmin, resetting, t])

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(q.trim())
    }, 300)
    return () => clearTimeout(timer)
  }, [q])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const [compRes, teamRes] = await Promise.all([
          isSuperAdmin
            ? listCompanies().catch(() => ({ data: [] }))
            : Promise.resolve({ data: [] }),
          listTeams().catch(() => ({ data: [] })),
        ])
        if (!cancelled) {
          setCompanies(compRes?.data || [])
          setTeams(teamRes?.data || [])
        }
      } catch {
        // Keep empty options on failure
      }
    })()
    return () => {
      cancelled = true
    }
  }, [isSuperAdmin])

  const loadAttendance = useCallback(
    async (page = 1, { silent = false } = {}) => {
      // silent: โหลดเบื้องหลัง (useAutoRefresh) ไม่แสดงสถานะกำลังโหลด และไม่ล้าง error เดิม
      if (!silent) {
        setLoading(true)
        setLoadError(null)
      }
      try {
        const res = await listAdminAttendance({
          q: debouncedQ,
          company_id: isSuperAdmin ? selectedCompany : '',
          team_id: selectedTeam,
          status: selectedStatus,
          date_from: dateFrom,
          date_to: dateTo,
          page,
          per_page: 20,
          actorRole: role,
          actorCompanyId: user?.company_id ?? null,
        })
        setRows(res?.data || [])
        if (res?.meta?.kpi) setKpi(res.meta.kpi)
        if (res?.meta?.rules) setRules(res.meta.rules)
        setMeta({
          current_page: res?.meta?.current_page || 1,
          last_page: res?.meta?.last_page || 1,
          total: res?.meta?.total || 0,
        })
        if (silent) setLoadError(null)
      } catch (err) {
        if (!silent) setLoadError(toMappedError(err))
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [
      debouncedQ,
      isSuperAdmin,
      selectedCompany,
      selectedTeam,
      selectedStatus,
      dateFrom,
      dateTo,
      role,
      user,
    ],
  )

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (cancelled) return
      await loadAttendance(1)
    })()
    return () => {
      cancelled = true
    }
  }, [loadAttendance])

  // โหลดใหม่เบื้องหลังทุก 1 นาทีและเมื่อกลับมาที่แท็บ ให้ตามทันการลงเวลาที่พนักงานเพิ่งบันทึก (หน้าเดิม ตัวกรองเดิม)
  useAutoRefresh(() => loadAttendance(meta.current_page, { silent: true }))

  const openExemptModal = useCallback((record) => {
    setExemptModal((prev) => ({
      open: true,
      record,
      key: prev.key + 1,
    }))
  }, [])

  const closeExemptModal = useCallback(() => {
    setExemptModal((prev) => ({ ...prev, open: false }))
  }, [])

  const handleExempted = useCallback(() => {
    setSuccessBanner(t('adminAttendance.exemptedSuccess'))
    loadAttendance(meta.current_page)
  }, [loadAttendance, meta.current_page, t])

  const lateThreshold = rules?.late_threshold_count || null

  const columns = useMemo(() => {
    const base = [
      {
        key: 'employee',
        label: t('adminAttendance.colEmployee'),
        render: (row) => (
          <div className="att-cell-stack">
            <strong>{row.full_name}</strong>
            <span className="att-cell-sub">
              {row.employee_code}
              {isSuperAdmin && row.company_name ? ` · ${row.company_name}` : ''}
            </span>
          </div>
        ),
      },
      {
        key: 'team_name',
        label: t('adminAttendance.colTeam'),
        render: (row) => row.team_name || '-',
      },
      {
        key: 'work_date',
        label: t('adminAttendance.colDate'),
        render: (row) => formatDate(row.work_date),
      },
      {
        key: 'times',
        label: t('adminAttendance.colTimes'),
        // ออกก่อนเวลา (15 ธ.ค. 2569) แสดงป้ายพร้อมเหตุผลเมื่อชี้ · ไม่มีผลต่อสถานะสายหรือขาด
        render: (row) => (
          <>
            {`${row.check_in_at || '-'} – ${row.check_out_at || '-'}`}
            {row.is_early_leave && (
              <span title={row.early_leave_reason ? t('attendance.earlyLeaveWithReason', { reason: row.early_leave_reason }) : t('attendance.earlyLeave')}>
                {' '}
                {/* มีคำขอออกก่อนเวลาที่อนุมัติแล้ว (16 ธ.ค. 2569) */}
                <StatusBadge
                  variant={row.early_leave_approved ? 'info' : 'warning'}
                  label={t(row.early_leave_approved ? 'attendance.earlyLeaveApproved' : 'attendance.earlyLeave')}
                  showDot={false}
                />
              </span>
            )}
          </>
        ),
      },
      {
        key: 'status',
        label: t('adminAttendance.colStatus'),
        render: (row) => {
          const key = STATUS_VARIANTS[row.status] ? row.status : 'not_checked_in'
          return (
            <StatusBadge variant={STATUS_VARIANTS[key]} label={t(`attendance.status.${key}`)} />
          )
        },
      },
      {
        key: 'late_count_ytd',
        label: t('adminAttendance.colLateYtd'),
        render: (row) => {
          // ยอดสายสะสมทั้งปี (ไม่จำกัด) · ขาดครึ่งเช้ารวม = ที่แปลงจากสาย (ทุก lateThreshold ครั้ง = 1)
          // + ที่เข้าตั้งแต่ 09:40 (absent_half_morning_ytd)
          const count = row.late_count_ytd ?? 0
          const converted = lateThreshold ? Math.floor(count / lateThreshold) : 0
          const absentTotal = converted + (row.absent_half_morning_ytd ?? 0)
          const remainder = lateThreshold ? count % lateThreshold : count
          const label =
            lateThreshold || absentTotal > 0
              ? t('adminAttendance.lateCountOf', { count, converted: absentTotal })
              : t('adminAttendance.lateCountOnly', { count })
          const variant =
            absentTotal > 0
              ? 'danger'
              : lateThreshold && remainder >= Math.max(lateThreshold - 1, 1)
                ? 'warning'
                : 'neutral'
          return <StatusBadge variant={variant} label={label} />
        },
      },
      {
        key: 'late_exemption_reason',
        label: t('adminAttendance.colExemption'),
        render: (row) => row.late_exemption_reason || '-',
      },
    ]

    if (canManageExemption) {
      base.push({
        key: 'actions',
        label: t('adminAttendance.colAction'),
        align: 'right',
        render: (row) => {
          const canExempt =
            (row.status === 'late' || row.status === 'absent_half_morning') &&
            !row.is_late_exempted
          if (!canExempt) return '-'
          return (
            <button
              type="button"
              className="att-btn att-btn--secondary att-btn--sm"
              onClick={() => openExemptModal(row)}
            >
              {t('adminAttendance.exemptBtn')}
            </button>
          )
        },
      })
    }

    return base
  }, [isSuperAdmin, canManageExemption, lateThreshold, openExemptModal, t])

  return (
    <div className="att-page">
      <div className="att-banner att-banner--info att-banner--between" role="status">
        <span>
          {isSuperAdmin
            ? t('adminAttendance.scopeAll')
            : t('adminAttendance.scopeCompany', {
                company: user?.company_name || t('adminAttendance.yourCompany'),
              })}
        </span>
        <StatusBadge
          variant="info"
          label={t('adminAttendance.recordCount', { count: meta.total })}
        />
      </div>

      <Toast message={successBanner} onClose={() => setSuccessBanner('')} />

      <section className="att-kpi-grid" aria-label={t('adminAttendance.kpiAria')}>
        <div className="att-kpi-card">
          <span className="att-kpi-card__label">{t('adminAttendance.kpiOnTime')}</span>
          <span className="att-kpi-card__value att-kpi-card__value--success">{kpi.on_time}</span>
        </div>
        <div className="att-kpi-card">
          <span className="att-kpi-card__label">{t('adminAttendance.kpiLate')}</span>
          <span className="att-kpi-card__value att-kpi-card__value--warning">{kpi.late}</span>
        </div>
        <div className="att-kpi-card">
          <span className="att-kpi-card__label">{t('adminAttendance.kpiAbsentHalf')}</span>
          <span className="att-kpi-card__value att-kpi-card__value--danger">
            {kpi.absent_or_half}
          </span>
        </div>
        <div className="att-kpi-card">
          <span className="att-kpi-card__label">{t('adminAttendance.kpiLeaveExempted')}</span>
          <span className="att-kpi-card__value att-kpi-card__value--info">
            {kpi.leave_or_exempted}
          </span>
        </div>
      </section>

      <section className="att-card" aria-label={t('adminAttendance.tableAria')}>
        {loadError && (
          <ErrorMessage error={loadError} onRetry={() => loadAttendance(1)} showCode />
        )}

        <div className="att-filter-bar">
          <div className="att-filter-item att-filter-item--grow">
            <label className="att-filter-label" htmlFor={searchId}>
              {t('adminAttendance.searchLabel')}
            </label>
            <input
              id={searchId}
              type="search"
              className="att-input"
              value={q}
              placeholder={t('adminAttendance.searchPlaceholder')}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>

          {isSuperAdmin && (
            <div className="att-filter-item">
              <label className="att-filter-label" htmlFor={companyId}>
                {t('adminAttendance.companyLabel')}
              </label>
              <SelectDropdown
                id={companyId}
                className="att-select"
                value={selectedCompany}
                onChange={(e) => setSelectedCompany(e.target.value)}
              >
                <option value="">{t('adminAttendance.allCompanies')}</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.branch ? ` (${c.branch})` : ''}
                  </option>
                ))}
              </SelectDropdown>
            </div>
          )}

          <div className="att-filter-item">
            <label className="att-filter-label" htmlFor={teamId}>
              {t('adminAttendance.teamLabel')}
            </label>
            <SelectDropdown
              id={teamId}
              className="att-select"
              value={selectedTeam}
              onChange={(e) => setSelectedTeam(e.target.value)}
            >
              <option value="">{t('adminAttendance.allTeams')}</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </SelectDropdown>
          </div>

          <div className="att-filter-item">
            <label className="att-filter-label" htmlFor={statusId}>
              {t('adminAttendance.statusLabel')}
            </label>
            <SelectDropdown
              id={statusId}
              className="att-select"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
            >
              <option value="">{t('adminAttendance.allStatuses')}</option>
              <option value="on_time">{t('attendance.status.on_time')}</option>
              <option value="late">{t('attendance.status.late')}</option>
              <option value="absent_half_morning">
                {t('attendance.status.absent_half_morning')}
              </option>
              <option value="absent">{t('attendance.status.absent')}</option>
              <option value="exempted">{t('attendance.status.exempted')}</option>
              <option value="on_leave">{t('attendance.status.on_leave')}</option>
            </SelectDropdown>
          </div>

          <div className="att-filter-item">
            <label className="att-filter-label" htmlFor={dateFromId}>
              {t('adminAttendance.dateFrom')}
            </label>
            <DateInput
              id={dateFromId}
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
          </div>

          <div className="att-filter-item">
            <label className="att-filter-label" htmlFor={dateToId}>
              {t('adminAttendance.dateTo')}
            </label>
            <DateInput
              id={dateToId}
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          rows={rows}
          loading={loading}
          emptyMessage={t('adminAttendance.emptyMessage')}
          pagination={{
            page: meta.current_page,
            totalPages: meta.last_page,
            total: meta.total,
            onPageChange: (nextPage) => loadAttendance(nextPage),
          }}
        />
      </section>

      <LateExemptionModal
        key={exemptModal.key}
        open={exemptModal.open}
        record={exemptModal.record}
        onClose={closeExemptModal}
        onExempted={handleExempted}
      />

      {isSuperAdmin && (
        <ConfirmDialog
          open={showResetConfirm}
          title={t('adminAttendance.resetAllTitle')}
          description={t('adminAttendance.resetAllDesc')}
          confirmLabel={
            resetting ? t('adminAttendance.resetAllLoading') : t('adminAttendance.resetAllConfirm')
          }
          cancelLabel={t('common.cancel')}
          variant="danger"
          loading={resetting}
          onCancel={() => {
            if (!resetting) setShowResetConfirm(false)
          }}
          onConfirm={async () => {
            setResetting(true)
            setLoadError(null)
            try {
              const res = await resetAllAttendances({
                date_from: dateFrom,
                date_to: dateTo,
                company_id: selectedCompany,
              })
              setShowResetConfirm(false)
              setSuccessBanner(res?.message || t('adminAttendance.resetAllSuccess'))
              await loadAttendance(1)
            } catch (err) {
              setShowResetConfirm(false)
              setLoadError(toMappedError(err))
            } finally {
              setResetting(false)
            }
          }}
        />
      )}
    </div>
  )
}
