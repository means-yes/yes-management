import { useLang } from '../../../contexts/languageContextValue.js'
import { DEFAULT_EMAIL_COLOR, defaultFooterText, validColor } from '../../../config/emailTheme.js'

// ใช้เมื่อบริษัทยังไม่มีโลโก้ · รูปเดียวกับ backend/resources/images/yes-attendance.png
const DEFAULT_LOGO = '/pwa-192x192.png'
const LOGO_BOX = { small: [100, 26], large: [220, 60] }
const BUTTON_RADIUS = { square: 0, pill: 24 }
// ตัวอย่างย่อจากขนาดจริงในอีเมล (14 / 15 / 17 px)
const FONT_SIZE = { small: 11, large: 14 }

/** ตัวอย่างอีเมลส่งออก · หน้าตาต้องตรงกับ backend/resources/views/mail/branded.blade.php */
export default function EmailPreview({ form, logoUrl }) {
  const { t } = useLang()
  const brandName = form.name.trim() || t('organization.companyNamePlaceholder')
  const primary = validColor(form.email_primary_color, DEFAULT_EMAIL_COLOR)
  const align = form.email_header_align || 'center'
  const [logoWidth, logoHeight] = LOGO_BOX[form.email_logo_size] || [140, 36]
  const showLogo = form.email_header_content !== 'name'
  const fontSize = FONT_SIZE[form.email_font_size] || 12
  const isFullButton = form.email_button_width === 'full'
  const contact =
    form.email_contact === 'show'
      ? [form.address.trim(), [form.phone.trim(), form.email.trim()].filter(Boolean).join(' · ')].filter(Boolean)
      : []

  return (
    <div
      className="org-email-canvas"
      style={{ backgroundColor: validColor(form.email_background_color, '#F4F5F7') }}
    >
      <div className="org-email-preview" aria-label={t('organization.emailPreviewLabel')}>
        <div
          className="org-email-preview__hero"
          style={{
            backgroundColor: primary,
            alignItems: { left: 'flex-start', right: 'flex-end' }[align] || 'center',
            textAlign: align,
          }}
        >
          {showLogo && (
            <img
              src={logoUrl || DEFAULT_LOGO}
              alt={brandName}
              className="org-email-preview__logo"
              style={{ maxWidth: logoWidth, maxHeight: logoHeight }}
            />
          )}
          {form.email_header_content !== 'logo' && (
            <span
              className="org-email-preview__hero-title"
              style={{ color: validColor(form.email_header_text_color, '#FFFFFF') }}
            >
              {brandName}
            </span>
          )}
        </div>
        <div className="org-email-preview__strip">EMAIL VERIFICATION &bull; ยืนยันตัวตน</div>
        <div
          className="org-email-preview__body"
          style={{ color: validColor(form.email_text_color, '#1F2937'), fontSize }}
        >
          <strong>{t('organization.emailPreviewGreeting')}</strong>
          <p>{t('organization.emailPreviewBody')}</p>
          <div className="org-email-preview__cta-wrap">
            <span
              className="org-email-preview__btn"
              style={{
                backgroundColor: validColor(form.email_button_color, primary),
                color: validColor(form.email_button_text_color, '#FFFFFF'),
                borderRadius: BUTTON_RADIUS[form.email_button_shape] ?? 6,
                width: isFullButton ? '100%' : undefined,
                fontSize,
              }}
            >
              {t('organization.emailPreviewBtn')}
            </span>
          </div>
          <p className="org-email-preview__multiline">
            {form.email_signature.trim() || t('organization.emailSignatureDefault')}
          </p>
          <div className="org-email-preview__note">{t('organization.emailPreviewFooter')}</div>
        </div>
        <div className="org-email-preview__foot">
          {contact.map((line) => (
            <div key={line}>{line}</div>
          ))}
          <div className="org-email-preview__multiline">
            {form.email_footer_text.trim() || defaultFooterText(brandName)}
          </div>
        </div>
      </div>
    </div>
  )
}
