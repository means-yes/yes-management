import { useLang } from '../../../contexts/languageContextValue.js'
import { EMAIL_BASE_THEME, defaultFooterText } from '../../../config/emailTheme.js'

// ใช้เมื่อบริษัทยังไม่มีโลโก้ · รูปเดียวกับ backend/resources/images/yes-attendance.png
const DEFAULT_LOGO = '/pwa-192x192.png'

/**
 * ตัวอย่างอีเมลส่งออกแบบ Read-only (อิง Base Theme จากโค้ดเท่านั้น)
 * แสดงเฉพาะข้อมูลประจำบริษัท (ชื่อ, โลโก้ และข้อมูลติดต่อหากเปิดใช้ใน Base Theme)
 */
export default function EmailPreview({ form, logoUrl }) {
  const { t } = useLang()
  const brandName = form.name.trim() || t('organization.companyNamePlaceholder')
  const [logoWidth, logoHeight] = EMAIL_BASE_THEME.logoBox
  const contact = EMAIL_BASE_THEME.showContact
    ? [form.address.trim(), [form.phone.trim(), form.email.trim()].filter(Boolean).join(' · ')].filter(Boolean)
    : []

  return (
    <div
      className="org-email-canvas"
      style={{ backgroundColor: EMAIL_BASE_THEME.backgroundColor }}
    >
      <div className="org-email-preview" aria-label={t('organization.emailPreviewLabel')}>
        <div
          className="org-email-preview__hero"
          style={{
            backgroundColor: EMAIL_BASE_THEME.headerColor,
            alignItems: { left: 'flex-start', right: 'flex-end' }[EMAIL_BASE_THEME.align] || 'center',
            textAlign: EMAIL_BASE_THEME.align,
          }}
        >
          {EMAIL_BASE_THEME.showLogo && (
            <img
              src={logoUrl || DEFAULT_LOGO}
              alt={brandName}
              className="org-email-preview__logo"
              style={{ maxWidth: logoWidth, maxHeight: logoHeight }}
            />
          )}
          {EMAIL_BASE_THEME.showBrandName && (
            <span
              className="org-email-preview__hero-title"
              style={{ color: EMAIL_BASE_THEME.headerTextColor }}
            >
              {brandName}
            </span>
          )}
        </div>
        <div className="org-email-preview__strip">EMAIL VERIFICATION &bull; ยืนยันตัวตน</div>
        <div
          className="org-email-preview__body"
          style={{ color: EMAIL_BASE_THEME.textColor, fontSize: EMAIL_BASE_THEME.previewFontSize }}
        >
          <strong>{t('organization.emailPreviewGreeting')}</strong>
          <p>{t('organization.emailPreviewBody')}</p>
          <div className="org-email-preview__cta-wrap">
            <span
              className="org-email-preview__btn"
              style={{
                backgroundColor: EMAIL_BASE_THEME.buttonColor,
                color: EMAIL_BASE_THEME.buttonTextColor,
                borderRadius: EMAIL_BASE_THEME.buttonRadius,
                width: EMAIL_BASE_THEME.buttonFull ? '100%' : undefined,
                fontSize: EMAIL_BASE_THEME.previewFontSize,
              }}
            >
              {t('organization.emailPreviewBtn')}
            </span>
          </div>
          <p className="org-email-preview__multiline">{t('organization.emailSignatureDefault')}</p>
          <div className="org-email-preview__note">{t('organization.emailPreviewFooter')}</div>
        </div>
        <div className="org-email-preview__foot">
          {contact.map((line) => (
            <div key={line}>{line}</div>
          ))}
          <div className="org-email-preview__multiline">{defaultFooterText(brandName)}</div>
        </div>
      </div>
    </div>
  )
}
