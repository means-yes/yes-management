import en from './en.js'
import th from './th.js'

export const DICTIONARIES = { en, th }
export const DEFAULT_LANG = 'en'

// ภาษาที่เลือกอยู่ สำหรับฟังก์ชันที่ไม่ได้อยู่ใน component เช่น จัดรูปแบบวันที่และข้อความ error (ตั้งโดย LanguageProvider ทุกครั้งที่ render)
let currentLang = DEFAULT_LANG

export function setActiveLang(lang) {
  if (DICTIONARIES[lang]) currentLang = lang
}

export function activeLang() {
  return currentLang
}

/** locale ของ Intl ตามภาษาที่เลือก · ไทยใช้ th-TH (พ.ศ.) อังกฤษใช้ en-GB */
export function activeLocale() {
  return currentLang === 'en' ? 'en-GB' : 'th-TH'
}

function getByPath(obj, path) {
  return String(path)
    .split('.')
    .reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj)
}

export function translate(lang, key, params = {}) {
  const dict = DICTIONARIES[lang] || DICTIONARIES[DEFAULT_LANG]
  let value = getByPath(dict, key)
  if (value === undefined && lang !== DEFAULT_LANG) {
    value = getByPath(DICTIONARIES[DEFAULT_LANG], key)
  }
  if (typeof value !== 'string') return key
  return value.replace(/\{(\w+)\}/g, (_, name) =>
    params[name] !== undefined ? String(params[name]) : `{${name}}`,
  )
}
