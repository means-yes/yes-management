import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listCompanies, listTeams } from '../../api/organization.js'
import { getMonthlyReport, issueMonthlyReport } from '../../api/reports.js'
import { ErrorMessage, FormField, FormModal, LoadingState, SelectDropdown, StatusBadge } from '../../components/common/index.js'
import { buildChapters, monthLabel, performancePeopleOf } from '../../components/reports/buildReport.jsx'
import EmployeePicker from '../../components/reports/EmployeePicker.jsx'
import { ReportMeasure, ReportNav, ReportPreview, ReportPrint, ReportViewer } from '../../components/reports/ReportPages.jsx'
import { DEFAULT_SECTIONS, REPORT_GROUPS, REPORT_SECTIONS } from '../../components/reports/reportSections.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useAutoRefresh from '../../hooks/useAutoRefresh.js'
import { bangkokToday, formatDate } from '../attendanceFormat.js'
import './attendance.css'

/** เลือกย้อนหลังได้กี่ปีก่อนปีปัจจุบัน (Backend รับเดือนที่ผ่านมาแล้วทุกเดือน) */
const YEARS_BACK = 5

// วิธีใช้งาน (ปุ่ม i) เรียงตามขั้นตอนของหน้า
const GUIDE_SECTIONS = [
  ['selectTitle', ['scope', 'sections', 'people']],
  ['previewTitle', ['preview']],
  ['exportTitle', ['export', 'saveAs', 'again']],
  ['statusTitle', ['draft', 'ready']],
]

/** เดือนของปีที่เลือก ล่าสุดก่อน (YYYY-MM) · ปีปัจจุบันมีถึงเดือนปัจจุบันเท่านั้น */
function monthsOf(year, currentMonth) {
  return Array.from({ length: 12 }, (_, i) => `${year}-${String(12 - i).padStart(2, '0')}`).filter((value) => value <= currentMonth)
}

const REFRESH_MS = 15000
const PENDING_TYPES = ['leave', 'time_correction', 'early_leave']

/** สิ่งที่ต้องทำให้ครบก่อนพร้อมออกรายงาน: คำขอแต่ละประเภทที่เหลือ และเดือนต้องสิ้นสุด · left = null คือครบแล้ว */
function readySteps(report, t) {
  const { pending, month_open: monthOpen } = report.draft_reasons
  return [
    ...PENDING_TYPES.map((type) => ({ key: type, left: pending[type] > 0 ? t('reports.step.left', { count: pending[type] }) : null })),
    { key: 'month_end', left: monthOpen ? t('reports.step.endsOn', { date: formatDate(report.to) }) : null },
  ]
}

/** สถานะตัวใหญ่ใต้ตัวอย่างรายงาน พร้อมสิ่งที่ต้องทำให้ครบ */
function ReportStatus({ report, t }) {
  return (
    <div className="reports-status" aria-live="polite">
      <p className={`reports-status__title reports-status__title--${report.is_draft ? 'draft' : 'ready'}`}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d={report.is_draft ? 'M12 7v5l3 2' : 'm7.5 12.5 3 3 6-6.5'} />
        </svg>
        {t(report.is_draft ? 'reports.draft' : 'reports.ready')}
      </p>
      <h3>{t('reports.step.title')}</h3>
      <ul>
        {readySteps(report, t).map(({ key, left }) => (
          <li key={key}>
            <span>{t(`reports.step.${key}`)}</span>
            <StatusBadge variant={left ? 'warning' : 'success'} label={left ?? t('reports.step.done')} />
          </li>
        ))}
      </ul>
    </div>
  )
}

/** เนื้อหารายงานเหมือนเดิมหรือไม่ (ไม่นับเวลาที่สร้างและข้อมูลการออกรายงาน) */
const sameReport = (a, b) => {
  const content = (report) => JSON.stringify({ ...report, generated_at: null, issue: null })
  return content(a) === content(b)
}

/** ชุดข้อมูลที่เลือกพนักงานเป็นรายบุคคลได้ ใช้รายชื่อที่เลือกร่วมกัน */
const PER_PERSON_SECTIONS = ['performance_people', 'performance_sheets']

/** picker: { label, onOpen } = ปุ่มจำนวนพนักงานที่เลือก · null = ยังไม่มีรายชื่อให้เลือก */
function SectionGroup({ group, selected, disabled, picker, onToggle, t }) {
  const count = group.sections.filter((key) => selected.has(key)).length
  const all = count === group.sections.length
  return (
    <div className="reports-group" role="group" aria-label={t(`reports.group.${group.key}`)}>
      <label className="reports-check reports-check--group">
        <input
          type="checkbox"
          checked={all}
          disabled={disabled}
          ref={(input) => {
            if (input) input.indeterminate = count > 0 && !all
          }}
          onChange={() => onToggle(group.sections, !all)}
        />
        <span>{t(`reports.group.${group.key}`)}</span>
        <span className="reports-check__count">{`${count} / ${group.sections.length}`}</span>
      </label>
      {group.sections.map((key) => (
        <div key={key} className="reports-item">
          <label className="reports-check">
            <input type="checkbox" checked={selected.has(key)} disabled={disabled} onChange={() => onToggle([key], !selected.has(key))} />
            <span>{t(`reports.section.${key}`)}</span>
          </label>
          {picker && PER_PERSON_SECTIONS.includes(key) && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-label={`${t('reports.picker.title')} ${picker.label}`}
              aria-haspopup="dialog"
              disabled={disabled}
              onClick={picker.onOpen}
            >
              {picker.label}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

export default function ReportsPage() {
  const { t, lang } = useLang()
  const { user } = useAuth()
  const [currentMonth] = useState(() => bangkokToday().slice(0, 7))
  const [filter, setFilter] = useState({ month: currentMonth, companyId: user?.company_id ? String(user.company_id) : '', teamId: '' })
  const [companies, setCompanies] = useState([])
  const [teams, setTeams] = useState([])
  const [selected, setSelected] = useState(() => new Set(DEFAULT_SECTIONS))
  // ผลของคำขอล่าสุด · key ไม่ตรงกับตัวกรองปัจจุบัน = กำลังโหลด
  const [result, setResult] = useState({ key: null, report: null, error: null })
  const [reloadKey, setReloadKey] = useState(0)
  const [optionsError, setOptionsError] = useState(null)
  const [layout, setLayout] = useState(null)
  const [pageIndex, setPageIndex] = useState(0)
  const [viewerOpen, setViewerOpen] = useState(false)
  // พนักงานในชุดข้อมูลรายบุคคลของ Performance · null = ทุกคน
  const [employeeIds, setEmployeeIds] = useState(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const pickerTriggerRef = useRef(null)
  const [exporting, setExporting] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [exportError, setExportError] = useState(null)

  const { month, companyId, teamId } = filter
  const [year, monthNumber] = month.split('-')
  const years = Array.from({ length: YEARS_BACK + 1 }, (_, back) => String(Number(currentMonth.slice(0, 4)) - back))

  useEffect(() => {
    let cancelled = false
    async function run() {
      try {
        const [companyList, teamList] = await Promise.all([listCompanies(), listTeams()])
        if (cancelled) return
        const items = companyList?.data ?? []
        setCompanies(items)
        setTeams(teamList?.data ?? [])
        setOptionsError(null)
        setFilter((prev) => (prev.companyId || items.length === 0 ? prev : { ...prev, companyId: String(items[0].id) }))
      } catch (error) {
        if (!cancelled) setOptionsError(error)
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const requestKey = `${month}|${companyId}|${teamId}|${reloadKey}`
  useEffect(() => {
    if (!companyId) return undefined
    let cancelled = false
    async function run() {
      try {
        const response = await getMonthlyReport({ month, companyId, teamId })
        if (!cancelled) setResult({ key: requestKey, report: response.data, error: null })
      } catch (error) {
        if (!cancelled) setResult({ key: requestKey, report: null, error })
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [month, companyId, teamId, requestKey])

  // จำนวนที่เหลือและตัวอย่างตามทันการอนุมัติจากหน้าอื่น · ไม่เปลี่ยนข้อมูลระหว่างส่งออก PDF และไม่จัดหน้าใหม่ถ้าข้อมูลเหมือนเดิม
  const exportingRef = useRef(false)
  useEffect(() => {
    exportingRef.current = exporting
  }, [exporting])
  useAutoRefresh(() => {
    if (!companyId || exporting || result.key !== requestKey || !result.report) return
    getMonthlyReport({ month, companyId, teamId })
      .then((response) => {
        if (exportingRef.current) return
        setResult((prev) =>
          prev.key !== requestKey || !prev.report || sameReport(prev.report, response.data) ? prev : { ...prev, report: response.data },
        )
      })
      .catch(() => {})
  }, REFRESH_MS)

  const current = result.key === requestKey ? result : null
  const report = current?.report ?? null
  const sections = useMemo(() => REPORT_SECTIONS.filter((key) => selected.has(key)), [selected])
  const chapters = useMemo(
    () => (report ? buildChapters(report, sections, { t, lang, employeeIds }) : []),
    [report, sections, t, lang, employeeIds],
  )
  const pickable = useMemo(() => (report ? performancePeopleOf(report) : []), [report])
  // หน้าที่จัดไว้ใช้ได้เมื่อวัดจากเนื้อหาชุดปัจจุบันเท่านั้น
  const pages = layout?.chapters === chapters ? layout.pages : null
  const shownIndex = pages ? Math.min(pageIndex, pages.length - 1) : 0
  const logoUrl = companies.find((company) => String(company.id) === companyId)?.logo_url

  const updateFilter = (changes) => {
    setFilter((prev) => ({ ...prev, ...changes }))
    setPageIndex(0)
    setEmployeeIds(null)
    setExportError(null)
  }

  const openPicker = () => {
    if (pickable.length === 0) return
    pickerTriggerRef.current = document.activeElement
    setPickerOpen(true)
  }
  const closePicker = () => {
    setPickerOpen(false)
    pickerTriggerRef.current?.focus()
  }

  const handleToggle = (keys, checked) => {
    // ใบสรุปรายคนใช้คนละ 1 หน้า จึงให้เลือกพนักงานทันทีที่เปิดชุดนี้
    if (checked && keys.includes('performance_sheets') && !selected.has('performance_sheets')) openPicker()
    setSelected((prev) => {
      const next = new Set(prev)
      keys.forEach((key) => (checked ? next.add(key) : next.delete(key)))
      return next
    })
  }

  async function handleExport() {
    setExporting(true)
    setExportError(null)
    try {
      const response = await issueMonthlyReport({
        month,
        companyId,
        teamId,
        sections,
        employeeIds: PER_PERSON_SECTIONS.some((key) => selected.has(key)) ? employeeIds : null,
      })
      // PDF ใช้ข้อมูลที่ Backend ส่งกลับตอนบันทึกประวัติ เริ่มพิมพ์เมื่อจัดหน้าของข้อมูลชุดนี้เสร็จ
      setResult({ key: requestKey, report: response.data, error: null })
      setPrinting(true)
    } catch (error) {
      setExportError(error)
      setExporting(false)
    }
  }

  const handlePrinted = useCallback(() => {
    setPrinting(false)
    setExporting(false)
  }, [])

  const error = optionsError ?? current?.error
  const renderPreview = () => {
    if (error) return null
    if (sections.length === 0) return <p className="reports-empty">{t('reports.selectNone')}</p>
    if (!report || !pages) return <LoadingState />
    if (pages.length === 0) return <p className="reports-empty">{t('reports.empty')}</p>
    return (
      <>
        <ReportPreview pages={pages} index={shownIndex} report={report} logoUrl={logoUrl} onOpen={() => setViewerOpen(true)} />
        <ReportNav index={shownIndex} total={pages.length} onChange={setPageIndex} />
        {viewerOpen && (
          <ReportViewer
            pages={pages}
            index={shownIndex}
            report={report}
            logoUrl={logoUrl}
            onChange={setPageIndex}
            onClose={() => setViewerOpen(false)}
          />
        )}
      </>
    )
  }

  return (
    <div className="page-stack">
      <section className="card reports-filter">
        <FormField label={t('reports.month')} htmlFor="report-month">
          <SelectDropdown
            id="report-month"
            className="input-control"
            value={month}
            disabled={exporting}
            onChange={(event) => updateFilter({ month: event.target.value })}
          >
            {monthsOf(year, currentMonth).map((value) => (
              <option key={value} value={value}>
                {monthLabel(value, { month: 'long' })}
              </option>
            ))}
          </SelectDropdown>
        </FormField>
        <FormField label={t('reports.year')} htmlFor="report-year">
          <SelectDropdown
            id="report-year"
            className="input-control"
            value={year}
            disabled={exporting}
            onChange={(event) => {
              // คงเดือนเดิมไว้ ยกเว้นเดือนที่ยังมาไม่ถึงของปีปัจจุบัน
              const next = `${event.target.value}-${monthNumber}`
              updateFilter({ month: next > currentMonth ? currentMonth : next })
            }}
          >
            {years.map((value) => (
              <option key={value} value={value}>
                {monthLabel(`${value}-01`, { year: 'numeric' })}
              </option>
            ))}
          </SelectDropdown>
        </FormField>
        <FormField label={t('reports.company')} htmlFor="report-company">
          <SelectDropdown
            id="report-company"
            className="input-control"
            value={companyId}
            disabled={exporting || companies.length <= 1}
            onChange={(event) => updateFilter({ companyId: event.target.value, teamId: '' })}
          >
            {companies.map((company) => (
              <option key={company.id} value={String(company.id)}>
                {company.name}
              </option>
            ))}
          </SelectDropdown>
        </FormField>
        <FormField label={t('reports.team')} htmlFor="report-team">
          <SelectDropdown
            id="report-team"
            className="input-control"
            value={teamId}
            disabled={exporting}
            onChange={(event) => updateFilter({ teamId: event.target.value })}
          >
            <option value="">{t('reports.allTeams')}</option>
            {teams
              .filter((team) => String(team.company_id) === companyId)
              .map((team) => (
                <option key={team.id} value={String(team.id)}>
                  {team.name}
                </option>
              ))}
          </SelectDropdown>
        </FormField>
        <div className="reports-filter__status">
          <button type="button" className="ci-info-btn" onClick={() => setGuideOpen(true)} aria-label={t('reports.guide.title')} title={t('reports.guide.title')}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9.5" />
              <line x1="12" y1="11" x2="12" y2="16" />
              <circle cx="12" cy="7.75" r="1" fill="currentColor" stroke="none" />
            </svg>
          </button>
        </div>
      </section>

      {error && <ErrorMessage error={error} onRetry={() => setReloadKey((prev) => prev + 1)} showCode />}
      {exportError && <ErrorMessage error={exportError} onDismiss={() => setExportError(null)} showCode />}

      <div className="reports-body">
        <section className="card">
          <div className="reports-head">
            <h2>{t('reports.selectTitle')}</h2>
            <StatusBadge
              variant="info"
              showDot={false}
              label={t('reports.selectedCount', { count: sections.length, total: REPORT_SECTIONS.length })}
            />
          </div>
          <div className="reports-groups">
            {REPORT_GROUPS.map((group) => (
              <SectionGroup
                key={group.key}
                group={group}
                selected={selected}
                disabled={exporting}
                picker={
                  pickable.length > 0
                    ? {
                        label: t('reports.unit.peopleValue', { count: `${employeeIds?.length ?? pickable.length} / ${pickable.length}` }),
                        onOpen: openPicker,
                      }
                    : null
                }
                onToggle={handleToggle}
                t={t}
              />
            ))}
          </div>
        </section>

        <section className="card reports-output">
          <div className="reports-head">
            <h2>{t('reports.previewTitle')}</h2>
            <button type="button" className="btn btn-primary" disabled={exporting || !pages?.length} onClick={handleExport}>
              {t('reports.exportPdf')}
            </button>
          </div>
          {renderPreview()}
          {report && <ReportStatus report={report} t={t} />}
        </section>
      </div>

      <FormModal open={guideOpen} title={t('reports.guide.title')} onClose={() => setGuideOpen(false)}>
        <div className="reports-guide">
          {GUIDE_SECTIONS.map(([heading, items]) => (
            <section key={heading}>
              <h3>{t(`reports.guide.${heading}`)}</h3>
              <ul>
                {items.map((key) => (
                  <li key={key}>{t(`reports.guide.${key}`)}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </FormModal>
      {pickerOpen && (
        <EmployeePicker
          people={pickable}
          selectedIds={employeeIds ?? pickable.map((person) => person.id)}
          onConfirm={(ids) => {
            setEmployeeIds(ids.length === pickable.length ? null : ids)
            closePicker()
          }}
          onClose={closePicker}
        />
      )}
      {chapters.length > 0 && <ReportMeasure chapters={chapters} onLayout={setLayout} />}
      {printing && pages && (
        <ReportPrint
          pages={pages}
          report={report}
          logoUrl={logoUrl}
          fileName={`${t('reports.docTitle', { month: monthLabel(month) })} ${report.company.name}`}
          onDone={handlePrinted}
        />
      )}
    </div>
  )
}
