import { useLang } from '../../contexts/languageContextValue.js'
import './common.css'

export default function LanguageSwitcher({ className = '' }) {
  const { lang, setLang } = useLang()

  return (
    <div
      className={`lang-switcher ${className}`.trim()}
      role="group"
      aria-label="Language switcher"
    >
      <button
        type="button"
        className={`lang-switcher__btn ${lang === 'en' ? 'lang-switcher__btn--active' : ''}`}
        aria-pressed={lang === 'en'}
        onClick={() => setLang('en')}
      >
        EN
      </button>
      <button
        type="button"
        className={`lang-switcher__btn ${lang === 'th' ? 'lang-switcher__btn--active' : ''}`}
        aria-pressed={lang === 'th'}
        onClick={() => setLang('th')}
      >
        TH
      </button>
    </div>
  )
}
