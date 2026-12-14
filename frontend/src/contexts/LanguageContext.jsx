import { useCallback, useEffect, useMemo, useState } from 'react'
import { DEFAULT_LANG, DICTIONARIES, setActiveLang, translate } from '../i18n/index.js'
import { LanguageContext } from './languageContextValue.js'

const STORAGE_KEY = 'yes_mgmt_lang'

function readInitialLang() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (saved && DICTIONARIES[saved]) return saved
  } catch {
    // Ignore storage access errors
  }
  return DEFAULT_LANG
}

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(readInitialLang)
  // ให้ฟังก์ชันจัดรูปแบบวันที่ (เช่น formatDate) ใช้ภาษาเดียวกับหน้าจอ ก่อน component ลูก render
  setActiveLang(lang)

  useEffect(() => {
    document.documentElement.lang = lang === 'en' ? 'en-GB' : 'th-TH'
    try {
      window.localStorage.setItem(STORAGE_KEY, lang)
    } catch {
      // Ignore storage access errors
    }
  }, [lang])

  const setLang = useCallback((nextLang) => {
    if (DICTIONARIES[nextLang]) {
      setLangState(nextLang)
    }
  }, [])

  const t = useCallback((key, params) => translate(lang, key, params), [lang])

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t])

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}
