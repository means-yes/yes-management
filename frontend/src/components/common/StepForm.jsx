import { useState } from 'react'
import { useLang } from '../../contexts/languageContextValue.js'
import './common.css'

/**
 * ฟอร์มแบบหลายขั้นตอนพร้อมการตรวจสอบข้อมูลในแต่ละขั้น (ADR-0005)
 * ใช้สำหรับฟอร์มเพิ่มพนักงาน 3 ขั้น และฟอร์มแบบลำดับขั้นอื่น ๆ
 * @param {{ steps: Array<{ id: string, title: string, description?: string, content: React.ReactNode, validate?: () => boolean | Promise<boolean> }>, onSubmit?: () => void | Promise<void>, onCancel?: () => void, submitLabel?: string, loading?: boolean }} props
 */
export default function StepForm({
  steps = [],
  onSubmit,
  onCancel,
  submitLabel,
  loading = false,
}) {
  const { t } = useLang()
  const [currentIndex, setCurrentIndex] = useState(0)

  if (!steps.length) return null

  const currentStep = steps[currentIndex]
  const isFirst = currentIndex === 0
  const isLast = currentIndex === steps.length - 1

  async function handleNext() {
    if (typeof currentStep.validate === 'function') {
      const valid = await currentStep.validate()
      if (!valid) return
    }
    setCurrentIndex((prev) => Math.min(prev + 1, steps.length - 1))
  }

  function handleBack() {
    setCurrentIndex((prev) => Math.max(prev - 1, 0))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!isLast) {
      await handleNext()
      return
    }
    if (typeof currentStep.validate === 'function') {
      const valid = await currentStep.validate()
      if (!valid) return
    }
    await onSubmit?.()
  }

  return (
    <form className="step-form" onSubmit={handleSubmit} noValidate>
      <ol className="step-form__nav" aria-label={t('stepForm.navAria')}>
        {steps.map((step, index) => {
          const isActive = index === currentIndex
          const isDone = index < currentIndex
          const itemClass = [
            'step-form__item',
            isActive ? 'step-form__item--active' : '',
            isDone ? 'step-form__item--done' : '',
          ]
            .filter(Boolean)
            .join(' ')

          return (
            <li
              key={step.id || index}
              className={itemClass}
              aria-current={isActive ? 'step' : undefined}
            >
              <span className="step-form__number" aria-hidden="true">
                {isDone ? '✓' : index + 1}
              </span>
              <div>
                <div className="step-form__title">{step.title}</div>
                {step.description && <div className="step-form__desc">{step.description}</div>}
              </div>
            </li>
          )
        })}
      </ol>

      <div className="step-form__body">{currentStep.content}</div>

      <div className="step-form__footer">
        <div className="step-form__footer-group">
          {onCancel && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onCancel}
              disabled={loading}
            >
              {t('stepForm.cancel')}
            </button>
          )}
        </div>

        <div className="step-form__footer-group">
          {!isFirst && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleBack}
              disabled={loading}
            >
              {t('stepForm.back')}
            </button>
          )}
          {!isLast ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleNext}
              disabled={loading}
            >
              {t('stepForm.next')}
            </button>
          ) : (
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? t('stepForm.saving') : submitLabel || t('stepForm.submit')}
            </button>
          )}
        </div>
      </div>
    </form>
  )
}
