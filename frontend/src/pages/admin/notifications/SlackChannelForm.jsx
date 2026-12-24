import { useId, useState } from 'react'
import { testSlackChannel, updateSlackChannel } from '../../../api/notifications.js'
import { ErrorMessage, FormField, PasswordInput, SelectDropdown } from '../../../components/common/index.js'
import { useLang } from '../../../contexts/languageContextValue.js'

const toForm = (slack) => ({
  enabled: slack.enabled,
  target: slack.target,
  destination_id: slack.destination_id ?? '',
  access_token: '',
  remove_token: false,
})

/** การเชื่อมต่อ Slack ของบริษัท · Backend ไม่ส่ง token กลับ ช่อง token ว่าง = คงค่าเดิม */
export default function SlackChannelForm({ companyId, slack, onSaved, onTested }) {
  const { t } = useLang()
  const id = useId()
  const [form, setForm] = useState(() => toForm(slack))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const setField = (field, value) => setForm((prev) => ({ ...prev, [field]: value }))
  const saved = toForm(slack)
  const dirty = Object.keys(saved).some((key) => saved[key] !== form[key])
  const configured = slack.has_token && (slack.target === 'individual' || Boolean(slack.destination_id))

  async function run(action) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  function handleSubmit(event) {
    event.preventDefault()
    run(async () => {
      const token = form.access_token.trim()
      const response = await updateSlackChannel(companyId, {
        enabled: form.enabled,
        target: form.target,
        destination_id: form.destination_id.trim() || null,
        ...(token ? { access_token: token } : {}),
        ...(form.remove_token ? { remove_token: true } : {}),
      })
      setForm(toForm(response.data.slack))
      onSaved(response.data, t('notifications.slack.saved'))
    })
  }

  function handleTest() {
    run(async () => {
      await testSlackChannel(companyId)
      onTested(t('notifications.slack.tested'))
    })
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="settings-card-stack">
      {error && <ErrorMessage error={error} onDismiss={() => setError(null)} />}

      <div className="settings-form-grid">
        <FormField label={t('notifications.col.status')} htmlFor={`${id}-enabled`}>
          <SelectDropdown
            id={`${id}-enabled`}
            className="input-control"
            value={String(form.enabled)}
            disabled={busy}
            onChange={(event) => setField('enabled', event.target.value === 'true')}
          >
            <option value="true">{t('notifications.on')}</option>
            <option value="false">{t('notifications.off')}</option>
          </SelectDropdown>
        </FormField>

        <FormField label={t('notifications.slack.target')} htmlFor={`${id}-target`}>
          <SelectDropdown
            id={`${id}-target`}
            className="input-control"
            value={form.target}
            disabled={busy}
            onChange={(event) => setField('target', event.target.value)}
          >
            <option value="group">{t('notifications.slack.group')}</option>
            <option value="individual">{t('notifications.slack.individual')}</option>
          </SelectDropdown>
        </FormField>

        {form.target === 'group' && (
          <FormField label="Channel ID" htmlFor={`${id}-channel`} error={error?.errors?.destination_id}>
            <input
              id={`${id}-channel`}
              type="text"
              className="input-control"
              placeholder="C0123456789"
              autoComplete="off"
              value={form.destination_id}
              disabled={busy}
              onChange={(event) => setField('destination_id', event.target.value)}
            />
          </FormField>
        )}

        <FormField label="Bot token" htmlFor={`${id}-token`} error={error?.errors?.access_token}>
          <PasswordInput
            id={`${id}-token`}
            autoComplete="new-password"
            placeholder={slack.has_token ? t('notifications.slack.tokenSet') : 'xoxb-'}
            value={form.access_token}
            disabled={busy || form.remove_token}
            onChange={(event) => setField('access_token', event.target.value)}
          />
        </FormField>
      </div>

      {slack.has_token && (
        <label className="notification-check">
          <input
            type="checkbox"
            checked={form.remove_token}
            disabled={busy}
            onChange={(event) =>
              setForm((prev) => ({ ...prev, remove_token: event.target.checked, access_token: '' }))
            }
          />
          <span>{t('notifications.slack.removeToken')}</span>
        </label>
      )}

      <div className="notification-actions">
        <button type="button" className="btn btn-secondary" onClick={handleTest} disabled={busy || dirty || !configured}>
          {t('notifications.slack.test')}
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy || !dirty}>
          {busy ? t('common.processing') : t('common.save')}
        </button>
      </div>
    </form>
  )
}
