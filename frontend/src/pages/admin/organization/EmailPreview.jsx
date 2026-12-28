import { useLang } from '../../../contexts/languageContextValue.js'
import { EMAIL_BASE_THEME, defaultFooterText } from '../../../config/emailTheme.js'

// ใช้เมื่อบริษัทยังไม่มีโลโก้ · รูปเดียวกับ backend/resources/images/yes-attendance.png
const DEFAULT_LOGO = '/pwa-192x192.png'

/**
 * ตัวอย่างอีเมลส่งออกแบบ Read-only (อิงดีไซน์ใหม่ของ branded.blade.php และ yes-email-templates.html)
 * แสดงเฉพาะข้อมูลประจำบริษัท (ชื่อ, โลโก้ และข้อมูลติดต่อหากเปิดใช้ใน Base Theme)
 */
export default function EmailPreview({ form, logoUrl }) {
  const { t } = useLang()
  const brandName = form.name.trim() || t('organization.companyNamePlaceholder')
  const accent = EMAIL_BASE_THEME.headerColor
  const contact = EMAIL_BASE_THEME.showContact
    ? [form.address.trim(), [form.phone.trim(), form.email.trim()].filter(Boolean).join(' · ')].filter(Boolean)
    : []

  return (
    <div
      className="org-email-canvas"
      style={{ backgroundColor: EMAIL_BASE_THEME.backgroundColor }}
    >
      <div
        className="org-email-preview"
        style={{ borderLeftColor: accent }}
        aria-label={t('organization.emailPreviewLabel')}
      >
        <div className="org-email-preview__head">
          {EMAIL_BASE_THEME.showLogo && (
            <img
              src={logoUrl || DEFAULT_LOGO}
              alt={brandName}
              className="org-email-preview__logo"
              width="28"
              height="28"
            />
          )}
          <div className="org-email-preview__brand" style={{ color: EMAIL_BASE_THEME.textColor }}>
            <b>Yes Attendance</b>
            {brandName !== 'Yes Attendance' && (
              <span className="org-email-preview__brand-sub"> / {brandName}</span>
            )}
          </div>
        </div>

        <div className="org-email-preview__badge-row">
          <span
            className="org-email-preview__badge"
            style={{ backgroundColor: accent, color: EMAIL_BASE_THEME.headerTextColor }}
          >
            EMAIL VERIFICATION
          </span>
        </div>

        <div className="org-email-preview__status" style={{ color: EMAIL_BASE_THEME.textColor }}>
          <div className="org-email-preview__status-title">ยืนยันตัวตน &#9679;</div>
          <div className="org-email-preview__headline">{t('organization.emailPreviewGreeting')}</div>
        </div>

        <div
          className="org-email-preview__box"
          style={{
            borderTopColor: accent,
            borderBottomColor: accent,
            color: EMAIL_BASE_THEME.textColor,
            fontSize: EMAIL_BASE_THEME.previewFontSize,
          }}
        >
          {t('organization.emailPreviewBody')}
        </div>

        <div className="org-email-preview__cta-wrap">
          <span
            className="org-email-preview__btn"
            style={{
              backgroundColor: EMAIL_BASE_THEME.buttonColor,
              color: EMAIL_BASE_THEME.buttonTextColor,
              borderRadius: EMAIL_BASE_THEME.buttonRadius,
              fontSize: EMAIL_BASE_THEME.previewFontSize,
            }}
          >
            {t('organization.emailPreviewBtn')}
          </span>
        </div>

        <p className="org-email-preview__sig org-email-preview__multiline">
          {t('organization.emailSignatureDefault')}
        </p>
      </div>

      <div className="org-email-preview__foot">
        {contact.map((line) => (
          <div key={line}>{line}</div>
        ))}
        <div>{t('organization.emailPreviewFooter')}</div>
        <div className="org-email-preview__multiline">{defaultFooterText(brandName)}</div>
      </div>
    </div>
  )
}
