import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getOrganizationChart, normalizeOrgChartError } from '../../api/orgChart.js'
import { EmployeeAvatar, ErrorMessage, InternTag, LoadingState, SelectDropdown, StatusBadge } from '../../components/common/index.js'
import { ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useAutoRefresh from '../../hooks/useAutoRefresh.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import './orgChart.css'

const OrgChartEditor = lazy(() => import('../../components/orgChart/OrgChartEditor.jsx'))

const VISIBLE_MEMBERS_BEFORE_SCROLL = 3

function formatUpdatedTime(iso, lang) {
  if (!iso) return ''
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'th-TH', {
      hour: '2-digit',
      minute: '2-digit',
      day: 'numeric',
      month: 'short',
    }).format(new Date(iso))
  } catch {
    return ''
  }
}

function matchesSearch(person, rawQuery, teamName = '') {
  const needle = rawQuery.trim().toLowerCase()
  if (!needle) return false
  const internMatch = person.is_intern && (needle.includes('intern') || needle.includes('ฝึกงาน'))
  return (
    internMatch ||
    String(person.full_name || '').toLowerCase().includes(needle) ||
    String(person.full_name_en || '').toLowerCase().includes(needle) ||
    String(person.employee_code || '').toLowerCase().includes(needle) ||
    String(person.position_name || '').toLowerCase().includes(needle) ||
    String(person.role || '').toLowerCase().includes(needle) ||
    String(teamName || '').toLowerCase().includes(needle)
  )
}

function getRoleBadgeVariant(role) {
  if (role === ROLES.SA) return 'warning'
  return 'neutral'
}

function MembersBranch({ group, query, personIndex, onSelectPerson, justDraggedRef, t }) {
  const scrollRef = useRef(null)
  const [maxHeight, setMaxHeight] = useState(null)
  const [atBottom, setAtBottom] = useState(false)
  const [captionText, setCaptionText] = useState('')
  const isScrollable = group.members.length > VISIBLE_MEMBERS_BEFORE_SCROLL

  const updateScrollInfo = useCallback(() => {
    const box = scrollRef.current
    if (!box || !isScrollable) return
    const total = group.members.length
    const maxScroll = Math.max(0, box.scrollHeight - box.clientHeight)
    const bottom = box.scrollTop >= maxScroll - 2
    setAtBottom(bottom)

    const rows = box.querySelectorAll('.orgc-member-row')
    if (box.scrollTop <= 2) {
      setCaptionText(t('orgChart.showingTop', { shown: VISIBLE_MEMBERS_BEFORE_SCROLL, total }))
      return
    }
    let first = 1
    let last = Math.min(VISIBLE_MEMBERS_BEFORE_SCROLL, total)
    rows.forEach((row, idx) => {
      const top = row.offsetTop
      const end = top + row.offsetHeight
      if (end > box.scrollTop + 12 && top < box.scrollTop + box.clientHeight - 12) {
        if (first === 1 && idx > 0 && rows[0].offsetTop + rows[0].offsetHeight <= box.scrollTop + 12) {
          first = idx + 1
        }
        last = idx + 1
      }
    })
    setCaptionText(
      bottom
        ? t('orgChart.viewingAllDone', { from: first, to: total, total })
        : t('orgChart.viewingRange', { from: first, to: last, total }),
    )
  }, [group.members.length, isScrollable, t])

  useEffect(() => {
    const box = scrollRef.current
    if (!box || !isScrollable) return
    const measure = () => {
      const rows = box.querySelectorAll('.orgc-member-row')
      if (rows.length > VISIBLE_MEMBERS_BEFORE_SCROLL) {
        const firstTop = rows[0].getBoundingClientRect().top
        const thirdBottom = rows[VISIBLE_MEMBERS_BEFORE_SCROLL - 1].getBoundingClientRect().bottom
        const h = Math.ceil(thirdBottom - firstTop) + 2
        if (h > 60) setMaxHeight(h)
      }
      updateScrollInfo()
    }
    const raf = requestAnimationFrame(measure)
    window.addEventListener('resize', measure)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', measure)
    }
  }, [group.members.length, isScrollable, updateScrollInfo])

  useEffect(() => {
    if (!query.trim() || !scrollRef.current || !isScrollable) return
    const hit = scrollRef.current.querySelector('.is-match')
    const row = hit?.closest('.orgc-member-row')
    if (row) {
      scrollRef.current.scrollTop = Math.max(0, row.offsetTop - 4)
      updateScrollInfo()
    }
  }, [query, isScrollable, updateScrollInfo])

  const hasQuery = query.trim().length > 0

  return (
    <div className="orgc-members">
      <div className="orgc-members__wrap">
        <div
          ref={scrollRef}
          className={`orgc-members__scroll ${isScrollable ? 'is-scrollable' : ''}`}
          style={isScrollable && maxHeight ? { maxHeight } : undefined}
          onScroll={updateScrollInfo}
        >
          <div className="orgc-members__list">
            {group.members.map((member) => {
              const rec = personIndex.get(member.id) || member
              const isHit = hasQuery && matchesSearch(rec, query, group.title)
              const cls = `orgc-member-card ${hasQuery ? (isHit ? 'is-match' : 'is-dimmed') : ''}`
              return (
                <div key={member.id} className="orgc-member-row">
                  <button
                    type="button"
                    className={cls}
                    onClick={() => {
                      if (justDraggedRef?.current) return
                      onSelectPerson(member.id)
                    }}
                  >
                    <EmployeeAvatar employeeId={member.id} name={member.full_name} size="sm" />
                    <div className="orgc-meta">
                      <div className="orgc-name">{member.full_name}</div>
                      <div className="orgc-pos">{member.position_name || member.employee_code}</div>
                      <div className="orgc-badges">
                        {member.is_intern ? (
                          <InternTag />
                        ) : (
                          member.role && (
                            <StatusBadge
                              variant={getRoleBadgeVariant(member.role)}
                              label={member.role}
                            />
                          )
                        )}
                      </div>
                    </div>
                  </button>
                </div>
              )
            })}
          </div>
        </div>
        {isScrollable && (
          <div className={`orgc-members__fade ${atBottom ? '' : 'is-visible'}`} aria-hidden="true" />
        )}
      </div>
      {isScrollable && captionText && (
        <div className="orgc-scroll-caption">{captionText}</div>
      )}
    </div>
  )
}

function TeamBranch({
  group,
  query,
  isCollapsed,
  onToggleCollapse,
  personIndex,
  onSelectPerson,
  justDraggedRef,
  t,
}) {
  const hasQuery = query.trim().length > 0
  const leadHit = group.lead && hasQuery && matchesSearch(personIndex.get(group.lead.id) || group.lead, query, group.title)

  return (
    <div className="orgc-team-wrap">
      <div className={`orgc-team-card ${group.isUnassigned ? 'orgc-team-card--unassigned' : ''}`}>
        <div className="orgc-team-band">
          <span className="orgc-team-title">
            <span className={`orgc-team-dot ${group.isUnassigned ? 'orgc-team-dot--neutral' : ''}`} />
            <span>{group.title}</span>
          </span>
          <span className="orgc-team-count">{t('orgChart.peopleCount', { count: group.totalCount })}</span>
        </div>

        {group.lead ? (
          <button
            type="button"
            className={`orgc-lead-btn ${hasQuery ? (leadHit ? 'is-match' : 'is-dimmed') : ''}`}
            onClick={() => {
              if (justDraggedRef?.current) return
              onSelectPerson(group.lead.id)
            }}
          >
            <EmployeeAvatar employeeId={group.lead.id} name={group.lead.full_name} size="md" />
            <div className="orgc-meta">
              <div className="orgc-name">{group.lead.full_name}</div>
              <div className="orgc-pos">{group.lead.position_name || group.lead.employee_code}</div>
              <div className="orgc-badges">
                {group.lead.is_intern ? (
                  <InternTag />
                ) : (
                  group.lead.role && (
                    <StatusBadge
                      variant={getRoleBadgeVariant(group.lead.role)}
                      label={group.lead.role}
                    />
                  )
                )}
              </div>
            </div>
          </button>
        ) : (
          <div className="orgc-empty-lead">
            <StatusBadge
              variant={group.isUnassigned ? 'warning' : 'neutral'}
              label={group.isUnassigned ? t('orgChart.unassignedBadge') : t('orgChart.noLeadTitle')}
            />
            <span>{group.isUnassigned ? t('orgChart.unassignedDesc') : t('orgChart.noLeadDesc')}</span>
          </div>
        )}
      </div>

      {group.members.length > 0 && (
        <button
          type="button"
          className="orgc-branch-toggle"
          aria-label={isCollapsed ? t('orgChart.expandBranch') : t('orgChart.collapseBranch')}
          onClick={(e) => {
            e.stopPropagation()
            if (justDraggedRef?.current) return
            onToggleCollapse(group.id)
          }}
        >
          {isCollapsed ? '+' : '−'}
        </button>
      )}

      {!isCollapsed && group.members.length > 0 && (
        <MembersBranch
          group={group}
          query={query}
          personIndex={personIndex}
          onSelectPerson={onSelectPerson}
          justDraggedRef={justDraggedRef}
          t={t}
        />
      )}
    </div>
  )
}

/** embedded = แสดงในการ์ดของ Dashboard · renderHeader(ปุ่มพับทีม) = หัวการ์ด · open = การ์ดเปิดอยู่หรือไม่ */
export default function OrgChartPage({ embedded = false, open = true, renderHeader, initialCompanyId = '' }) {
  const { role } = useAuth()
  const { t, lang } = useLang()
  const isSuperAdmin = role === ROLES.SA

  const [selectedCompanyId, setSelectedCompanyId] = useState(initialCompanyId)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState(null)
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState(() => new Set())
  const [activePersonId, setActivePersonId] = useState(null)
  const [copiedEmail, setCopiedEmail] = useState(false)
  const [editing, setEditing] = useState(false)

  const stageRef = useRef(null)
  const scrollRef = useRef(null)
  const trackRef = useRef(null)
  const busRef = useRef(null)
  const justDraggedRef = useRef(false)
  const dragStateRef = useRef({ active: false, startX: 0, startScrollLeft: 0 })

  const [overflowState, setOverflowState] = useState({ hasOverflow: false, atLeft: true, atRight: true })

  useBodyScrollLock(activePersonId !== null)

  const loadChart = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true)
    else setLoading(true)
    setError(null)
    try {
      const result = await getOrganizationChart({
        company_id: isSuperAdmin ? selectedCompanyId : '',
      })
      setData(result)
      if (isSuperAdmin && !selectedCompanyId && result?.company?.id) {
        setSelectedCompanyId(String(result.company.id))
      }
    } catch (err) {
      setError(normalizeOrgChartError(err))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [isSuperAdmin, selectedCompanyId])

  useEffect(() => {
    loadChart()
  }, [loadChart])

  // ระหว่างแก้ไขไม่โหลดซ้ำ ข้อมูลของหน้าแก้ไขต้องคงเดิมจนกว่าจะบันทึก
  useAutoRefresh(() => (editing ? undefined : loadChart({ silent: true })), 60000)

  const companyName = useMemo(() => {
    if (!data?.company) return ''
    return data.company.branch ? `${data.company.name} — ${data.company.branch}` : data.company.name
  }, [data])

  const companyOptions = useMemo(
    () =>
      (data?.companies || []).map((c) => ({
        value: String(c.id),
        label: c.branch ? `${c.name} — ${c.branch}` : c.name,
      })),
    [data],
  )

  const groups = useMemo(() => {
    if (!data) return []
    const teamGroups = (data.teams || []).map((team) => ({
      id: `team-${team.id}`,
      title: team.name,
      lead: team.lead || null,
      members: team.members || [],
      totalCount: (team.members?.length || 0) + (team.lead ? 1 : 0),
      isUnassigned: false,
    }))

    if ((data.unassigned || []).length > 0) {
      teamGroups.push({
        id: 'unassigned',
        title: t('orgChart.unassignedTitle'),
        lead: null,
        members: data.unassigned,
        totalCount: data.unassigned.length,
        isUnassigned: true,
      })
    }
    return teamGroups
  }, [data, t])

  const personIndex = useMemo(() => {
    const map = new Map()
    if (!data) return map
    const execs = data.executives || []
    const primaryExec = execs[0] || null

    execs.forEach((emp) => {
      map.set(emp.id, {
        ...emp,
        teamTitle: t('orgChart.executiveLabel'),
        companyName,
        managerId: null,
        managerName: '—',
      })
    })

    groups.forEach((group) => {
      if (group.lead && !map.has(group.lead.id)) {
        map.set(group.lead.id, {
          ...group.lead,
          teamTitle: group.title,
          companyName,
          managerId: primaryExec?.id ?? null,
          managerName: primaryExec?.full_name || '—',
        })
      }
      group.members.forEach((member) => {
        map.set(member.id, {
          ...member,
          teamTitle: group.title,
          companyName,
          managerId: group.lead?.id ?? primaryExec?.id ?? null,
          managerName: group.lead?.full_name || primaryExec?.full_name || '—',
        })
      })
    })

    return map
  }, [data, groups, companyName, t])

  const matchInfo = useMemo(() => {
    const trimmed = query.trim()
    if (!trimmed || !data) return { count: 0, matchedGroups: new Set() }
    let count = 0
    const matchedGroups = new Set()

    ;(data.executives || []).forEach((emp) => {
      if (matchesSearch(emp, trimmed, t('orgChart.executiveLabel'))) count += 1
    })

    groups.forEach((group) => {
      let groupHit = false
      if (group.lead && matchesSearch(group.lead, trimmed, group.title)) {
        count += 1
        groupHit = true
      }
      group.members.forEach((member) => {
        if (matchesSearch(member, trimmed, group.title)) {
          count += 1
          groupHit = true
        }
      })
      if (groupHit) matchedGroups.add(group.id)
    })

    return { count, matchedGroups }
  }, [query, data, groups, t])

  const updateBusAndOverflow = useCallback(() => {
    const stage = stageRef.current
    const scrollEl = scrollRef.current
    const track = trackRef.current
    const bus = busRef.current
    if (!stage || !scrollEl || !track || !bus || stage.offsetParent === null) return

    const stageRect = stage.getBoundingClientRect()
    const stageW = stageRect.width
    const centerX = stageW / 2
    const cols = track.querySelectorAll('.orgc-team-col')

    if (cols.length > 0) {
      const firstRect = cols[0].getBoundingClientRect()
      const lastRect = cols[cols.length - 1].getBoundingClientRect()
      const firstCenter = Math.max(0, Math.min(stageW, firstRect.left + firstRect.width / 2 - stageRect.left))
      const lastCenter = Math.max(0, Math.min(stageW, lastRect.left + lastRect.width / 2 - stageRect.left))
      const left = Math.min(firstCenter, centerX)
      const right = Math.max(lastCenter, centerX)
      bus.style.left = `${left}px`
      bus.style.width = `${Math.max(2, right - left)}px`
    } else {
      bus.style.left = `${centerX}px`
      bus.style.width = '0px'
    }

    const maxScroll = Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth)
    setOverflowState({
      hasOverflow: maxScroll > 2,
      atLeft: scrollEl.scrollLeft <= 2,
      atRight: scrollEl.scrollLeft >= maxScroll - 2,
    })
  }, [])

  const centerTrack = useCallback((behavior = 'smooth') => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ left: Math.max(0, (el.scrollWidth - el.clientWidth) / 2), behavior })
    setTimeout(updateBusAndOverflow, 200)
  }, [updateBusAndOverflow])

  // ผังถูกสร้างใหม่หลังโหลดเสร็จ ปิดหน้าแก้ไข หรือล้างคำค้นหา ต้องคำนวณเส้นเชื่อมและเฝ้าขนาดใหม่ทุกครั้ง
  const stageVisible = open && !editing && !loading && Boolean(data) && !(query.trim() && matchInfo.count === 0)

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      centerTrack('auto')
      updateBusAndOverflow()
    })
    return () => cancelAnimationFrame(raf)
  }, [groups.length, collapsed, data?.company?.id, stageVisible, centerTrack, updateBusAndOverflow])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => updateBusAndOverflow())
    ro.observe(stage)
    window.addEventListener('resize', updateBusAndOverflow)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', updateBusAndOverflow)
    }
  }, [stageVisible, updateBusAndOverflow])

  useEffect(() => {
    if (!query.trim() || !scrollRef.current || !trackRef.current) return
    const firstHit = trackRef.current.querySelector('.is-match')
    const col = firstHit?.closest('.orgc-team-col')
    if (col) {
      scrollRef.current.scrollTo({
        left: Math.max(0, col.offsetLeft + col.offsetWidth / 2 - scrollRef.current.clientWidth / 2),
        behavior: 'smooth',
      })
    }
  }, [query])

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setActivePersonId(null)
    }
    if (activePersonId !== null) {
      window.addEventListener('keydown', onKeyDown)
      return () => window.removeEventListener('keydown', onKeyDown)
    }
    return undefined
  }, [activePersonId])

  const handleToggleCollapse = (groupId) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(groupId)) next.delete(groupId)
      else next.add(groupId)
      return next
    })
  }

  const handleMouseDown = (e) => {
    if (e.target.closest('.orgc-members__scroll.is-scrollable, .orgc-branch-toggle')) return
    const el = scrollRef.current
    if (!el) return
    dragStateRef.current = {
      active: true,
      startX: e.pageX - el.offsetLeft,
      startScrollLeft: el.scrollLeft,
    }
    justDraggedRef.current = false
    el.classList.add('is-dragging')
  }

  useEffect(() => {
    const onMove = (e) => {
      if (!dragStateRef.current.active || !scrollRef.current) return
      const delta = e.pageX - scrollRef.current.offsetLeft - dragStateRef.current.startX
      if (Math.abs(delta) > 5) justDraggedRef.current = true
      scrollRef.current.scrollLeft = dragStateRef.current.startScrollLeft - delta
    }
    const onUp = () => {
      if (!dragStateRef.current.active) return
      dragStateRef.current.active = false
      scrollRef.current?.classList.remove('is-dragging')
      setTimeout(() => {
        justDraggedRef.current = false
      }, 50)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [])

  const handleCopyEmail = async (email) => {
    if (!email) return
    try {
      await navigator.clipboard.writeText(email)
      setCopiedEmail(true)
      setTimeout(() => setCopiedEmail(false), 1800)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = email
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      try {
        document.execCommand('copy')
        setCopiedEmail(true)
        setTimeout(() => setCopiedEmail(false), 1800)
      } catch {
        // noop
      }
      document.body.removeChild(ta)
    }
  }

  const activePerson = activePersonId !== null ? personIndex.get(activePersonId) : null
  const hasQuery = query.trim().length > 0
  const totalActive = data?.summary?.total_active ?? 0
  const executives = data?.executives || []

  const renderExecutiveCards = () => {
    if (executives.length === 0) {
      return (
        <div className="orgc-ceo-card orgc-ceo-card--static">
          <div className="orgc-ceo-card__top">
            <span className="orgc-ceo-badge">{t('orgChart.noExecutiveRoot')}</span>
            <span className="orgc-ceo-total">{t('orgChart.peopleCount', { count: totalActive })}</span>
          </div>
          <div className="orgc-ceo-name">{companyName || t('orgChart.pageTitle')}</div>
          <div className="orgc-ceo-pos">{t('orgChart.pageSubtitle')}</div>
        </div>
      )
    }

    return (
      <div className="orgc-exec-row">
        {executives.map((exec) => {
          const isHit = hasQuery && matchesSearch(exec, query, t('orgChart.executiveLabel'))
          return (
            <button
              key={exec.id}
              type="button"
              className={`orgc-ceo-card ${hasQuery ? (isHit ? 'is-match' : 'is-dimmed') : ''}`}
              onClick={() => setActivePersonId(exec.id)}
            >
              <div className="orgc-ceo-card__top">
                <span className="orgc-ceo-badge">★ {t('orgChart.ceoBadge')}</span>
                <span className="orgc-ceo-total">{t('orgChart.peopleCount', { count: totalActive })}</span>
              </div>
              <div className="orgc-ceo-card__body">
                <EmployeeAvatar employeeId={exec.id} name={exec.full_name} size="md" />
                <div className="orgc-meta">
                  <div className="orgc-ceo-name">{exec.full_name}</div>
                  <div className="orgc-ceo-pos">{exec.position_name || exec.employee_code}</div>
                  <div className="orgc-ceo-company">{companyName}</div>
                </div>
              </div>
            </button>
          )
        })}
      </div>
    )
  }

  const allCollapsed = groups.length > 0 && groups.every((g) => collapsed.has(g.id))
  const collapseButton = (
    <button
      type="button"
      className="orgc-btn orgc-fold-btn"
      onClick={() => setCollapsed(new Set(allCollapsed ? [] : groups.map((g) => g.id)))}
      disabled={groups.length === 0}
    >
      {allCollapsed ? t('orgChart.expandAll') : t('orgChart.collapseAll')}
    </button>
  )

  if (editing) {
    return (
      <Suspense fallback={<LoadingState />}>
        <OrgChartEditor
          companyId={String(data?.company?.id ?? '')}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            loadChart()
          }}
        />
      </Suspense>
    )
  }

  return (
    <div className={`orgc-page${embedded ? ' orgc-page--embedded' : ''}`}>
      {renderHeader?.(collapseButton)}
      {error && <ErrorMessage error={error} showCode onRetry={() => loadChart()} />}

      {open && <section className="orgc-card" aria-label={t('orgChart.pageTitle')}>
        {!embedded && <div className="orgc-toolbar">
          <div className="orgc-toolbar__left">
            {isSuperAdmin && companyOptions.length > 1 && (
              <div className="orgc-company-select">
                <SelectDropdown
                  value={selectedCompanyId}
                  onChange={(e) => {
                    setSelectedCompanyId(e.target.value)
                    setCollapsed(new Set())
                  }}
                  aria-label={t('orgChart.companyAria')}
                >
                  {companyOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </SelectDropdown>
              </div>
            )}

            <div className="orgc-search">
              <svg className="orgc-search__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.35-4.35" />
              </svg>
              <input
                type="text"
                className="orgc-search__input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('orgChart.searchPlaceholder')}
                aria-label={t('orgChart.searchPlaceholder')}
              />
              {hasQuery && (
                <button
                  type="button"
                  className="orgc-search__clear"
                  onClick={() => setQuery('')}
                  aria-label={t('orgChart.clearSearch')}
                >
                  ×
                </button>
              )}
            </div>

            {hasQuery && matchInfo.count > 0 && (
              <span className="orgc-match-pill">
                {t('orgChart.foundCount', { count: matchInfo.count })}
              </span>
            )}
          </div>

          <div className="orgc-toolbar__right">
            <div className="orgc-header__meta">
              {data?.updated_at && (
                <span className="orgc-updated">
                  {t('orgChart.updatedAt', { time: formatUpdatedTime(data.updated_at, lang) })}
                </span>
              )}
              <button
                type="button"
                className="orgc-btn orgc-refresh-btn"
                aria-label={t('orgChart.refresh')}
                onClick={() => loadChart({ silent: true })}
                disabled={refreshing || loading}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" />
                  <path d="M21 3v5h-5" />
                </svg>
                <span>{t('orgChart.refresh')}</span>
              </button>
            </div>
            {collapseButton}
            <button
              type="button"
              className="orgc-btn orgc-btn--icon orgc-center-btn"
              onClick={() => centerTrack('smooth')}
              title={t('orgChart.centerTrack')}
              aria-label={t('orgChart.centerTrack')}
              disabled={groups.length === 0}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
              </svg>
            </button>
            {data?.can_edit && (
              <button type="button" className="orgc-btn orgc-btn--primary" onClick={() => setEditing(true)}>
                {t('orgChart.editChart')}
              </button>
            )}
          </div>
        </div>}

        <div className="orgc-body">
          {loading ? (
            <LoadingState />
          ) : !data || totalActive === 0 ? (
            <div className="orgc-empty">
              <p className="orgc-empty__title">{t('orgChart.emptyTitle')}</p>
            </div>
          ) : (
            <div
              className={`orgc-stage-frame${data?.company?.logo_url ? ' orgc-stage-frame--has-logo' : ''}`}
              style={
                data?.company?.logo_url
                  ? { '--orgc-watermark': `url("${data.company.logo_url}")` }
                  : undefined
              }
            >
              {hasQuery && matchInfo.count === 0 ? (
                <div className="orgc-empty">
                  <p className="orgc-empty__title">{t('orgChart.noResults')}</p>
                  <button type="button" className="orgc-btn" onClick={() => setQuery('')}>
                    {t('orgChart.clearSearch')}
                  </button>
                </div>
              ) : (
                  <div ref={stageRef} className="orgc-stage">
                    <div className="orgc-exec-slot">
                      {renderExecutiveCards()}
                      {groups.length > 0 && <div className="orgc-ceo-stem" />}
                    </div>

                    {groups.length > 0 && (
                      <>
                        <div className="orgc-bus-wrap">
                          <div ref={busRef} className="orgc-bus-bar" />
                        </div>

                        <div className="orgc-teams-outer">
                          <div className={`orgc-fade orgc-fade--left ${overflowState.hasOverflow && !overflowState.atLeft ? 'is-visible' : ''}`} />
                          <div className={`orgc-fade orgc-fade--right ${overflowState.hasOverflow && !overflowState.atRight ? 'is-visible' : ''}`} />

                          {overflowState.hasOverflow && !overflowState.atLeft && (
                            <button
                              type="button"
                              className="orgc-nav-btn orgc-nav-btn--prev"
                              aria-label={t('orgChart.prevTeams')}
                              onClick={() => scrollRef.current?.scrollBy({ left: -276, behavior: 'smooth' })}
                            >
                              ‹
                            </button>
                          )}

                          {overflowState.hasOverflow && !overflowState.atRight && (
                            <button
                              type="button"
                              className="orgc-nav-btn orgc-nav-btn--next"
                              aria-label={t('orgChart.nextTeams')}
                              onClick={() => scrollRef.current?.scrollBy({ left: 276, behavior: 'smooth' })}
                            >
                              ›
                            </button>
                          )}

                          <div
                            ref={scrollRef}
                            className="orgc-teams-scroll"
                            onScroll={updateBusAndOverflow}
                            onMouseDown={handleMouseDown}
                          >
                            <div ref={trackRef} className="orgc-teams-track">
                              {groups.map((group) => {
                                const isCollapsed = hasQuery && matchInfo.matchedGroups.has(group.id)
                                  ? false
                                  : collapsed.has(group.id)
                                return (
                                  <div key={group.id} className="orgc-team-col">
                                    <div className="orgc-col-stem" />
                                    <TeamBranch
                                      group={group}
                                      query={query}
                                      isCollapsed={isCollapsed}
                                      onToggleCollapse={handleToggleCollapse}
                                      personIndex={personIndex}
                                      onSelectPerson={(id) => {
                                        setCopiedEmail(false)
                                        setActivePersonId(id)
                                      }}
                                      justDraggedRef={justDraggedRef}
                                      t={t}
                                    />
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </div>

              )}
            </div>
          )}
        </div>
      </section>}

      {/* ปิดแผนผังแล้วแสดงภาพรวมองค์กรจากข้อมูลชุดเดียวกับผัง (ผู้ใช้สั่ง 30 ธ.ค. 2569) */}
      {!open && loading && <LoadingState />}
      {!open && !loading && data && (
        <div className="orgc-sum">
          <dl className="orgc-sum-grid">
            {[
              [t('orgChart.summaryTotal'), t('orgChart.peopleCount', { count: totalActive })],
              [t('orgChart.summaryTeams'), data.summary?.teams_count ?? 0],
              [t('orgChart.summaryUnassigned'), t('orgChart.peopleCount', { count: data.summary?.unassigned_count ?? 0 })],
            ].map(([label, value]) => (
              <div key={label} className="orgc-sum-stat">
                <dt className="orgc-sum-stat__label">{label}</dt>
                <dd className="orgc-sum-stat__val">{value}</dd>
              </div>
            ))}
          </dl>
          <ul className="orgc-sum-teams" aria-label={t('orgChart.summaryTeamTop')}>
            {groups
              .filter((group) => !group.isUnassigned)
              .map((group) => (
                <li key={group.id} className="orgc-sum-chip">
                  <span>{group.title}</span>
                  <span className="orgc-sum-chip__count">{group.totalCount}</span>
                </li>
              ))}
          </ul>
        </div>
      )}

      {/* Employee Detail Modal (Work Email Only) */}
      {activePerson && (
        <div
          className="orgc-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="orgc-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActivePersonId(null)
          }}
        >
          <div className="orgc-modal">
            <div className="orgc-modal__head">
              <div className="orgc-modal__person">
                <EmployeeAvatar employeeId={activePerson.id} name={activePerson.full_name} size="lg" />
                <div className="orgc-meta">
                  <h2 id="orgc-modal-title" className="orgc-modal__name">{activePerson.full_name}</h2>
                  <div className="orgc-modal__pos">{activePerson.position_name || '-'}</div>
                  <div className="orgc-badges">
                    {activePerson.is_intern ? (
                      <InternTag />
                    ) : (
                      activePerson.role && (
                        <StatusBadge
                          variant={getRoleBadgeVariant(activePerson.role)}
                          label={activePerson.role}
                        />
                      )
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="orgc-modal__close"
                aria-label={t('common.close')}
                onClick={() => setActivePersonId(null)}
              >
                ×
              </button>
            </div>

            <div className="orgc-modal__body">
              <div className="orgc-detail-row">
                <span className="orgc-detail-label">{t('orgChart.lblCode')}</span>
                <span className="orgc-detail-value orgc-detail-mono">{activePerson.employee_code}</span>
              </div>
              <div className="orgc-detail-row">
                <span className="orgc-detail-label">{t('orgChart.lblTeam')}</span>
                <span className="orgc-detail-value">{activePerson.teamTitle}</span>
              </div>
              <div className="orgc-detail-row">
                <span className="orgc-detail-label">{t('orgChart.lblCompany')}</span>
                <span className="orgc-detail-value">{activePerson.companyName || '-'}</span>
              </div>
              <div className="orgc-detail-row">
                <span className="orgc-detail-label">{t('orgChart.lblManager')}</span>
                <span className="orgc-detail-value">
                  {activePerson.managerId ? (
                    <button
                      type="button"
                      className="orgc-manager-link"
                      onClick={() => {
                        setCopiedEmail(false)
                        setActivePersonId(activePerson.managerId)
                      }}
                    >
                      {activePerson.managerName}
                    </button>
                  ) : (
                    '—'
                  )}
                </span>
              </div>
              <div className="orgc-detail-row">
                <span className="orgc-detail-label">{t('orgChart.lblEmail')}</span>
                <div className="orgc-email-wrap">
                  <span className="orgc-detail-value">{activePerson.email || t('orgChart.noEmail')}</span>
                  {activePerson.email && (
                    <button
                      type="button"
                      className={`orgc-copy-btn ${copiedEmail ? 'is-copied' : ''}`}
                      onClick={() => handleCopyEmail(activePerson.email)}
                    >
                      {copiedEmail ? `✓ ${t('orgChart.copiedEmail')}` : t('orgChart.copyEmail')}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
