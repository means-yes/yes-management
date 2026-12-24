// ตัวเลือกปรับแต่งอีเมลส่งออกรายบริษัท (24 ธ.ค. 2569) · ค่าต้องตรงกับ App\Support\Mail\EmailTheme ฝั่ง Backend
// ค่าว่าง ('') = ใช้ค่าเริ่มต้นของแม่แบบ
export const DEFAULT_EMAIL_COLOR = '#F11712'

export const EMAIL_COLOR_FIELDS = [
  { name: 'email_button_color', labelKey: 'organization.emailButtonColor', fallback: null },
  { name: 'email_button_text_color', labelKey: 'organization.emailButtonTextColor', fallback: '#FFFFFF' },
  { name: 'email_header_text_color', labelKey: 'organization.emailHeaderTextColor', fallback: '#FFFFFF' },
  { name: 'email_background_color', labelKey: 'organization.emailBackgroundColor', fallback: '#F4F5F7' },
  { name: 'email_text_color', labelKey: 'organization.emailTextColor', fallback: '#1F2937' },
]

// ตัวเลือกที่ค่าเป็น '' คือค่าเริ่มต้น
export const EMAIL_CHOICE_FIELDS = [
  { name: 'email_header_content', labelKey: 'organization.emailHeaderContent', options: [['', 'emailContentBoth'], ['logo', 'emailContentLogo'], ['name', 'emailContentName']] },
  { name: 'email_header_align', labelKey: 'organization.emailHeaderAlign', options: [['left', 'emailAlignLeft'], ['', 'emailAlignCenter'],['right', 'emailAlignRight']] },
  { name: 'email_logo_size', labelKey: 'organization.emailLogoSize', options: [['small', 'emailSizeSmall'], ['', 'emailSizeMedium'],['large', 'emailSizeLarge']] },
  { name: 'email_font_size', labelKey: 'organization.emailFontSize', options: [['small', 'emailSizeSmall'], ['', 'emailSizeMedium'],['large', 'emailSizeLarge']] },
  { name: 'email_button_shape', labelKey: 'organization.emailButtonShape', options: [['', 'emailShapeRounded'], ['square', 'emailShapeSquare'], ['pill', 'emailShapePill']] },
  { name: 'email_button_width', labelKey: 'organization.emailButtonWidth', options: [['', 'emailWidthAuto'], ['full', 'emailWidthFull']] },
  { name: 'email_contact', labelKey: 'organization.emailContact', options: [['', 'emailContactHide'], ['show', 'emailContactShow']] },
]

const TEXT_FIELDS = ['email_sender_name', 'email_signature', 'email_footer_text']

// ทุกช่องของการปรับแต่งอีเมล รวมสีหลักเดิม ใช้ร่วมกันทั้งฟอร์มและ API
export const EMAIL_THEME_FIELDS = [
  'email_primary_color',
  ...EMAIL_COLOR_FIELDS.map((f) => f.name),
  ...EMAIL_CHOICE_FIELDS.map((f) => f.name),
  ...TEXT_FIELDS,
]

export const EMPTY_EMAIL_THEME = Object.fromEntries(EMAIL_THEME_FIELDS.map((name) => [name, '']))

export function pickEmailTheme(source) {
  return Object.fromEntries(EMAIL_THEME_FIELDS.map((name) => [name, source?.[name] || '']))
}

export function emailThemePayload(source) {
  return Object.fromEntries(EMAIL_THEME_FIELDS.map((name) => [name, source?.[name]?.trim() || null]))
}

const CURRENT_YEAR = new Date().getFullYear()

export function defaultFooterText(brandName) {
  return `© ${CURRENT_YEAR} ${brandName}. All rights reserved.`
}

export function validColor(value, fallback) {
  return /^#[0-9A-Fa-f]{6}$/.test(value || '') ? value : fallback
}
