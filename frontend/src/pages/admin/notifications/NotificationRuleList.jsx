import { useEffect, useId, useState } from 'react'
import {
  canUseSlack,
  getNotificationRecipients,
  NOTIFICATION_CHANNELS,
  updateNotificationRule,
} from '../../../api/notifications.js'
import { DataTable, ErrorMessage, FormField, SelectDropdown, StatusBadge } from '../../../components/common/index.js'
import { useLang } from '../../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../../hooks/useBodyScrollLock.js'
import RecipientPicker from './RecipientPicker.jsx'

const RULE_ROLES = ['SA', 'ADMIN', 'HR', 'LEAD']

const toggleIn = (list, value) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value])
/** ผู้รับที่มีผลจริง · role ที่ไม่อยู่ในขั้นอนุมัติแล้วยังเก็บไว้ในกติกา แต่ไม่แสดง (Backend กำหนด selectable_roles) */
const shownRoles = (rule, roles) => roles.filter((code) => rule.selectable_roles.includes(code))

export default function NotificationRuleList({ companyId, settings, filters, onFiltersChange, onSaved }) {
  const { t } = useLang()
  const [editing, setEditing] = useState(null)

  const leadText = (lead) => (lead ? t(`notifications.lead.${lead.unit}`, { value: lead.value }) : t('notifications.lead.instant'))
  const recipientText = (rule) =>
    rule.selectable_roles.length === 0
      ? t(`notifications.fixedRecipient.${rule.event}`)
      : shownRoles(rule, rule.recipient_roles).map((code) => t(`notifications.roles.${code}`)).join(', ') || '-'

  const columns = [
    {
      key: 'event',
      label: t('notifications.col.event'),
      render: (rule) => <span className="audit-cell-primary">{t(`notifications.events.${rule.event}`)}</span>,
    },
    { key: 'recipients', label: t('notifications.col.recipient'), render: recipientText },
    { key: 'lead', label: t('notifications.col.lead'), render: (rule) => leadText(rule.lead) },
    {
      key: 'channels',
      label: t('notifications.col.channel'),
      render: (rule) => rule.channels.map((code) => t(`notifications.channels.${code}`)).join(', '),
    },
    {
      key: 'enabled',
      label: t('notifications.col.status'),
      render: (rule) => (
        <StatusBadge
          variant={rule.enabled ? 'success' : 'neutral'}
          label={t(rule.enabled ? 'notifications.on' : 'notifications.off')}
        />
      ),
    },
    {
      key: 'actions',
      label: t('notifications.col.actions'),
      render: (rule) => (
        <button type="button" className="btn btn-secondary" onClick={() => setEditing(rule)}>
          {t('notifications.edit')}
        </button>
      ),
    },
  ]

  const setFilter = (field, value) => onFiltersChange((prev) => ({ ...prev, [field]: value }))
  const query = filters.search.trim().toLowerCase()
  const rows = settings.rules.filter(
    (rule) =>
      (!query || t(`notifications.events.${rule.event}`).toLowerCase().includes(query)) &&
      (!filters.role || shownRoles(rule, rule.recipient_roles).includes(filters.role)) &&
      (!filters.channel || rule.channels.includes(filters.channel)) &&
      (!filters.enabled || String(rule.enabled) === filters.enabled),
  )

  const renderFilter = (field, label, allLabel, options) => (
    <SelectDropdown
      aria-label={label}
      className="filter-select"
      value={filters[field]}
      onChange={(event) => setFilter(field, event.target.value)}
    >
      <option value="">{allLabel}</option>
      {options.map(([value, text]) => (
        <option key={value} value={value}>
          {text}
        </option>
      ))}
    </SelectDropdown>
  )

  return (
    <div className="notification-rules">
      <DataTable
        columns={columns}
        rows={rows}
        rowKey="event"
        mobileStack
        tabletStack
        searchValue={filters.search}
        onSearchChange={(value) => setFilter('search', value)}
        searchPlaceholder={t('notifications.filter.searchEvent')}
        filters={
          <>
            {renderFilter('role', t('notifications.filter.role'), t('notifications.filter.allRoles'), RULE_ROLES.map((code) => [code, t(`notifications.roles.${code}`)]))}
            {renderFilter('channel', t('notifications.filter.channel'), t('notifications.filter.allChannels'), NOTIFICATION_CHANNELS.map((code) => [code, t(`notifications.channels.${code}`)]))}
            {renderFilter('enabled', t('notifications.filter.status'), t('notifications.filter.allStatuses'), [['true', t('notifications.on')], ['false', t('notifications.off')]])}
          </>
        }
      />
      {editing && (
        <RuleDialog
          companyId={companyId}
          rule={editing}
          slackUsable={canUseSlack(settings.slack, editing)}
          onClose={() => setEditing(null)}
          onSaved={(data) => {
            setEditing(null)
            onSaved(data, t('notifications.ruleSaved'))
          }}
        />
      )}
    </div>
  )
}

function RuleDialog({ companyId, rule, slackUsable, onClose, onSaved }) {
  const { t } = useLang()
  const id = useId()
  const [form, setForm] = useState({
    enabled: rule.enabled,
    channels: rule.channels,
    recipient_roles: rule.recipient_roles ?? [],
    lead_time: String(rule.lead?.value ?? ''),
    excluded_user_ids: rule.excluded_user_ids ?? [],
  })
  const [people, setPeople] = useState(null)
  const [peopleError, setPeopleError] = useState(null)
  const [peopleReload, setPeopleReload] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  useBodyScrollLock(true)
  const hasRoles = rule.selectable_roles.length > 0
  const leadEditable = Boolean(rule.lead?.editable)

  useEffect(() => {
    let cancelled = false
    getNotificationRecipients(companyId)
      .then((response) => !cancelled && setPeople(response.data))
      .catch((err) => !cancelled && setPeopleError(err))
    return () => {
      cancelled = true
    }
  }, [companyId, peopleReload])

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !saving) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [saving, onClose])

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const response = await updateNotificationRule(companyId, rule.event, {
        enabled: form.enabled,
        channels: form.channels,
        ...(hasRoles ? { recipient_roles: form.recipient_roles } : {}),
        ...(leadEditable ? { lead_time: form.lead_time === '' ? null : Number(form.lead_time) } : {}),
        // โหลดรายชื่อไม่สำเร็จ = ไม่ส่งช่องนี้ Backend คงค่าเดิม
        ...(people ? { excluded_user_ids: form.excluded_user_ids } : {}),
      })
      onSaved(response.data)
    } catch (err) {
      setError(err)
      setSaving(false)
    }
  }

  return (
    <div
      className="settings-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) onClose()
      }}
    >
      <div className="settings-modal notification-rule-modal" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}>
        <form onSubmit={handleSubmit} noValidate className="settings-modal__form">
          <div className="priv-modal-top">
            <h2 id={`${id}-title`} className="priv-modal-top__title">
              {t(`notifications.events.${rule.event}`)}
            </h2>
            <button
              type="button"
              className="dialog-panel__close"
              onClick={onClose}
              disabled={saving}
              aria-label={t('common.close')}
            >
              ×
            </button>
          </div>

          {error && (
            <div className="notification-rule-modal__error">
              <ErrorMessage error={error} />
            </div>
          )}

          <div className="notification-rule-modal__body">
            <div className="notification-rule-modal__settings">
              <FormField label={t('notifications.col.status')} htmlFor={`${id}-enabled`}>
                <SelectDropdown
                  id={`${id}-enabled`}
                  className="input-control"
                  value={String(form.enabled)}
                  disabled={saving}
                  onChange={(event) => setForm((prev) => ({ ...prev, enabled: event.target.value === 'true' }))}
                >
                  <option value="true">{t('notifications.on')}</option>
                  <option value="false">{t('notifications.off')}</option>
                </SelectDropdown>
              </FormField>

              <FormField label={t('notifications.col.channel')} error={error?.errors?.channels}>
                <div className="notification-checks" role="group" aria-label={t('notifications.col.channel')}>
                  {NOTIFICATION_CHANNELS.map((code) => {
                    const checked = form.channels.includes(code)
                    return (
                      <label key={code} className="notification-check">
                        <input
                          type="checkbox"
                          checked={checked}
                          // ช่องที่ใช้ไม่ได้แล้วแต่ยังเลือกค้างอยู่ ต้องนำออกได้
                          disabled={saving || (code === 'slack' && !slackUsable && !checked)}
                          onChange={() => setForm((prev) => ({ ...prev, channels: toggleIn(prev.channels, code) }))}
                        />
                        <span>{t(`notifications.channels.${code}`)}</span>
                      </label>
                    )
                  })}
                </div>
              </FormField>

              {hasRoles && (
                <FormField label={t('notifications.col.recipient')} error={error?.errors?.recipient_roles}>
                  <div className="notification-checks" role="group" aria-label={t('notifications.col.recipient')}>
                    {rule.selectable_roles.map((code) => (
                      <label key={code} className="notification-check">
                        <input
                          type="checkbox"
                          checked={form.recipient_roles.includes(code)}
                          disabled={saving}
                          onChange={() => setForm((prev) => ({ ...prev, recipient_roles: toggleIn(prev.recipient_roles, code) }))}
                        />
                        <span>{t(`notifications.roles.${code}`)}</span>
                      </label>
                    ))}
                  </div>
                </FormField>
              )}

              {leadEditable && (
                <FormField label={t('notifications.leadDays')} htmlFor={`${id}-lead`} error={error?.errors?.lead_time}>
                  <input
                    id={`${id}-lead`}
                    type="number"
                    min="0"
                    max="60"
                    step="1"
                    className="input-control"
                    value={form.lead_time}
                    disabled={saving}
                    onChange={(event) => setForm((prev) => ({ ...prev, lead_time: event.target.value }))}
                  />
                </FormField>
              )}
            </div>

            <div className="notification-rule-modal__people">
              <FormField
                label={t('notifications.people.label')}
                htmlFor={`${id}-people`}
                error={error?.errors?.excluded_user_ids}
              >
                <RecipientPicker
                  searchId={`${id}-people`}
                  people={people}
                  error={peopleError}
                  onRetry={() => {
                    setPeopleError(null)
                    setPeopleReload((prev) => prev + 1)
                  }}
                  roles={hasRoles ? shownRoles(rule, form.recipient_roles) : null}
                  savedExcluded={rule.excluded_user_ids ?? []}
                  excluded={form.excluded_user_ids}
                  onToggle={(userId) =>
                    setForm((prev) => ({ ...prev, excluded_user_ids: toggleIn(prev.excluded_user_ids, userId) }))
                  }
                  disabled={saving}
                />
              </FormField>
            </div>
          </div>

          <div className="settings-modal__footer">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? t('common.processing') : t('common.save')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
