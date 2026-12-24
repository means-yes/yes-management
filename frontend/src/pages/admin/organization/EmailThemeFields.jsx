import { FormField, SelectDropdown } from '../../../components/common/index.js'
import {
  DEFAULT_EMAIL_COLOR,
  EMAIL_CHOICE_FIELDS,
  EMAIL_COLOR_FIELDS,
  defaultFooterText,
  validColor,
} from '../../../config/emailTheme.js'
import { useLang } from '../../../contexts/languageContextValue.js'

function ColorField({ name, label, helperText, fallback, value, error, disabled, onChange }) {
  const id = `cf-${name}`
  return (
    <FormField label={label} htmlFor={id} helperText={helperText} error={error}>
      <div className="org-color-row">
        <input
          type="color"
          aria-label={label}
          className="org-color-picker"
          value={validColor(value, fallback)}
          disabled={disabled}
          onChange={(event) => onChange(name, event.target.value)}
        />
        <input
          id={id}
          type="text"
          className="input-control"
          value={value}
          placeholder={fallback}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          onChange={(event) => onChange(name, event.target.value)}
        />
      </div>
    </FormField>
  )
}

/** ช่องปรับแต่งอีเมลส่งออกของบริษัท (Feature 2 · 24 ธ.ค. 2569) · เว้นว่าง = ค่าเริ่มต้น */
export default function EmailThemeFields({ form, errors, disabled, onChange }) {
  const { t } = useLang()
  const primary = validColor(form.email_primary_color, DEFAULT_EMAIL_COLOR)
  const footerDefault = defaultFooterText(form.name.trim() || t('organization.companyNamePlaceholder'))

  return (
    <>
      <ColorField
        name="email_primary_color"
        label={t('organization.emailColorLabel')}
        helperText={t('organization.emailColorHelper')}
        fallback={DEFAULT_EMAIL_COLOR}
        value={form.email_primary_color}
        error={errors.email_primary_color}
        disabled={disabled}
        onChange={onChange}
      />

      {EMAIL_COLOR_FIELDS.map((field) => (
        <ColorField
          key={field.name}
          name={field.name}
          label={t(field.labelKey)}
          fallback={field.fallback || primary}
          value={form[field.name]}
          error={errors[field.name]}
          disabled={disabled}
          onChange={onChange}
        />
      ))}

      {EMAIL_CHOICE_FIELDS.map((field) => (
        <FormField key={field.name} label={t(field.labelKey)} htmlFor={`cf-${field.name}`} error={errors[field.name]}>
          <SelectDropdown
            id={`cf-${field.name}`}
            className="input-control"
            value={form[field.name]}
            disabled={disabled}
            onChange={(event) => onChange(field.name, event.target.value)}
          >
            {field.options.map(([value, labelKey]) => (
              <option key={value} value={value}>
                {t(`organization.${labelKey}`)}
              </option>
            ))}
          </SelectDropdown>
        </FormField>
      ))}

      <FormField label={t('organization.emailSenderName')} htmlFor="cf-email_sender_name" error={errors.email_sender_name}>
        <input
          id="cf-email_sender_name"
          type="text"
          className="input-control"
          maxLength={100}
          value={form.email_sender_name}
          placeholder="Yes Attendance"
          disabled={disabled}
          onChange={(event) => onChange('email_sender_name', event.target.value)}
        />
      </FormField>

      {[
        ['email_signature', 'organization.emailSignature', t('organization.emailSignatureDefault')],
        ['email_footer_text', 'organization.emailFooterText', footerDefault],
      ].map(([name, labelKey, placeholder]) => (
        <div key={name} className="org-field--full">
          <FormField label={t(labelKey)} htmlFor={`cf-${name}`} error={errors[name]}>
            <textarea
              id={`cf-${name}`}
              className="input-control lq-textarea"
              rows={2}
              maxLength={500}
              value={form[name]}
              placeholder={placeholder}
              disabled={disabled}
              onChange={(event) => onChange(name, event.target.value)}
            />
          </FormField>
        </div>
      ))}
    </>
  )
}
