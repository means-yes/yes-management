// แปลงข้อมูลรายงานเป็น chapter และ block ตามชุดข้อมูลที่เลือก (Feature 13) · การแบ่งหน้าอยู่ที่ reportLayout.js
import { activeLocale } from '../../i18n/index.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { getLeaveTypeDisplayName } from '../../utils/leaveTypeDisplay.js'
import { Bar, Chip, DASH, Dot, Kpis, Legend, Meter, MiniBars, Person, PersonLine } from './ReportParts.jsx'

const STATUS_KEYS = ['ok', 'late', 'half', 'absent', 'leave']
const LEVELS = [['excellent', 'ok'], ['good', 'leave'], ['watch', 'late']]
const CRITERIA = ['on_time', 'presence', 'punch']
const REQUEST_TONES = { approved: 'ok', rejected: 'absent', cancelled: 'muted' }
const PROBATION_TONES = { passed: 'ok', completed: 'ok', failed: 'absent' }
const NUM = 'rpt-num'

const number = (value) => (value == null ? DASH : String(Number(Number(value).toFixed(2))))
const score = (value) => (value == null ? DASH : Number(value).toFixed(1))
const average = (values) => {
  const known = values.filter((value) => value != null)
  return known.length ? known.reduce((total, value) => total + value, 0) / known.length : null
}
const col = (label, width, className) => ({ label, width, className })

/** เดือน YYYY-MM ตามภาษาที่เลือก เช่น ตุลาคม 2569 */
export function monthLabel(month, options = { month: 'long', year: 'numeric' }) {
  const [year, monthNumber] = month.split('-').map(Number)
  return new Intl.DateTimeFormat(activeLocale(), options).format(new Date(year, monthNumber - 1, 1))
}

/** พนักงานที่อยู่ในชุดข้อมูลรายบุคคลของ Performance ได้ */
export const performancePeopleOf = (report) => report.people.filter((person) => person.must_attend || person.score != null)

/**
 * @param {object} report ข้อมูลจาก GET /reports/monthly
 * @param {string[]} sections ชุดข้อมูลที่เลือก
 * @param {{ employeeIds: number[] | null }} options employeeIds มีผลเฉพาะคะแนนรายบุคคลและใบสรุปรายคน · null = ทุกคน
 */
export function buildChapters(report, sections, { t: translate, lang, employeeIds }) {
  const t = (key, params) => translate(`reports.${key}`, params)
  const has = (key) => sections.includes(key)
  const title = t('docTitle', { month: monthLabel(report.month) })
  const rules = report.performance_rules
  const people = report.people
  const leaveName = (name, nameEn) => getLeaveTypeDisplayName({ name, name_en: nameEn }, lang, translate)
  const shortMonth = (month) => monthLabel(month, { month: 'short' })
  const days = (value) => t('unit.daysValue', { count: number(value) })
  const times = (value) => t('unit.timesValue', { count: number(value) })
  const persons = (value) => t('unit.peopleValue', { count: value })

  const table = (key, titleKey, heads, rows, options = {}) => ({
    key,
    title: t(titleKey),
    heads,
    rows: rows.length ? rows : [[<span key="empty" className="rpt-quiet">{t('empty')}</span>]],
    ...options,
  })
  const tight = { tableClass: 'rpt-tight' }
  const statusLegend = <Legend items={STATUS_KEYS.map((key) => [key, t(`status.${key}`)])} />
  const totalsBar = (totals) => <Bar parts={STATUS_KEYS.map((key) => [key, totals[key]])} />

  const chips = (items) => {
    const shown = items.filter(([, , count]) => count > 0)
    return shown.length ? (
      <div className="rpt-chips">
        {shown.map(([label, tone, count]) => (
          <Chip key={label} tone={tone}>{`${label} ${number(count)}`}</Chip>
        ))}
      </div>
    ) : null
  }
  const lateChips = (item) => ['late', 'half', 'absent'].map((key) => [t(`status.${key}`), key, item[key]])
  const requestStatus = (status) => {
    const known = REQUEST_TONES[status] ? status : 'pending'
    return <Chip tone={REQUEST_TONES[known] ?? 'late'}>{t(`requestStatus.${known}`)}</Chip>
  }
  const levelChip = (level) => (level ? <Chip tone={LEVELS.find(([key]) => key === level)[1]}>{t(`level.${level}`)}</Chip> : DASH)

  // ---------- ภาพรวม ----------
  const { summary } = report
  const compare = (value) => t('previousMonth', { value })
  const teamChips = (totals) => chips([...lateChips(totals), [t('status.leave'), 'leave', totals.leave], [t('status.early'), 'muted', totals.early]])
  const trendBars = (key) => {
    const max = Math.max(1, ...report.trend.map((item) => item[key]))
    return report.trend.map((item) => ({
      key: item.month,
      value: item.judged === false ? DASH : number(item[key]),
      height: item.judged === false ? 2 : Math.max(2, (item[key] / max) * 58),
      label: shortMonth(item.month),
    }))
  }
  const overview = [
    has('summary') && {
      key: 'summary',
      node: (
        <Kpis
          items={[
            { label: t('employees'), value: summary.employees, unit: t('unit.people'), note: compare(summary.previous_employees ?? DASH) },
            ...STATUS_KEYS.map((key) => ({
              label: t(`status.${key}`),
              value: number(summary.totals[key]),
              unit: t(key === 'late' || key === 'half' ? 'unit.times' : 'unit.days'),
              tone: key,
              note: compare(number(summary.previous?.[key])),
            })),
          ]}
        />
      ),
    },
    has('teams') &&
      table(
        'teams',
        'section.teams',
        [col(t('team'), '17%'), col(t('workdayShare'), '28%'), col(t('statusSummary')), col(t('total'), '8%', NUM)],
        report.teams.map((team) => [
          <b key="name">{team.name ?? t('noTeam')}</b>,
          totalsBar(team.totals),
          teamChips(team.totals),
          <b key="count">{persons(team.employees)}</b>,
        ]),
        { extra: statusLegend },
      ),
    has('trend') && {
      key: 'trend',
      title: t('section.trend'),
      node: (
        <div className="rpt-minis">
          {STATUS_KEYS.slice(1).map((key) => (
            <MiniBars
              key={key}
              tone={key}
              title={`${t(`status.${key}`)} (${t(key === 'late' || key === 'half' ? 'unit.times' : 'unit.days')})`}
              bars={trendBars(key)}
            />
          ))}
        </div>
      ),
    },
  ].filter(Boolean)

  // ---------- เวลาทำงาน ----------
  const monthItems = (person) => {
    if (!person.must_attend && person.workdays === 0) return DASH
    if (person.workdays > 0 && person.ok === person.workdays && !person.early) {
      return <span className="rpt-quiet">{t('alwaysOnTime')}</span>
    }
    return (
      chips([
        ...lateChips(person),
        ...person.leave_by_type.map((leave) => [leaveName(leave.name, leave.name_en), 'leave', leave.days]),
        [t('status.early'), 'muted', person.early],
      ]) ?? DASH
    )
  }
  const peopleTable = table(
    'people',
    'section.people',
    [
      col(t('employee'), '21%'),
      col(t('team'), '10%'),
      col(t('workdayShare'), '18%'),
      col(t('monthItems')),
      col(t('came'), '8%', NUM),
      col(t('lateYtd'), '15%', NUM),
    ],
    people.map((person) => [
      <Person key="person" person={person} />,
      person.team ?? DASH,
      totalsBar(person),
      monthItems(person),
      person.workdays > 0 ? `${number(person.came)} / ${number(person.workdays)}` : DASH,
      <div key="late">
        {times(person.late_ytd)}
        {person.late_converted > 0 && (
          <div className="rpt-code">{t('lateConverted', { limit: report.late_count_limit, count: person.late_converted })}</div>
        )}
      </div>,
    ]),
    { extra: statusLegend, tableClass: 'rpt-tall' },
  )

  const avgTimes = table(
    'avg_times',
    'section.avg_times',
    [col(t('employee')), col(t('timeIn'), '14%', NUM), col(t('timeOut'), '14%', NUM), col(t('hoursTotal'), '19%', NUM)],
    people.map((person) => [<PersonLine key="person" person={person} />, person.avg_in ?? DASH, person.avg_out ?? DASH, number(person.hours)]),
    tight,
  )
  const lateAbsent = table(
    'late_absent',
    'section.late_absent',
    [col(t('date'), '20%'), col(t('employee')), col(t('statusLabel'), '25%'), col(t('checkIn'), '15%', NUM)],
    report.late_absent.map((item) => [
      formatDate(item.date),
      <PersonLine key="person" person={item.employee} />,
      <Chip key="status" tone={item.status}>{t(`status.${item.status}`)}</Chip>,
      item.check_in ?? DASH,
    ]),
    tight,
  )
  const exemptions = table(
    'exemptions',
    'section.exemptions',
    [col(t('date'), '20%'), col(t('employee')), col(t('checkIn'), '15%', NUM), col(t('exemptedBy'), '27%')],
    report.exemptions.map((item) => [
      formatDate(item.date),
      <PersonLine key="person" person={item.employee} />,
      item.check_in ?? DASH,
      item.exempted_by ?? DASH,
    ]),
    tight,
  )

  // ปฏิทิน: อักษรย่อของประเภทลาใช้ตัวแรกของชื่อที่ไม่นับคำว่า "ลา"
  const leaveTypeEn = new Map(report.leave_types.map((type) => [type.name, type.name_en]))
  const leaveMark = (name) => leaveName(name, leaveTypeEn.get(name)).replace(/^ลา(?=.)/, '').replace(/^[เแโใไ]/, '')[0]
  const mark = (tone, text) => <i className={`rpt-mark rpt-ring--${tone}`}>{text}</i>
  const buildCalendar = () => {
    const [year, month] = report.month.split('-').map(Number)
    const dates = Array.from({ length: new Date(year, month, 0).getDate() }, (_, index) => {
      const day = index + 1
      const iso = `${report.month}-${String(day).padStart(2, '0')}`
      const date = new Date(year, month - 1, day)
      return {
        iso,
        day,
        weekday: new Intl.DateTimeFormat(activeLocale(), { weekday: 'narrow' }).format(date),
        off: date.getDay() % 6 === 0 || report.holidays.some((holiday) => holiday.date === iso),
      }
    })
    const cell = (day) => {
      if (!day) return { off: true }
      if (['late', 'half', 'absent'].includes(day.code)) return mark(day.code, t(`mark.${day.code}`))
      if (day.code === 'leave') return mark('leave', leaveMark(day.leave_type))
      if (day.code === 'ok') return day.early ? mark('muted', t('mark.early')) : <Dot tone="ok" />
      return null
    }
    const usedLeaves = [...new Set(people.flatMap((person) => Object.values(person.days).map((day) => day.leave_type)).filter(Boolean))]
    return table(
      'calendar',
      'section.calendar',
      [
        col(t('employee'), '128px'),
        ...dates.map(({ iso, day, weekday, off }) => ({ key: iso, label: <>{day}<br />{weekday}</>, className: off ? 'rpt-off' : undefined })),
      ],
      people.map((person) => [person.name, ...dates.map(({ iso }) => cell(person.days[iso]))]),
      {
        tableClass: 'rpt-cal',
        extra: (
          <div className="rpt-legend">
            <span><Dot tone="ok" />{t('status.ok')}</span>
            {['late', 'half', 'absent'].map((key) => <span key={key}>{mark(key, t(`mark.${key}`))}{t(`status.${key}`)}</span>)}
            {usedLeaves.map((name) => <span key={name}>{mark('leave', leaveMark(name))}{leaveName(name, leaveTypeEn.get(name))}</span>)}
            <span>{mark('muted', t('mark.early'))}{t('status.early')}</span>
          </div>
        ),
      },
    )
  }

  // ---------- Performance ----------
  const joinedIds = new Set(report.staff.changes.filter((change) => change.kind === 'joined').map((change) => change.employee.id))
  const delta = (person) => {
    if (person.score == null || person.previous_score == null) {
      return joinedIds.has(person.id) ? <span className="rpt-quiet">{t('newThisMonth')}</span> : DASH
    }
    const diff = Math.round((person.score - person.previous_score) * 10) / 10
    return diff === 0 ? <span className="rpt-quiet">{t('unchanged')}</span> : `${diff > 0 ? '▲' : '▼'} ${score(Math.abs(diff))}`
  }
  const criterionLabel = (key) => t(`criterion.${key}`)
  const pointMeter = (person, key) =>
    person.points ? <Meter value={person.points[key]} max={rules.weights[key]} label={score(person.points[key])} /> : DASH
  const levelRange = (level) => {
    if (!rules) return DASH
    const { excellent, good } = rules.levels
    if (level === 'excellent') return t('range.from', { value: number(excellent) })
    return level === 'good' ? `${score(good)}–${score(excellent - 0.1)}` : t('range.below', { value: number(good) })
  }
  const deductions = (person) => chips([...lateChips(person), [t('missingPunch'), 'muted', person.missing_punch]]) ?? DASH
  const scored = people.filter((person) => person.score != null)
  const ranked = [...scored].sort((a, b) => b.score - a.score || a.code.localeCompare(b.code))
  const companyAverage = average(people.map((person) => person.score))
  const picked = performancePeopleOf(report).filter((person) => !employeeIds || employeeIds.includes(person.id))
  const pickedRanked = ranked.filter((person) => picked.includes(person))

  const buildPerformance = () => {
    const improved = scored
      .filter((person) => person.previous_score != null && score(person.score - person.previous_score) > 0)
      .sort((a, b) => b.score - b.previous_score - (a.score - a.previous_score) || a.code.localeCompare(b.code))
      .slice(0, 3)
    const kpis = {
      key: 'performance',
      node: (
        <Kpis
          items={[
            {
              label: t('averageScore'),
              value: score(companyAverage),
              unit: '/ 100',
              note: compare(score(average(people.map((person) => person.previous_score)))),
            },
            ...LEVELS.map(([level, tone]) => ({
              label: t(`level.${level}`),
              value: rules ? scored.filter((person) => person.level === level).length : DASH,
              unit: t('unit.people'),
              tone,
              note: t('scoreRange', { range: levelRange(level) }),
            })),
          ]}
        />
      ),
    }
    const teamScores = table(
      'performance-teams',
      'teamAverage',
      [col(t('team')), col(t('averageScore'), '46%'), col(t('employee'), '20%', NUM)],
      report.teams.map((team) => [
        <b key="name">{team.name ?? t('noTeam')}</b>,
        team.score == null ? DASH : <Meter value={team.score} max={100} label={score(team.score)} />,
        persons(team.employees),
      ]),
    )
    const criteria = {
      key: 'performance-criteria',
      title: t('criteriaTitle'),
      node: (
        <>
          <table className="rpt-tight">
            <thead>
              <tr>
                <th style={{ width: '26%' }}>{t('criteria')}</th>
                <th>{t('method')}</th>
                <th className={NUM} style={{ width: '20%' }}>{t('fullScore')}</th>
              </tr>
            </thead>
            <tbody>
              {CRITERIA.map((key) => (
                <tr key={key}>
                  <td><b>{criterionLabel(key)}</b></td>
                  <td>{t(`criterionMethod.${key}`)}</td>
                  <td className={NUM}>{number(rules?.weights[key])}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="rpt-code rpt-note">{t('leaveNotDeducted')}</p>
        </>
      ),
    }
    const watched = ranked.filter((person) => person.level === 'watch').reverse()
    // รายชื่อยาวใช้เต็มความกว้าง ไม่เหลือที่ว่างครึ่งหน้าเมื่อต่อหน้าใหม่
    const longWatch = watched.length > 3
    const watch = table(
      'performance-watch',
      'watchTitle',
      [col(t('employee')), col(t('cause'), longWatch ? '56%' : '44%'), col(t('score'), longWatch ? '10%' : '15%', NUM)],
      watched.map((person) => [
        longWatch ? <PersonLine key="person" person={person} /> : <Person key="person" person={person} />,
        deductions(person),
        <b key="score">{score(person.score)}</b>,
      ]),
      longWatch ? tight : {},
    )
    const best = table(
      'performance-improved',
      'improvedTitle',
      [col(t('employee')), col(t('lastMonth'), '19%', NUM), col(t('thisMonth'), '16%', NUM), col(t('change'), '21%', NUM)],
      improved.map((person) => [
        <Person key="person" person={person} />,
        score(person.previous_score),
        <b key="score">{score(person.score)}</b>,
        delta(person),
      ]),
    )
    return longWatch
      ? [[[kpis]], [[teamScores], [criteria, best]], [[watch]]]
      : [[[kpis]], [[teamScores], [criteria]], [[watch], [best]]]
  }

  const performancePeople = table(
    'performance_people',
    'section.performance_people',
    [
      col(t('employee')),
      col(t('team'), '10%'),
      ...CRITERIA.map((key) => ({ key, label: `${criterionLabel(key)} (${number(rules?.weights[key])})`, width: '14.5%' })),
      col(t('totalScore'), '9%', NUM),
      col(t('versusLastMonth'), '12%', NUM),
      col(t('levelLabel'), '11%'),
    ],
    [...pickedRanked, ...picked.filter((person) => person.score == null)].map((person) => [
      <PersonLine key="person" person={person} />,
      person.team ?? DASH,
      ...CRITERIA.map((key) => pointMeter(person, key)),
      <b key="score">{score(person.score)}</b>,
      delta(person),
      levelChip(person.level),
    ]),
    { ...tight, extra: <Legend items={LEVELS.map(([level, tone]) => [tone, `${t(`level.${level}`)} ${levelRange(level)}`])} /> },
  )

  const buildSheet = (person) => {
    const id = `sheet-${person.id}`
    const teamScore = report.teams.find((team) => team.name === person.team)?.score
    const events = Object.entries(person.days)
      .filter(([, day]) => ['late', 'half', 'absent'].includes(day.code) || day.missing)
      .sort(([a], [b]) => a.localeCompare(b))
    // ใบสรุป 1 คนต้องจบใน 1 หน้า: รายการมากใช้แถวแน่น เกิน 8 รายการวาง 2 รายการต่อแถว
    // และเกิน 16 รายการให้ตารางรายการใช้ความสูงร่วมกับความเห็น
    const density = events.length > 3 ? tight : {}
    const paired = events.length > 8
    const crowded = events.length > 16
    const known = person.score_history.map((item) => item.score).filter((value) => value != null)
    const floor = Math.min(80, Math.floor(Math.min(...known) / 10) * 10)
    const stat = (label, value, unit) => (
      <div className="rpt-stat">
        <span>{label}</span>
        <b>{value}</b>
        {unit && <small>{unit}</small>}
      </div>
    )
    const profile = {
      key: `${id}-profile`,
      node: (
        <div className="rpt-card rpt-profile">
          <Person person={person} detail={[person.code, person.team].filter(Boolean).join(' · ')} />
          {stat(t('totalScore'), score(person.score), '/ 100')}
          {stat(t('versusLastMonth'), delta(person))}
          {stat(t('averageTeam'), score(teamScore))}
          {/* กรองทีมอยู่ ค่าเฉลี่ยที่มีเป็นของทีม ไม่ใช่ของบริษัท */}
          {!report.team && stat(t('averageCompany'), score(companyAverage))}
          {levelChip(person.level)}
        </div>
      ),
    }
    const points = table(
      `${id}-points`,
      'scoreByCriteria',
      [col(t('criteria')), col(t('score'), '50%'), col(t('full'), '14%', NUM)],
      CRITERIA.map((key) => [<b key="name">{criterionLabel(key)}</b>, pointMeter(person, key), number(rules?.weights[key])]),
      density,
    )
    const history = {
      key: `${id}-history`,
      title: t('scoreHistory'),
      node: (
        <MiniBars
          tone="ok"
          bars={person.score_history.map((item) => ({
            key: item.month,
            value: score(item.score),
            height: item.score == null ? 2 : 4 + ((item.score - floor) / (100 - floor)) * (crowded ? 36 : 64),
            label: shortMonth(item.month),
          }))}
        />
      ),
    }
    const eventCells = events.map(([date, day]) => [
      formatDate(date),
      <div key="items" className="rpt-chips">
        {day.code !== 'ok' && day.code !== 'none' && day.code !== 'leave' && <Chip tone={day.code}>{t(`status.${day.code}`)}</Chip>}
        {day.missing && <Chip tone="muted">{t('missingPunch')}</Chip>}
      </div>,
      day.check_in ?? DASH,
    ])
    const eventHeads = (side) =>
      [col(t('date'), paired ? '18.5%' : '30%'), col(t('item')), col(t('checkIn'), paired ? '12%' : '20%', NUM)].map((head, index) => ({
        ...head,
        key: `${side}-${index}`,
      }))
    const half = Math.ceil(eventCells.length / 2)
    const effects = paired
      ? table(
          `${id}-events`,
          'scoreEvents',
          [...eventHeads('left'), ...eventHeads('right')],
          eventCells.slice(0, half).map((cells, index) => [...cells, ...(eventCells[half + index] ?? ['', '', ''])]),
          density,
        )
      : table(`${id}-events`, 'scoreEvents', eventHeads('left'), eventCells, density)
    const facts = table(
      `${id}-facts`,
      'supportingData',
      [col(t('item')), col(t('amount'), '34%', NUM)],
      [
        [t('came'), t('unit.daysValue', { count: `${number(person.came)} / ${number(person.workdays)}` })],
        [t('lateYtd'), times(person.late_ytd)],
        [t('approvedLeaveInMonth'), days(person.leave)],
        [t('averageCheckIn'), person.avg_in ? t('unit.clock', { time: person.avg_in }) : DASH],
      ],
      density,
    )
    const comment = { key: `${id}-comment`, title: t('leadComment'), node: <div className="rpt-comment" /> }
    const details = crowded ? [[[points, facts, comment], [history, effects]]] : [[[points], [history]], [[effects], [facts]], [[comment]]]
    return {
      key: id,
      title: t('sheetTitle', { month: monthLabel(report.month) }),
      large: true,
      bands: [[[profile]], ...details, [[signature(`${id}-sign`, ['signEmployee', 'signLead'])]]],
    }
  }
  const signature = (key, labels) => ({
    key,
    node: <div className="rpt-sign">{labels.map((label) => <div key={label}>{t(label)}</div>)}</div>,
  })

  // ---------- การลา ----------
  const quotaCell = (quota) =>
    quota ? (
      <Meter
        value={quota.total - quota.remaining}
        max={quota.total}
        tone="leave"
        label={`${number(quota.remaining)} / ${number(quota.total)}`}
      />
    ) : (
      <span className="rpt-quiet">{t('noQuota')}</span>
    )
  const quotas = table(
    'quotas',
    'section.quotas',
    [col(t('employee')), col(t('personalLeave'), '23%'), col(t('annualLeave'), '23%'), col(t('sickUsed'), '16%', NUM)],
    report.quotas.map((item) => [<PersonLine key="person" person={item.employee} />, quotaCell(item.personal), quotaCell(item.annual), days(item.sick_used)]),
    tight,
  )
  const leaves = table(
    'leaves',
    'section.leaves',
    [col(t('employee')), col(t('type'), '19%'), col(t('date'), '34%'), col(t('amount'), '14%', NUM)],
    report.leaves.map((item) => [
      <PersonLine key="person" person={item.employee} />,
      leaveName(item.type, item.type_en),
      item.start === item.end ? formatDate(item.start) : `${formatDate(item.start)} – ${formatDate(item.end)}`,
      days(item.days),
    ]),
    tight,
  )
  const leaveTypes = table(
    'leave_types',
    'leaveByType',
    [col(t('type')), col(t('employee'), '20%', NUM), col(t('paid'), '20%', NUM), col(t('unpaid'), '24%', NUM)],
    report.leave_types.map((type) => [leaveName(type.name, type.name_en), persons(type.employees), days(type.paid_days), days(type.unpaid_days)]),
    tight,
  )

  // ---------- คำขอและการอนุมัติ ----------
  // unknown = ระบบไม่ได้เก็บเวลาเดิมไว้ ต่างจากไม่ได้ลงเวลา
  const timeText = (time, unknown) => time ?? (unknown ? DASH : t('noTime'))
  const requests = [
    has('approvals') &&
      table(
        'approvals',
        'section.approvals',
        [
          col(t('requestType')),
          col(t('share'), '34%'),
          col(t('submitted'), '10%', NUM),
          col(t('requestStatus.approved'), '10%', NUM),
          col(t('requestStatus.rejected'), '11%', NUM),
          col(t('avgDecision'), '15%', NUM),
        ],
        report.approvals.map((item) => [
          <b key="type">{t(`requestTypes.${item.type}`)}</b>,
          <Bar key="bar" parts={[['ok', item.approved], ['absent', item.rejected], [null, item.pending]]} />,
          item.submitted,
          item.approved,
          item.rejected,
          item.avg_decision_days == null ? DASH : t('unit.daysValue', { count: score(item.avg_decision_days) }),
        ]),
        { extra: <Legend items={[['ok', t('requestStatus.approved')], ['absent', t('requestStatus.rejected')]]} /> },
      ),
    has('corrections') &&
      table(
        'corrections',
        'section.corrections',
        [col(t('employee')), col(t('date'), '14%'), col(t('oldTime'), '16%'), col(t('newTime'), '16%'), col(t('result'), '18%')],
        report.corrections.map((item) => [
          <PersonLine key="person" person={item.employee} />,
          formatDate(item.date),
          `${timeText(item.old_in, item.old_in_unknown)} / ${timeText(item.old_out, item.old_out_unknown)}`,
          `${timeText(item.new_in)} / ${timeText(item.new_out)}`,
          requestStatus(item.status),
        ]),
      ),
    has('early_leaves') &&
      table(
        'early_leaves',
        'section.early_leaves',
        [col(t('employee')), col(t('date'), '14%'), col(t('leaveTime'), '32%'), col(t('result'), '18%')],
        report.early_leaves.map((item) => [
          <PersonLine key="person" person={item.employee} />,
          formatDate(item.date),
          item.leave_time ? t('unit.clock', { time: item.leave_time }) : DASH,
          requestStatus(item.status),
        ]),
      ),
  ].filter(Boolean)

  // ---------- บุคลากร ----------
  const { staff } = report
  const staffKpis = has('staff') && {
    key: 'staff-kpis',
    node: (
      <Kpis
        items={['opening', 'joined', 'resigned', 'closing'].map((key) => ({ label: t(`staffKpi.${key}`), value: staff[key], unit: t('unit.people') }))}
      />
    ),
  }
  const staffChanges = table(
    'staff',
    'section.staff',
    [col(t('employee')), col(t('item'), '24%'), col(t('effectiveDate'), '24%')],
    staff.changes.map((item) => [<PersonLine key="person" person={item.employee} />, t(`staffKpi.${item.kind}`), formatDate(item.date)]),
  )
  const probation = table(
    'probation',
    'section.probation',
    [col(t('employee')), col(t('dueDate'), '23%'), col(t('statusLabel'), '33%')],
    report.probation.map((item) => {
      const status = PROBATION_TONES[item.status] ? item.status : 'active'
      return [
        <PersonLine key="person" person={item.employee} />,
        item.due_date ? formatDate(item.due_date) : DASH,
        <Chip key="status" tone={PROBATION_TONES[status] ?? (item.kind === 'internship' ? 'leave' : 'late')}>{t(`${item.kind}Status.${status}`)}</Chip>,
      ]
    }),
  )
  const holidays = table(
    'holidays',
    'holidaysTitle',
    [col(t('date'), '26%'), col(t('holiday'))],
    report.holidays.map((item) => [formatDate(item.date), (lang === 'en' && item.name_en) || item.name]),
  )
  const birthdays = table(
    'birthdays',
    'birthdaysTitle',
    [col(t('date'), '26%'), col(t('employee'))],
    report.birthdays.map((item) => [
      `${String(item.day).padStart(2, '0')}/${String(item.month).padStart(2, '0')}`,
      <PersonLine key="person" person={item.employee} />,
    ]),
  )

  // ---------- ทรัพย์สิน ----------
  const { assets } = report
  const items = (value) => t('unit.itemsValue', { count: value })
  const mostAssets = Math.max(1, ...assets.by_team.map((team) => team.count))
  const assetKpis = has('assets_held') && {
    key: 'asset-kpis',
    node: (
      <Kpis
        items={[['total'], ['in_use', 'ok'], ['available', 'leave'], ['repair', 'late']].map(([key, tone]) => ({
          label: t(`assetKpi.${key}`),
          value: assets[key],
          unit: t('unit.items'),
          tone,
        }))}
      />
    ),
  }
  const assetsHeld = table(
    'assets_held',
    'assetsByTeam',
    [col(t('team')), col(t('share'), '46%'), col(t('amount'), '22%', NUM)],
    assets.by_team.map((team) => [
      <b key="name">{team.name ?? t('noTeam')}</b>,
      <Bar key="bar" parts={[['ok', team.count], [null, mostAssets - team.count]]} />,
      items(team.count),
    ]),
  )
  const warranty = table(
    'warranty',
    'section.warranty',
    [col(t('asset')), col(t('assetCode'), '24%'), col(t('warrantyEnd'), '27%')],
    report.warranty.map((item) => [item.name, item.code, formatDate(item.warranty_end)]),
  )
  const assetRequests = table(
    'asset_requests',
    'assetRequestsTitle',
    [col(t('employee')), col(t('type'), '14%'), col(t('asset'), '26%'), col(t('submittedDate'), '14%'), col(t('result'), '18%')],
    report.asset_requests.map((item) => [
      <PersonLine key="person" person={item.employee} />,
      t(`assetRequestType.${item.type}`),
      item.asset ?? DASH,
      formatDate(item.date),
      requestStatus(item.status),
    ]),
  )

  // band 2 คอลัมน์ที่เลือกไว้ฝั่งเดียวใช้เต็มความกว้าง
  const band = (...columns) => {
    const filled = columns.map((column) => column.filter(Boolean)).filter((column) => column.length)
    return filled.length ? [filled] : []
  }
  const chapters = [
    { key: 'overview', bands: band(overview) },
    { key: 'people', bands: has('people') ? band([peopleTable]) : [] },
    { key: 'performance', bands: has('performance') ? buildPerformance() : [] },
    { key: 'performance_people', bands: has('performance_people') ? band([performancePeople]) : [] },
    { key: 'calendar', bands: has('calendar') ? band([buildCalendar()]) : [] },
    { key: 'time', bands: band([has('avg_times') && avgTimes], [has('late_absent') && lateAbsent, has('exemptions') && exemptions]) },
    { key: 'leave', bands: band([has('quotas') && quotas], has('leaves') ? [leaves, leaveTypes] : []) },
    { key: 'requests', bands: band(requests) },
    {
      key: 'staff',
      bands: [
        ...band([staffKpis]),
        ...band([has('staff') && staffChanges, has('probation') && probation], has('holidays') ? [holidays, birthdays] : []),
      ],
    },
    {
      key: 'assets',
      bands: [
        ...band([assetKpis]),
        ...band([has('assets_held') && assetsHeld], [has('warranty') && warranty]),
        ...band([has('asset_requests') && assetRequests]),
      ],
    },
  ]
    .filter((chapter) => chapter.bands.length)
    .map((chapter, index) => ({ ...chapter, title, large: index === 0, issuer: index === 0 }))
  if (chapters.length) chapters.at(-1).bands.push([[signature('signature', ['signPreparer', 'signReviewer'])]])

  return has('performance_sheets') ? [...chapters, ...picked.filter((person) => person.score != null).map(buildSheet)] : chapters
}
