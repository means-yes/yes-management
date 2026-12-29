import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  getOrgChartLayout,
  normalizeOrgChartLayoutError,
  resetOrgChartLayout,
  saveOrgChartLayout,
} from '../../api/orgChart.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { ConfirmDialog, EmployeeAvatar, ErrorMessage, LoadingState, SelectDropdown } from '../common/index.js'
import {
  addGroup,
  buildPayload,
  createDraft,
  hidePerson,
  matchesPerson,
  MAX_GROUP_NAME,
  movePerson,
  removeGroup,
  renameGroup,
  restoreGroup,
  restorePerson,
  shiftGroup,
  shiftPerson,
  validateGroups,
  visibleAutoLead,
} from './orgChartState.js'
import './orgChartEditor.css'

const ICONS = {
  up: 'm6 15 6-6 6 6',
  down: 'm6 9 6 6 6-6',
  remove: 'M18 6 6 18M6 6l12 12',
}

const nameInputId = (key) => `oce-name-${key}`

function IconButton({ icon, label, className = '', ...rest }) {
  return (
    <button type="button" className={`btn btn-secondary oce-icon ${className}`.trim()} aria-label={label} title={label} {...rest}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={ICONS[icon]} />
      </svg>
    </button>
  )
}

function PersonInfo({ person }) {
  return (
    <div className="oce-person__info">
      <EmployeeAvatar employeeId={person.id} name={person.full_name} />
      <div className="oce-person__text">
        <div className="oce-person__name">{person.full_name}</div>
        <div className="oce-person__pos">{person.position_name || person.employee_code}</div>
      </div>
    </div>
  )
}

/** index และ count มีเฉพาะรายการที่จัดลำดับได้ (หัวหน้าไม่มี) */
function PersonRow({ person, place, index, count, editor }) {
  const { t, groups, update, disabled, filtering } = editor
  const name = person.full_name
  const isHidden = place === 'hidden'
  const inHiddenGroup = groups.some((group) => group.hidden && place.endsWith(`:${group.key}`))
  const canRemove = !isHidden && !inHiddenGroup
  const hasOrder = canRemove && count !== undefined
  const modifier = isHidden ? 'restore' : !canRemove ? 'no-remove' : !hasOrder ? 'no-order' : ''

  // ตำแหน่งปัจจุบันต้องอยู่ในตัวเลือกเสมอ ไม่เช่นนั้น SelectDropdown จะแสดงตัวเลือกแรกแทน
  const options = [
    ...(isHidden ? [{ value: 'hidden', label: t('orgChart.editor.placeRemoved') }] : []),
    { value: 'executives', label: t('orgChart.editor.executives') },
    ...groups
      .filter((group) => !group.hidden || place.endsWith(`:${group.key}`))
      .flatMap((group) => {
        const groupName = group.name.trim() || group.default_name || t('orgChart.editor.newGroup')
        return [
          { value: `lead:${group.key}`, label: t('orgChart.editor.placeLead', { group: groupName }) },
          { value: `member:${group.key}`, label: t('orgChart.editor.placeMember', { group: groupName }) },
        ]
      }),
    { value: 'unassigned', label: t('orgChart.unassignedTitle') },
  ]

  return (
    <li className={`oce-person${modifier ? ` oce-person--${modifier}` : ''}`}>
      <PersonInfo person={person} />
      <div className="oce-person__place">
        <SelectDropdown
          value={place}
          onChange={(e) => update((draft) => movePerson(draft, person.id, e.target.value))}
          disabled={disabled}
          aria-label={t('orgChart.editor.moveTo', { name })}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </SelectDropdown>
      </div>
      {hasOrder && (
        <div className="oce-person__order">
          <IconButton
            icon="up"
            label={t('orgChart.editor.moveUp', { name })}
            disabled={disabled || filtering || index === 0}
            onClick={() => update((draft) => shiftPerson(draft, person.id, -1))}
          />
          <IconButton
            icon="down"
            label={t('orgChart.editor.moveDown', { name })}
            disabled={disabled || filtering || index === count - 1}
            onClick={() => update((draft) => shiftPerson(draft, person.id, 1))}
          />
        </div>
      )}
      {canRemove && (
        <IconButton
          icon="remove"
          className="oce-person__remove"
          label={t('orgChart.editor.removePerson', { name })}
          disabled={disabled}
          onClick={() => update((draft) => hidePerson(draft, person.id))}
        />
      )}
      {isHidden && (
        <button
          type="button"
          className="btn btn-secondary oce-person__restore"
          aria-label={t('orgChart.editor.restoreItem', { name })}
          disabled={disabled}
          onClick={() => update((draft) => restorePerson(draft, person.id))}
        >
          {t('orgChart.editor.restore')}
        </button>
      )}
    </li>
  )
}

function PersonList({ people, place, wide = false, ordered = true, editor }) {
  return (
    <ul className={`oce-list${wide ? ' oce-list--wide' : ''}`}>
      {people.map((person, index) =>
        editor.matches(person) ? (
          <PersonRow
            key={person.id}
            person={person}
            place={place}
            index={index}
            count={ordered ? people.length : undefined}
            editor={editor}
          />
        ) : null,
      )}
    </ul>
  )
}

function GroupCard({ group, isFirst, isLast, nameError, editor }) {
  const { t, draft, update, disabled, filtering, matches } = editor
  const name = group.name.trim() || group.default_name || t('orgChart.editor.newGroup')
  const inputId = nameInputId(group.key)
  const autoLead = visibleAutoLead(draft, group)
  const leadPlace = `lead:${group.key}`
  const showLead = group.lead && matches(group.lead)
  const showAutoLead = autoLead && matches(autoLead)
  const showMembers = group.members.some(matches)

  return (
    <article className="oce-group" aria-label={name}>
      <div className="oce-group__head">
        {group.hidden ? (
          <h3 className="oce-group__title">{name}</h3>
        ) : (
          <input
            id={inputId}
            type="text"
            className="input-control oce-group__name"
            value={group.name}
            maxLength={MAX_GROUP_NAME}
            placeholder={group.default_name || t('orgChart.editor.groupName')}
            aria-label={t('orgChart.editor.groupName')}
            aria-invalid={Boolean(nameError)}
            aria-describedby={nameError ? `${inputId}-error` : undefined}
            disabled={disabled}
            onChange={(e) => update((current) => renameGroup(current, group.key, e.target.value))}
          />
        )}
        <div className="oce-group__actions">
          <span className="oce-count">
            {t('orgChart.peopleCount', { count: group.members.length + (group.lead || autoLead ? 1 : 0) })}
          </span>
          {group.hidden ? (
            <button
              type="button"
              className="btn btn-secondary"
              aria-label={t('orgChart.editor.restoreItem', { name })}
              disabled={disabled}
              onClick={() => update((current) => restoreGroup(current, group.key))}
            >
              {t('orgChart.editor.restore')}
            </button>
          ) : (
            <>
              <IconButton
                icon="up"
                label={t('orgChart.editor.moveUp', { name })}
                disabled={disabled || filtering || isFirst}
                onClick={() => update((current) => shiftGroup(current, group.key, -1))}
              />
              <IconButton
                icon="down"
                label={t('orgChart.editor.moveDown', { name })}
                disabled={disabled || filtering || isLast}
                onClick={() => update((current) => shiftGroup(current, group.key, 1))}
              />
              <IconButton
                icon="remove"
                label={t(group.is_custom ? 'orgChart.editor.deleteGroup' : 'orgChart.editor.removeGroup', { name })}
                disabled={disabled}
                onClick={() => update((current) => removeGroup(current, group.key))}
              />
            </>
          )}
        </div>
      </div>

      {nameError && (
        <p id={`${inputId}-error`} className="form-field__error" role="alert">
          {t(`orgChart.editor.${nameError}`, { max: MAX_GROUP_NAME })}
        </p>
      )}

      {(!filtering || showLead || showAutoLead) && (
        <div>
          <h4 className="oce-group__label">{t('orgChart.editor.lead')}</h4>
          {showLead && <PersonList people={[group.lead]} place={leadPlace} ordered={false} editor={editor} />}
          {showAutoLead && (
            <ul className="oce-list">
              <li className="oce-person oce-person--readonly">
                <PersonInfo person={autoLead} />
              </li>
            </ul>
          )}
          {!group.lead && !autoLead && <p className="oce-empty">{t('orgChart.noLeadTitle')}</p>}
        </div>
      )}

      {(!filtering || showMembers) && (
        <div>
          <h4 className="oce-group__label">{t('orgChart.editor.members')}</h4>
          {group.members.length > 0 ? (
            <PersonList people={group.members} place={`member:${group.key}`} editor={editor} />
          ) : (
            <p className="oce-empty">{t('orgChart.emptyTeamDesc')}</p>
          )}
        </div>
      )}
    </article>
  )
}

/** หน้าแก้ไขแผนผังองค์กร · เปลี่ยนเฉพาะการแสดงผล ไม่กระทบทีมจริงและสิทธิ์อนุมัติ */
export default function OrgChartEditor({ companyId, onClose, onSaved }) {
  const { t } = useLang()
  const [layout, setLayout] = useState(null)
  const [draft, setDraft] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState(null)
  const [showNameErrors, setShowNameErrors] = useState(false)
  const [dialog, setDialog] = useState('')
  const [query, setQuery] = useState('')
  const requestRef = useRef(0)

  const applyLayout = useCallback((data) => {
    setLayout(data)
    setDraft(createDraft(data))
    setError(null)
    setShowNameErrors(false)
  }, [])

  const load = useCallback(async () => {
    const request = ++requestRef.current
    setLoading(true)
    setLoadError(null)
    try {
      const data = await getOrgChartLayout({ company_id: companyId })
      if (request === requestRef.current) applyLayout(data)
    } catch (err) {
      if (request === requestRef.current) setLoadError(normalizeOrgChartLayoutError(err))
    } finally {
      if (request === requestRef.current) setLoading(false)
    }
  }, [companyId, applyLayout])

  useEffect(() => {
    load()
    return () => {
      requestRef.current += 1
    }
  }, [load])

  const initialPayload = useMemo(() => (layout ? JSON.stringify(buildPayload(createDraft(layout))) : ''), [layout])
  const dirty = useMemo(
    () => Boolean(draft) && JSON.stringify(buildPayload(draft)) !== initialPayload,
    [draft, initialPayload],
  )
  const nameErrors = useMemo(() => (draft ? validateGroups(draft) : {}), [draft])

  if (loading) return <LoadingState />
  if (loadError || !draft) {
    return (
      <div className="oce">
        <ErrorMessage error={loadError || t('common.unexpectedError')} showCode onRetry={load} onDismiss={onClose} />
      </div>
    )
  }

  const company = layout.company?.id ?? companyId
  const disabled = busy !== ''
  const filtering = query.trim() !== ''
  const matches = (person) => matchesPerson(person, query)
  const update = (change) => setDraft((current) => change(current))
  const editor = { t, draft, groups: draft.groups, update, disabled, filtering, matches }

  const groupMatches = (group) =>
    !filtering || [group.lead || visibleAutoLead(draft, group), ...group.members].filter(Boolean).some(matches)
  const shownGroups = draft.groups.filter((group) => !group.hidden)
  const visibleGroups = shownGroups.filter(groupMatches)
  const removedGroups = draft.groups.filter((group) => group.hidden && groupMatches(group))
  const removedPeople = draft.hidden_people.filter(matches)
  const showExecutives = !filtering || draft.executives.some(matches)
  const showUnassigned = !filtering || draft.unassigned.some(matches)
  const showRemoved = removedGroups.length > 0 || removedPeople.length > 0
  const nothingFound = filtering && !showExecutives && !showUnassigned && !showRemoved && visibleGroups.length === 0

  // รอให้ช่องชื่อกลุ่มแสดงก่อนจึงย้าย focus ไป (กลุ่มอาจถูกซ่อนด้วยการค้นหา)
  const focusGroupName = (key) => {
    setQuery('')
    setTimeout(() => document.getElementById(nameInputId(key))?.focus(), 0)
  }

  const handleAddGroup = () => {
    const key = `new:${draft.nextNew}`
    update(addGroup)
    focusGroupName(key)
  }

  const run = async (kind, request) => {
    setBusy(kind)
    setError(null)
    try {
      const data = await request()
      if (data) applyLayout(data)
      onSaved?.()
    } catch (err) {
      setError(normalizeOrgChartLayoutError(err))
    } finally {
      setBusy('')
      setDialog('')
    }
  }

  const handleSave = () => {
    const invalidKey = Object.keys(nameErrors)[0]
    if (invalidKey) {
      setShowNameErrors(true)
      focusGroupName(invalidKey)
      return
    }
    run('save', () => saveOrgChartLayout({ company_id: company, version: layout.version, ...buildPayload(draft) }))
  }

  const handleCancel = () => {
    if (dirty) setDialog('leave')
    else onClose?.()
  }

  return (
    <div className="oce" aria-busy={disabled}>
      <div className="oce-toolbar">
        <input
          type="search"
          className="input-control oce-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('orgChart.editor.search')}
          aria-label={t('orgChart.editor.search')}
        />
        <div className="oce-toolbar__actions">
          <button type="button" className="btn btn-secondary" onClick={handleAddGroup} disabled={disabled}>
            {t('orgChart.editor.addGroup')}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setDialog('reset')}
            disabled={disabled || !layout.is_customized}
          >
            {t('orgChart.editor.reset')}
          </button>
        </div>
      </div>

      {nothingFound && (
        <section className="oce-section">
          <p className="oce-empty">{t('orgChart.noResults')}</p>
        </section>
      )}

      {showExecutives && (
        <section className="oce-section">
          <h2 className="oce-section__title">{t('orgChart.editor.executives')}</h2>
          {draft.executives.length > 0 ? (
            <PersonList people={draft.executives} place="executives" wide editor={editor} />
          ) : (
            <p className="oce-empty">{t('orgChart.editor.empty')}</p>
          )}
        </section>
      )}

      {(!filtering || visibleGroups.length > 0) && (
        <section className="oce-section">
          <h2 className="oce-section__title">{t('orgChart.editor.groups')}</h2>
          {visibleGroups.length > 0 ? (
            <div className="oce-groups">
              {visibleGroups.map((group) => (
                <GroupCard
                  key={group.key}
                  group={group}
                  isFirst={shownGroups[0] === group}
                  isLast={shownGroups[shownGroups.length - 1] === group}
                  nameError={showNameErrors ? nameErrors[group.key] : undefined}
                  editor={editor}
                />
              ))}
            </div>
          ) : (
            <p className="oce-empty">{t('orgChart.editor.empty')}</p>
          )}
        </section>
      )}

      {showUnassigned && (
        <section className="oce-section">
          <h2 className="oce-section__title">{t('orgChart.unassignedTitle')}</h2>
          {draft.unassigned.length > 0 ? (
            <PersonList people={draft.unassigned} place="unassigned" wide editor={editor} />
          ) : (
            <p className="oce-empty">{t('orgChart.editor.empty')}</p>
          )}
        </section>
      )}

      {showRemoved && (
        <section className="oce-section">
          <h2 className="oce-section__title">{t('orgChart.editor.removed')}</h2>
          <div className="oce-removed">
            {removedPeople.length > 0 && (
              <PersonList people={draft.hidden_people} place="hidden" wide ordered={false} editor={editor} />
            )}
            {removedGroups.length > 0 && (
              <div className="oce-groups">
                {removedGroups.map((group) => (
                  <GroupCard
                    key={group.key}
                    group={group}
                    nameError={showNameErrors ? nameErrors[group.key] : undefined}
                    editor={editor}
                  />
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      <div className="oce-bar">
        {error && (
          <div className="oce-bar__alert">
            <ErrorMessage error={error} showCode onDismiss={error.isConflict ? undefined : () => setError(null)} />
            {error.isConflict && (
              <button type="button" className="btn btn-secondary" onClick={load}>
                {t('orgChart.editor.reload')}
              </button>
            )}
          </div>
        )}
        <div className="oce-bar__actions">
          <button type="button" className="btn btn-secondary" onClick={handleCancel} disabled={disabled}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSave}
            disabled={disabled || !dirty || Boolean(error?.isConflict)}
          >
            {busy === 'save' ? t('common.processing') : t('common.save')}
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={dialog === 'leave'}
        title={t('orgChart.editor.leaveTitle')}
        description={t('orgChart.editor.leaveDesc')}
        confirmLabel={t('orgChart.editor.leaveConfirm')}
        variant="danger"
        onConfirm={() => onClose?.()}
        onCancel={() => setDialog('')}
      />
      <ConfirmDialog
        open={dialog === 'reset'}
        title={t('orgChart.editor.resetTitle')}
        description={t('orgChart.editor.resetDesc')}
        confirmLabel={t('orgChart.editor.reset')}
        variant="danger"
        loading={busy === 'reset'}
        onConfirm={() => run('reset', () => resetOrgChartLayout({ company_id: company }))}
        onCancel={() => setDialog('')}
      />
    </div>
  )
}
