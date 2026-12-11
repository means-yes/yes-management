import { createContext, useContext } from 'react'
import { DEFAULT_LANG, translate } from '../i18n/index.js'

export const LanguageContext = createContext(null)

export function useLang() {
  const ctx = useContext(LanguageContext)
  if (!ctx) {
    return {
      lang: DEFAULT_LANG,
      setLang: () => {},
      t: (key, params) => translate(DEFAULT_LANG, key, params),
    }
  }
  return ctx
}
