// ค่าธีมกลางของอีเมลส่งออก (Read-only Base Theme) · ตั้งค่าผ่านโค้ดเพื่อให้ทุกบริษัทใช้ Base เดียวกัน
// ต้องตรงกับค่าเริ่มต้นของ App\Support\Mail\EmailTheme และ backend/resources/views/mail/branded.blade.php
export const DEFAULT_EMAIL_COLOR = '#F11712'

export const EMAIL_BASE_THEME = {
  headerColor: DEFAULT_EMAIL_COLOR,
  headerTextColor: '#FFFFFF',
  buttonColor: DEFAULT_EMAIL_COLOR,
  buttonTextColor: '#FFFFFF',
  backgroundColor: '#F4F5F7',
  textColor: '#1F2937',
  align: 'center',
  showLogo: true,
  showBrandName: true,
  logoBox: [140, 36],
  buttonRadius: 6,
  buttonFull: false,
  // ตัวอย่างย่อจากขนาดจริงในอีเมล (15px)
  previewFontSize: 12,
  showContact: false,
}

const CURRENT_YEAR = new Date().getFullYear()

export function defaultFooterText(brandName) {
  return `© ${CURRENT_YEAR} ${brandName}. All rights reserved.`
}
