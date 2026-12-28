import { useState } from 'react'
import { useLang } from '../../contexts/languageContextValue.js'
import { EmployeeAvatar, FormModal, SelectDropdown, StatusBadge } from '../common/index.js'

const LEVEL_VARIANT = { excellent: 'success', good: 'info', watch: 'warning' }
const NO_TEAM = '__none__'

/**
 * เลือกพนักงานที่จะอยู่ในคะแนนรายบุคคลและใบสรุปรายคน (Feature 13)
 * selectedIds = id ที่เลือกอยู่ · การเลือกมีผลเมื่อกดตกลงเท่านั้น
 */
export default function EmployeePicker({ people, selectedIds, onConfirm, onClose }) {
  const { t } = useLang()
  const [selected, setSelected] = useState(() => new Set(selectedIds))
  const [filter, setFilter] = useState({ query: '', team: '', level: '', type: '' })

  const teams = [...new Set(people.map((person) => person.team ?? NO_TEAM))].sort((a, b) => (a === NO_TEAM) - (b === NO_TEAM) || a.localeCompare(b))
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean)
  const rows = people.filter((person) => {
    const text = `${person.name} ${person.code}`.toLowerCase()
    return (
      words.every((word) => text.includes(word)) &&
      (!filter.team || (person.team ?? NO_TEAM) === filter.team) &&
      (!filter.level || person.level === filter.level) &&
      (!filter.type || person.is_intern === (filter.type === 'intern'))
    )
  })
  const checkedRows = rows.filter((person) => selected.has(person.id)).length
  const allChecked = rows.length > 0 && checkedRows === rows.length

  const toggle = (ids, checked) => {
    setSelected((prev) => {
      const next = new Set(prev)
      ids.forEach((id) => (checked ? next.add(id) : next.delete(id)))
      return next
    })
  }
  const change = (field) => (event) => setFilter((prev) => ({ ...prev, [field]: event.target.value }))

  return (
    <FormModal open title={t('reports.picker.title')} size="lg" onClose={onClose}>
      <div className="reports-picker__filters">
        <input
          type="search"
          className="input-control"
          value={filter.query}
          onChange={change('query')}
          placeholder={t('reports.picker.search')}
          aria-label={t('reports.picker.search')}
          autoComplete="off"
        />
        <SelectDropdown className="input-control" value={filter.team} onChange={change('team')} aria-label={t('reports.team')}>
          <option value="">{t('reports.allTeams')}</option>
          {teams.map((team) => (
            <option key={team} value={team}>
              {team === NO_TEAM ? t('reports.noTeam') : team}
            </option>
          ))}
        </SelectDropdown>
        <SelectDropdown className="input-control" value={filter.level} onChange={change('level')} aria-label={t('reports.levelLabel')}>
          <option value="">{t('reports.picker.allLevels')}</option>
          {Object.keys(LEVEL_VARIANT).map((level) => (
            <option key={level} value={level}>
              {t(`reports.level.${level}`)}
            </option>
          ))}
        </SelectDropdown>
        <SelectDropdown className="input-control" value={filter.type} onChange={change('type')} aria-label={t('reports.type')}>
          <option value="">{t('reports.picker.allTypes')}</option>
          <option value="employee">{t('reports.picker.employee')}</option>
          <option value="intern">{t('reports.picker.intern')}</option>
        </SelectDropdown>
      </div>

      <div className="reports-picker__list">
        <label className="reports-check reports-picker__all">
          <input
            type="checkbox"
            checked={allChecked}
            disabled={rows.length === 0}
            ref={(input) => {
              if (input) input.indeterminate = checkedRows > 0 && !allChecked
            }}
            onChange={() => toggle(rows.map((person) => person.id), !allChecked)}
          />
          <span>{t('reports.picker.selectAll')}</span>
          <span className="reports-check__count" aria-live="polite">
            {t('reports.selectedCount', { count: selected.size, total: people.length })}
          </span>
        </label>
        {rows.length === 0 && <p className="reports-empty">{t('reports.empty')}</p>}
        {rows.map((person) => (
          <label key={person.id} className="reports-check reports-picker__row">
            <input type="checkbox" checked={selected.has(person.id)} onChange={() => toggle([person.id], !selected.has(person.id))} />
            <EmployeeAvatar employeeId={person.id} code={person.code} name={person.name} />
            <span className="reports-picker__name">
              <b>{person.name}</b>
              <span>{[person.code, person.team].filter(Boolean).join(' · ')}</span>
            </span>
            <span className="reports-picker__score">
              <b>{person.score == null ? '–' : Number(person.score).toFixed(1)}</b>
              {person.level && <StatusBadge variant={LEVEL_VARIANT[person.level]} label={t(`reports.level.${person.level}`)} />}
            </span>
          </label>
        ))}
      </div>

      <div className="dialog-panel__actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={selected.size === 0}
          onClick={() => onConfirm(people.filter((person) => selected.has(person.id)).map((person) => person.id))}
        >
          {t('reports.picker.confirm')}
        </button>
      </div>
    </FormModal>
  )
}
