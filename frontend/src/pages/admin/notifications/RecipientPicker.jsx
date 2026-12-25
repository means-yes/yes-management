import { useState } from 'react'
import { EmployeeAvatar, ErrorMessage, LoadingState, SelectDropdown } from '../../../components/common/index.js'
import { ROLE_LABELS } from '../../../config/navigation.js'
import { useLang } from '../../../contexts/languageContextValue.js'

const ALL_ROLES = Object.keys(ROLE_LABELS)

/**
 * รายชื่อผู้รับของการแจ้งเตือน 1 เรื่อง · คลิกเพื่อสลับรับ / ไม่รับ (รูปแบบเดียวกับหน้าต่างกำหนด Role)
 * people = null ระหว่างโหลด · roles = role ที่กติกาส่งถึง (null = ผู้รับตายตัว แสดงทุกคน)
 */
export default function RecipientPicker({ searchId, people, error, onRetry, roles, savedExcluded, excluded, onToggle, disabled }) {
  const { t } = useLang()
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [companyFilter, setCompanyFilter] = useState('')

  if (error) return <ErrorMessage error={error} onRetry={onRetry} />
  if (!people) return <LoadingState compact />

  const reachable = roles ? people.filter((person) => person.roles.some((code) => roles.includes(code))) : people
  const roleOptions = ALL_ROLES.filter((code) => (!roles || roles.includes(code)) && reachable.some((p) => p.roles.includes(code)))
  const companyOptions = [...new Set(reachable.map((p) => p.company_name).filter(Boolean))].sort()
  // role หรือบริษัทที่กรองอยู่อาจหายไปเมื่อนำ role ออกจากกติกา ให้ถือว่าไม่ได้กรอง
  const activeRole = roleOptions.includes(roleFilter) ? roleFilter : ''
  const activeCompany = companyOptions.includes(companyFilter) ? companyFilter : ''
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)

  const results = reachable
    .filter((person) => {
      const haystack = [person.name, person.employee_code, person.email].filter(Boolean).join(' ').toLowerCase()
      return (
        (!activeRole || person.roles.includes(activeRole)) &&
        (!activeCompany || person.company_name === activeCompany) &&
        words.every((word) => haystack.includes(word))
      )
    })
    // ผู้ที่ปิดไว้แล้วอยู่บนสุด · ยึดค่าที่บันทึกไว้ เพื่อไม่ให้แถวย้ายที่ขณะคลิก
    .sort((a, b) => Number(savedExcluded.includes(b.id)) - Number(savedExcluded.includes(a.id)))

  return (
    <div className="priv-picker">
      <div className="priv-picker__toolbar">
        <input
          id={searchId}
          type="search"
          className="input-control"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Enter ในช่องค้นหาต้องไม่บันทึกกติกา
            if (event.key === 'Enter') event.preventDefault()
          }}
          placeholder={t('notifications.people.search')}
          autoComplete="off"
          disabled={disabled}
        />
        {companyOptions.length > 1 && (
          <SelectDropdown
            className="input-control priv-picker__company"
            value={activeCompany}
            onChange={(event) => setCompanyFilter(event.target.value)}
            disabled={disabled}
            aria-label={t('notifications.filter.company_id')}
          >
            <option value="">{t('common.allCompanies')}</option>
            {companyOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </SelectDropdown>
        )}
      </div>

      {roleOptions.length > 1 && (
        <div className="priv-picker__chips" role="group" aria-label={t('notifications.filter.role')}>
          {['', ...roleOptions].map((code) => (
            <button
              key={code || 'all'}
              type="button"
              className={`priv-chip ${activeRole === code ? 'priv-chip--active' : ''}`}
              aria-pressed={activeRole === code}
              onClick={() => setRoleFilter(code)}
              disabled={disabled}
            >
              {code ? ROLE_LABELS[code] : t('notifications.filter.allRoles')}
            </button>
          ))}
        </div>
      )}

      <ul className="priv-picker__list" aria-label={t('notifications.people.label')}>
        {results.length === 0 && <li className="priv-picker__empty">{t('common.noRecords')}</li>}
        {results.map((person) => {
          const receiving = !excluded.includes(person.id)
          return (
            <li key={person.id}>
              <button
                type="button"
                className={`priv-option ${receiving ? '' : 'notification-person--off'}`}
                role="switch"
                aria-checked={receiving}
                onClick={() => onToggle(person.id)}
                disabled={disabled}
              >
                <EmployeeAvatar code={person.employee_code} name={person.name || person.email} size="sm" />
                <span className="priv-option__main">
                  <span className="priv-option__name">{person.name || person.email}</span>
                  <span className="priv-option__meta">
                    {[person.employee_code, person.email, person.roles.map((code) => ROLE_LABELS[code] ?? code).join(', ')]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <span className="notification-switch" aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
