import { useLang } from '../../contexts/languageContextValue.js'
import './common.css'

export default function LoadingState({ message, compact = false }) {
  const { t } = useLang()
  const label = message ?? t('common.loading')

  return (
    <div
      className={`loading-state${compact ? ' loading-state--compact' : ''}`}
      role="status"
      aria-live="polite"
    >
      <span className="loading-spinner" aria-hidden="true" />
      {label && <span className="loading-state__text">{label}</span>}
    </div>
  )
}
