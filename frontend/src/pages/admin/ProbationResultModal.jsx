import { useEffect, useId, useRef, useState } from 'react'
import { normalizeProbationError, submitProbationResult } from '../../api/probation.js'
import { EmployeeAvatar, ErrorMessage, FormField, StatusBadge } from '../../components/common/index.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { formatDateDDMMYYYY } from '../../utils/dateText.js'

function getStageTitle(stage, preDays, mainDays, t) {
  if (stage === 'pre_probation') {
    return t('probation.resultModal.stagePre', { days: preDays })
  }
  return t('probation.resultModal.stageFull', { days: mainDays })
}

export default function ProbationResultModal({ item, rules, onClose, onSuccess }) {
  const { t } = useLang()
  const titleId = useId()
  const noteFieldId = useId()

  useBodyScrollLock(true)
  const closeBtnRef = useRef(null)
  const noteInputRef = useRef(null)

  const [note, setNote] = useState('')
  const [noteError, setNoteError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitAction, setSubmitAction] = useState(null)
  const [apiError, setApiError] = useState(null)

  useEffect(() => {
    closeBtnRef.current?.focus()
  }, [])

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !submitting) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose, submitting])

  if (!item) return null

  const isForeign = item.nationality === 'foreign'
  const isPreStage = item.stage === 'pre_probation'
  // Super admin ที่ดูทุกบริษัท: API ไม่ส่งกติกา (แต่ละบริษัทต่างกัน) ค่าจึงเป็น 0 ให้ใช้จำนวนวันของรอบนั้นเอง
  // ขั้นที่ไม่ใช่รอบปัจจุบันจึงไม่ทราบจำนวนวัน (null) ให้แสดงข้อความแบบไม่มีตัวเลข
  const preDays = rules?.pre_probation_days || (isPreStage && item.total_days) || null
  const mainDays = rules?.probation_days || (!isPreStage && item.total_days) || null
  const mainAlertDays = rules?.probation_alert_days || (!isPreStage && item.alert_days) || null
  const heldAssets = Array.isArray(item.held_assets) ? item.held_assets : []

  async function handleSubmit(decision) {
    const trimmed = note.trim()
    if (!trimmed) {
      setNoteError(t('probation.resultModal.noteRequired'))
      noteInputRef.current?.focus()
      return
    }

    setNoteError('')
    setApiError(null)
    setSubmitting(true)
    setSubmitAction(decision)

    try {
      const response = await submitProbationResult(item.id, {
        result: decision,
        note: trimmed,
      })
      onSuccess(response)
    } catch (err) {
      const normalized = normalizeProbationError(err)
      if (normalized.code === 'VALIDATION_ERROR' || normalized.code === 'VALIDATION_FAILED') {
        const fieldNoteErr = normalized.errors?.note
        if (fieldNoteErr) {
          setNoteError(Array.isArray(fieldNoteErr) ? fieldNoteErr[0] : String(fieldNoteErr))
          noteInputRef.current?.focus()
        }
      }
      setApiError(normalized)
    } finally {
      setSubmitting(false)
      setSubmitAction(null)
    }
  }

  return (
    <div
      className="prb-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose()
        }
      }}
    >
      <div
        className="prb-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="prb-modal__handle" aria-hidden="true" />

        <div className="prb-modal__header">
          <div className="prb-modal__person">
            <EmployeeAvatar code={item.employee_code} name={item.full_name} />
            <div>
              <h2 id={titleId} className="prb-modal__title">
                {t('probation.resultModal.title', { name: item.full_name })}
              </h2>
              <p className="prb-modal__subtitle">
                {t('probation.resultModal.subtitle', {
                  code: item.employee_code,
                  company: item.company_name,
                  team: item.team_name,
                  dueDate: item.due_date,
                  daysLeft: item.days_left,
                })}
              </p>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="dialog-panel__close"
            onClick={onClose}
            disabled={submitting}
            aria-label={t('common.cancel')}
            title={t('common.cancel')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="prb-modal__body">
          <dl className="prb-modal__facts">
            <div className="prb-modal__fact-row">
              <dt>{t('probation.colEvalRound')}</dt>
              <dd>{getStageTitle(item.stage, preDays, mainDays, t)}</dd>
            </div>
            <div className="prb-modal__fact-row">
              <dt>{t('probation.colPeriod')}</dt>
              <dd>{formatDateDDMMYYYY(item.start_date)} – {formatDateDDMMYYYY(item.due_date)} ({item.days_elapsed}/{item.total_days})</dd>
            </div>
          </dl>

          {/* Stage Indicator Box */}
          {isForeign ? (
            <div className="prb-stage-grid">
              <div
                className={`prb-stage-card ${
                  isPreStage ? 'prb-stage-card--active' : 'prb-stage-card--passed'
                }`}
              >
                <div className="prb-stage-card__title">
                  <span>
                    {preDays
                      ? t('probation.resultModal.stagePre', { days: preDays })
                      : t('probation.resultModal.stagePreNoDays')}
                  </span>
                  <StatusBadge
                    variant={isPreStage ? 'warning' : 'success'}
                    label={
                      isPreStage
                        ? t('probation.resultModal.evaluating')
                        : t('probation.resultModal.passed')
                    }
                    showDot={false}
                  />
                </div>
                <span className="prb-stage-card__meta">
                  {isPreStage
                    ? t('probation.resultModal.stageRange', {
                        start: item.start_date,
                        due: item.due_date,
                        daysLeft: item.days_left,
                      })
                    : t('probation.resultModal.passedPre')}
                </span>
              </div>

              <div
                className={`prb-stage-card ${
                  !isPreStage ? 'prb-stage-card--active' : ''
                }`}
              >
                <div className="prb-stage-card__title">
                  <span>
                    {mainDays
                      ? t('probation.resultModal.stageFull2', { days: mainDays })
                      : t('probation.resultModal.stageFull2NoDays')}
                  </span>
                  <StatusBadge
                    variant={!isPreStage ? 'info' : 'neutral'}
                    label={
                      !isPreStage
                        ? t('probation.resultModal.evaluating')
                        : t('probation.resultModal.waitingForward')
                    }
                    showDot={false}
                  />
                </div>
                {(!isPreStage || mainAlertDays) && (
                  <span className="prb-stage-card__meta">
                    {!isPreStage
                      ? t('probation.resultModal.stageRange', {
                          start: item.start_date,
                          due: item.due_date,
                          daysLeft: item.days_left,
                        })
                      : t('probation.resultModal.alertDaysBefore', { days: mainAlertDays })}
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="prb-stage-card prb-stage-card--active">
              <div className="prb-stage-card__title">
                <span>
                  {getStageTitle(item.stage, preDays, mainDays, t)} ({t('probation.resultModal.includeHolidays')})
                </span>
                <StatusBadge
                  variant="info"
                  label={t('probation.resultModal.inProbation')}
                  showDot={false}
                />
              </div>
              <span className="prb-stage-card__meta">
                {t('probation.resultModal.thaiStageMeta', {
                  start: item.start_date,
                  due: item.due_date,
                  elapsed: item.days_elapsed,
                  total: item.total_days,
                  daysLeft: item.days_left,
                })}
              </span>
            </div>
          )}

          {/* Outcome Preview Box: PASS */}
          <div className="prb-info-note">
            {isPreStage ? (
              <>
                <strong>{t('probation.resultModal.passPreTitle')}</strong>{' '}
                {mainDays && mainAlertDays
                  ? t('probation.resultModal.passPreDesc', {
                      mainDays,
                      alertDays: mainAlertDays,
                    })
                  : t('probation.resultModal.passPreDescNoDays')}
              </>
            ) : (
              <>
                <strong>{t('probation.resultModal.passFullTitle')}</strong>{' '}
                {t('probation.resultModal.passFullDesc')}
              </>
            )}
          </div>

          {/* Held Assets Warning Box */}
          {heldAssets.length > 0 && (
            <div className="prb-warn-note" role="note">
              <strong>{t('probation.resultModal.heldAssetsTitle')}</strong>{' '}
              {t('probation.resultModal.heldAssetsDesc', {
                assets: heldAssets.map((a) => `${a.name} (${a.asset_code})`).join(', '),
              })}
            </div>
          )}

          {/* ไม่ผ่าน: ระบบไม่ปิดการจ้างเอง (ตกลง 9 ธ.ค. 2569) */}
          <div className="prb-warn-note" role="note">
            <strong>{t('probation.resultModal.failNoteTitle')}</strong>{' '}
            {t('probation.resultModal.failNoteDesc')}
          </div>

          {/* Required Evaluation Note */}
          <FormField
            label={t('probation.resultModal.noteLabel')}
            htmlFor={noteFieldId}
            required
            error={noteError}
          >
            <textarea
              ref={noteInputRef}
              id={noteFieldId}
              className="prb-textarea"
              value={note}
              onChange={(event) => {
                setNote(event.target.value)
                if (noteError) setNoteError('')
              }}
              placeholder={t('probation.resultModal.notePlaceholder')}
              disabled={submitting}
            />
          </FormField>

          {apiError && (
            <ErrorMessage
              title={t('probation.resultModal.submitError')}
              error={apiError}
              onDismiss={() => setApiError(null)}
              showCode
            />
          )}
        </div>

        <div className="prb-modal__footer">
          <button
            type="button"
            className="prb-btn prb-btn--danger"
            onClick={() => handleSubmit('failed')}
            disabled={submitting}
          >
            {submitting && submitAction === 'failed'
              ? t('probation.resultModal.saving')
              : t('probation.resultModal.failBtn')}
          </button>

          <button
            type="button"
            className="prb-btn prb-btn--success"
            onClick={() => handleSubmit('passed')}
            disabled={submitting}
          >
            {submitting && submitAction === 'passed'
              ? t('probation.resultModal.saving')
              : isPreStage
                ? mainDays
                  ? t('probation.resultModal.passPreBtn', { days: mainDays })
                  : t('probation.resultModal.passPreBtnNoDays')
                : t('probation.resultModal.passFullBtn', { days: mainDays })}
          </button>
        </div>
      </div>
    </div>
  )
}
