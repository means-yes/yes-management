import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { listAdminAttendance, toMappedError } from '../../api/attendance.js'
import CalendarIcon from '../../components/calendar/CalendarIcon.jsx'
import { listCompanies, listTeams } from '../../api/organization.js'
import AttendancePurgeModal from '../../components/attendance/AttendancePurgeModal.jsx'
import LateExemptionModal from '../../components/attendance/LateExemptionModal.jsx'
import {
  DataTable,
  DateInput,
  EmployeeAvatar,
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
import { formatEmployeeDisplayName, isInternEmployee } from '../../utils/employeeName.js'
import './attendance.css'

const STATUS_VARIANTS = {
  on_time: 'success',
  late: 'warning',
  absent_half_morning: 'orange',
  absent: 'danger',
  exempted: 'info',
  on_leave: 'info',
  leave_half_morning: 'info',
  not_required: 'purple',
  not_checked_in: 'neutral',
}

/**
 * การ์ดประเภทการลงเวลา: กดเพื่อกรองตารางได้ทันทีและเลือกได้หลายใบพร้อมกัน (ผู้ใช้สั่ง 22 ธ.ค. 2569)
 * สีและไอคอนเดียวกับคำอธิบายปฏิทินในหน้าลงเวลาของตนเอง (tone = .att-hm-tag--t-*)
 * statuses = สถานะของแถวที่การ์ดนับ (ตรงกับการนับ kpi ใน api/attendance.js)
 */
const KPI_CARDS = [
  { key: 'on_time', label: 'adminAttendance.kpiOnTime', tone: 'ok', icon: 'ok', statuses: ['on_time'] },
  { key: 'late', label: 'adminAttendance.kpiLate', tone: 'late', icon: 'late', statuses: ['late'] },
  { key: 'absent_half', label: 'adminAttendance.kpiAbsentHalf', tone: 'half', icon: 'half', statuses: ['absent_half_morning'] },
  // ขาดงานทั้งวัน แยกจากขาดครึ่งเช้า (ผู้ใช้กำหนด 22 ธ.ค. 2569)
  { key: 'absent', label: 'adminAttendance.kpiAbsent', tone: 'bad', icon: 'bad', statuses: ['absent'] },
  { key: 'leave_or_exempted', label: 'adminAttendance.kpiLeaveExempted', tone: 'leave', icon: 'leave', statuses: ['on_leave', 'leave_half_morning', 'exempted'] },
  // Work From Home หรือยกเว้นการลงเวลา (ผู้ใช้สั่ง 23 ธ.ค. 2569) สีม่วงเดียวกับ Dashboard
  { key: 'not_required', label: 'attendance.status.not_required', tone: 'hol', icon: 'notRequired', statuses: ['not_required'] },
]

export default function AdminAttendancePage() {
  const { user, role } = useAuth()
  const { t, lang } = useLang()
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
  // การ์ดที่เลือก (กรองในเบราว์เซอร์จากแถวที่โหลดมาแล้ว ตัวเลขบนการ์ดจึงไม่เปลี่ยนตามการกรอง)
  const [selectedCards, setSelectedCards] = useState([])
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const [rows, setRows] = useState([])
  const [kpi, setKpi] = useState({
    on_time: 0,
    late: 0,
    absent_half: 0,
    absent: 0,
    leave_or_exempted: 0,
    not_required: 0,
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
  // ล้างข้อมูลการลงเวลาของทุกคน (Super admin เท่านั้น · Backend ตรวจสิทธิ์ซ้ำ) ปุ่มอยู่ท้ายแถวตัวกรอง
  const [purgeOpen, setPurgeOpen] = useState(false)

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

  const loadSeqRef = useRef(0)
  const loadAttendance = useCallback(
    async (page = 1, { silent = false } = {}) => {
      // silent: โหลดเบื้องหลัง (useAutoRefresh) ไม่แสดงสถานะกำลังโหลด และไม่ล้าง error เดิม
      // seq: ทิ้งผลของคำขอเก่าที่กลับมาช้ากว่าคำขอล่าสุด (เช่น เปลี่ยนช่วงวันที่ระหว่างโหลด)
      const seq = ++loadSeqRef.current
      const isStale = () => seq !== loadSeqRef.current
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
          // แสดงทุกแถวในช่วงวันที่ ไม่แบ่งหน้า (ผู้ใช้สั่ง 22 ธ.ค. 2569)
          all: true,
          actorRole: role,
          actorCompanyId: user?.company_id ?? null,
        })
        if (isStale()) return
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
        if (!silent && !isStale()) setLoadError(toMappedError(err))
      } finally {
        // คำขอล่าสุดเป็นผู้ปิดสถานะกำลังโหลด
        if (!isStale()) setLoading(false)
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

  const closePurgeModal = useCallback(() => setPurgeOpen(false), [])

  const handlePurged = useCallback(
    (res) => {
      setSuccessBanner(res?.message || t('adminAttendance.purge.title'))
      loadAttendance(1)
    },
    [loadAttendance, t],
  )

  const lateThreshold = rules?.late_threshold_count || null

  // เลือกการ์ดแล้วล้างตัวกรองสถานะแบบ dropdown (และกลับกัน) เพื่อไม่ให้ตัวกรองสองแบบขัดกันจนตารางว่าง
  const toggleCard = useCallback((key) => {
    setSelectedStatus('')
    setSelectedCards((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
  }, [])

  const visibleRows = useMemo(() => {
    if (selectedCards.length === 0) return rows
    const statuses = new Set(
      KPI_CARDS.filter((card) => selectedCards.includes(card.key)).flatMap((card) => card.statuses),
    )
    return rows.filter((row) => statuses.has(row.status))
  }, [rows, selectedCards])

  const columns = useMemo(() => {
    const base = [
      {
        key: 'employee',
        label: t('adminAttendance.colEmployee'),
        render: (row) => (
          <div className="att-cell-stack">
            {/* รูปเล็กในบรรทัดเดียวกับชื่อ เพื่อไม่ให้ตารางกว้างขึ้นจนปุ่มด้านขวาหลุดกรอบ */}
            <strong>
              <EmployeeAvatar code={row.employee_code} name={formatEmployeeDisplayName(row, lang)} size="sm" />
              {formatEmployeeDisplayName(row, lang)}
            </strong>
            {/* คำว่า "นักศึกษาฝึกงาน" กำกับใต้ชื่อแบบเดียวกับ Dashboard และรายชื่อพนักงาน (ผู้ใช้สั่ง 22 ธ.ค. 2569) */}
            {isInternEmployee(row) && <span className="intern-tag">{t('common.internLabel')}</span>}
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
        // แถวลา (ผู้ใช้สั่ง 22 ธ.ค. 2569) แสดงประเภทลาและช่วงที่ลาแทนเวลาเข้า-ออก
        render: (row) => row.is_leave_row ? (
          <span className="att-cell-sub">
            {[
              (lang === 'en' && row.leave_type_en) || row.leave_type,
              row.leave_period ? t(`leave.period.${row.leave_period}`) : null,
              row.leave_period === 'hourly' && row.leave_start_time ? `${row.leave_start_time}–${row.leave_end_time || ''}` : null,
            ].filter(Boolean).join(' · ') || '-'}
          </span>
        ) : (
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
  }, [isSuperAdmin, canManageExemption, lateThreshold, openExemptModal, t, lang])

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
          label={t('adminAttendance.recordCount', { count: selectedCards.length > 0 ? visibleRows.length : meta.total })}
        />
      </div>

      <Toast message={successBanner} onClose={() => setSuccessBanner('')} />

      <section className="att-kpi-grid" aria-label={t('adminAttendance.kpiAria')}>
        {KPI_CARDS.map((card) => {
          const active = selectedCards.includes(card.key)
          return (
            <button
              key={card.key}
              type="button"
              className={`att-kpi-card att-kpi-card--filter att-kpi-card--${card.tone}${active ? ' is-active' : ''}`}
              aria-pressed={active}
              title={t(active ? 'adminAttendance.kpiFilterOff' : 'adminAttendance.kpiFilterOn')}
              onClick={() => toggleCard(card.key)}
            >
              <span className="att-kpi-card__label">
                <i className={`att-hm-legend-icon att-hm-tag--t-${card.tone}`}>
                  <CalendarIcon type={card.icon} />
                </i>
                {t(card.label)}
              </span>
              <span className="att-kpi-card__value">{kpi[card.key] ?? 0}</span>
            </button>
          )
        })}
      </section>
      {selectedCards.length > 0 && (
        <div className="att-kpi-filter-note" role="status">
          <span>{t('adminAttendance.kpiFilterActive', { count: selectedCards.length })}</span>
          <button type="button" className="att-btn att-btn--secondary att-btn--sm" onClick={() => setSelectedCards([])}>
            {t('adminAttendance.kpiFilterClear')}
          </button>
        </div>
      )}

      <section className="att-card" aria-label={t('adminAttendance.tableAria')}>
        {loadError && (
          <ErrorMessage error={loadError} onRetry={() => loadAttendance(1)} showCode />
        )}

        <div className="att-filter-bar att-filter-bar--fit">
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
              onChange={(e) => {
                setSelectedStatus(e.target.value)
                setSelectedCards([])
              }}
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
              <option value="not_required">{t('attendance.status.not_required')}</option>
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

          {isSuperAdmin && (
            <div className="att-filter-item att-filter-item--action">
              <button
                type="button"
                className="att-btn att-btn--danger"
                onClick={() => setPurgeOpen(true)}
              >
                {t('adminAttendance.purgeBtn')}
              </button>
            </div>
          )}
        </div>

        {/* แสดงเฉพาะแถวของการ์ดที่เลือก (ไม่เลือก = ทุกแถว) */}
        <DataTable
          columns={columns}
          rows={visibleRows}
          loading={loading}
          emptyMessage={t('adminAttendance.emptyMessage')}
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
        <AttendancePurgeModal
          open={purgeOpen}
          companies={companies}
          defaults={{ date_from: dateFrom, date_to: dateTo, company_id: selectedCompany }}
          onClose={closePurgeModal}
          onPurged={handlePurged}
        />
      )}
    </div>
  )
}
