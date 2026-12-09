import { useEffect, useId, useRef, useState } from 'react'
import { normalizeProbationError, submitProbationResult } from '../../api/probation.js'
import { ErrorMessage, FormField, StatusBadge } from '../../components/common/index.js'

function getStageTitle(stage, rules) {
  const preDays = rules?.pre_probation_days ?? '-'
  const mainDays = rules?.probation_days ?? '-'
  if (stage === 'pre_probation') {
    return `ขั้นที่ 1: Pre-Probation (${preDays} วัน)`
  }
  return `ขั้นหลัก: Full Probation (${mainDays} วัน)`
}

export default function ProbationResultModal({ item, rules, onClose, onSuccess }) {
  const titleId = useId()
  const noteFieldId = useId()
  const closeBtnRef = useRef(null)
  const noteInputRef = useRef(null)

  const [note, setNote] = useState('')
  const [noteError, setNoteError] = useState('')
  const [autoResignOnFail, setAutoResignOnFail] = useState(true)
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
  const preDays = rules?.pre_probation_days ?? item.total_days
  const mainDays = rules?.probation_days ?? item.total_days
  const mainAlertDays = rules?.probation_alert_days ?? item.alert_days
  const heldAssets = Array.isArray(item.held_assets) ? item.held_assets : []

  async function handleSubmit(decision) {
    const trimmed = note.trim()
    if (!trimmed) {
      setNoteError('กรุณากรอกหมายเหตุผลการประเมินก่อนบันทึก')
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
        auto_resign_on_fail: decision === 'failed' ? autoResignOnFail : undefined,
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
          <div>
            <h2 id={titleId} className="prb-modal__title">
              บันทึกผลประเมิน: {item.full_name}
            </h2>
            <p className="prb-modal__subtitle">
              {item.employee_code} · {item.company_name} · {item.team_name} · ครบกำหนด{' '}
              {item.due_date} (เหลือ {item.days_left} วัน)
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="prb-btn"
            onClick={onClose}
            disabled={submitting}
          >
            ปิด
          </button>
        </div>

        <div className="prb-modal__body">
          {/* Stage Indicator Box */}
          {isForeign ? (
            <div className="prb-stage-grid">
              <div
                className={`prb-stage-card ${
                  isPreStage ? 'prb-stage-card--active' : 'prb-stage-card--passed'
                }`}
              >
                <div className="prb-stage-card__title">
                  <span>ขั้นที่ 1: Pre-Probation ({preDays} วัน)</span>
                  <StatusBadge
                    variant={isPreStage ? 'warning' : 'success'}
                    label={isPreStage ? 'กำลังประเมิน' : 'ผ่านแล้ว'}
                    showDot={false}
                  />
                </div>
                <span className="prb-stage-card__meta">
                  {isPreStage
                    ? `${item.start_date} – ${item.due_date} (เหลือ ${item.days_left} วัน)`
                    : 'ผ่านรอบเบื้องต้นแล้ว'}
                </span>
              </div>

              <div
                className={`prb-stage-card ${
                  !isPreStage ? 'prb-stage-card--active' : ''
                }`}
              >
                <div className="prb-stage-card__title">
                  <span>ขั้นที่ 2: Full Probation ({mainDays} วัน)</span>
                  <StatusBadge
                    variant={!isPreStage ? 'info' : 'neutral'}
                    label={!isPreStage ? 'กำลังประเมิน' : 'รอส่งต่อ'}
                    showDot={false}
                  />
                </div>
                <span className="prb-stage-card__meta">
                  {!isPreStage
                    ? `${item.start_date} – ${item.due_date} (เหลือ ${item.days_left} วัน)`
                    : `เตือนล่วงหน้า ${mainAlertDays} วัน`}
                </span>
              </div>
            </div>
          ) : (
            <div className="prb-stage-card prb-stage-card--active">
              <div className="prb-stage-card__title">
                <span>{getStageTitle(item.stage, rules)} (นับรวมวันหยุด)</span>
                <StatusBadge variant="info" label="กำลังทดลองงาน" showDot={false} />
              </div>
              <span className="prb-stage-card__meta">
                ช่วงวันที่ {item.start_date} – {item.due_date} · ผ่านไปแล้ว {item.days_elapsed}/
                {item.total_days} วัน (เหลือ {item.days_left} วัน)
              </span>
            </div>
          )}

          {/* Outcome Preview Box: PASS */}
          <div className="prb-info-note">
            {isPreStage ? (
              <>
                <strong>ผลอัตโนมัติเมื่อกด &ldquo;ผ่าน (ส่งต่อขั้นหลัก)&rdquo;:</strong>{' '}
                ระบบจะส่งต่อพนักงานต่างชาติรายนี้เข้าสู่ขั้นที่ 2: Full Probation ({mainDays} วัน)
                พร้อมตั้งการแจ้งเตือน HR ล่วงหน้า {mainAlertDays} วันโดยอัตโนมัติ
                โดยโควตาวันลายังเป็น 0 วันจนกว่าจะผ่านขั้นหลัก
              </>
            ) : (
              <>
                <strong>ผลอัตโนมัติเมื่อกด &ldquo;ผ่านทดลองงาน&rdquo;:</strong>{' '}
                ระบบจะปรับสถานะพนักงานเป็นพนักงานประจำ และสร้างโควตาวันลาอัตโนมัติตามเงื่อนไขบริษัท
                (Feature 6) พร้อมบันทึกประวัติระบบ (Audit Log)
              </>
            )}
          </div>

          {/* Held Assets Warning Box */}
          {heldAssets.length > 0 && (
            <div className="prb-warn-note" role="note">
              <strong>หมายเหตุทรัพย์สินถือครอง:</strong> พนักงานรายนี้ถือครอง{' '}
              {heldAssets.map((a) => `${a.name} (${a.asset_code})`).join(', ')} หากบันทึก
              &ldquo;ไม่ผ่านทดลองงาน&rdquo; กรุณาติดตามรับคืนทรัพย์สินให้ครบถ้วนก่อนพ้นสภาพ
            </div>
          )}

          {/* Auto-resign checkbox for FAIL */}
          <label className="prb-checkbox-row">
            <input
              type="checkbox"
              checked={autoResignOnFail}
              onChange={(event) => setAutoResignOnFail(event.target.checked)}
              disabled={submitting}
            />
            <span>
              กรณีบันทึก &ldquo;ไม่ผ่านทดลองงาน&rdquo; ให้ปรับสถานะพนักงานเป็นพ้นสภาพ
              และปิดบัญชีผู้ใช้อัตโนมัติ
            </span>
          </label>

          {/* Required Evaluation Note */}
          <FormField
            label="หมายเหตุผลการประเมิน"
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
              placeholder="ระบุสรุปผลการประเมิน พฤติกรรมการทำงาน หรือเหตุผลประกอบ..."
              disabled={submitting}
            />
          </FormField>

          {apiError && (
            <ErrorMessage
              title="ไม่สามารถบันทึกผลประเมินได้"
              error={apiError}
              onDismiss={() => setApiError(null)}
              showCode
            />
          )}
        </div>

        <div className="prb-modal__footer">
          <button
            type="button"
            className="prb-btn"
            onClick={onClose}
            disabled={submitting}
          >
            ยกเลิก
          </button>

          <button
            type="button"
            className="prb-btn prb-btn--danger"
            onClick={() => handleSubmit('failed')}
            disabled={submitting}
          >
            {submitting && submitAction === 'failed'
              ? 'กำลังบันทึก...'
              : 'ไม่ผ่านทดลองงาน'}
          </button>

          <button
            type="button"
            className="prb-btn prb-btn--success"
            onClick={() => handleSubmit('passed')}
            disabled={submitting}
          >
            {submitting && submitAction === 'passed'
              ? 'กำลังบันทึก...'
              : isPreStage
                ? `ผ่าน → ส่งต่อขั้น ${mainDays} วัน`
                : `ผ่านทดลองงาน (${mainDays} วัน)`}
          </button>
        </div>
      </div>
    </div>
  )
}
