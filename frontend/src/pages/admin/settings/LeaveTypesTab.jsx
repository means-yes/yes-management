import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../../hooks/useBodyScrollLock.js'
import {
  createLeaveType,
  deleteLeaveType,
  listLeaveTypes,
  normalizeSettingsError,
  updateLeaveType,
} from '../../../api/settings.js'
import {
  ConfirmDialog,
  DataTable,
  ErrorMessage,
  FormField,
  StatusBadge,
  SelectDropdown,
} from '../../../components/common/index.js'
import {
  getLeaveTypeDisplayName,
  isUnlimitedLeaveMax,
  isUnlimitedPaidDays,
  isUnpaidLeaveType,
} from '../../../utils/leaveTypeDisplay.js'

const EMPTY_LEAVE_FORM = {
  name: '',
  name_en: '',
  is_paid: true,
  default_days: '',
  max_days: '',
  cert_required_days: '0',
  team_overlap_ok: 'true',
  probation_exempt: 'false',
  counts_holidays: 'false',
  intern_only: 'false',
}

// ไม่มีเพดานรายปี เพดานนี้มาจากขนาดคอลัมน์ decimal(5,1) ใน Backend เท่านั้น (ผู้ใช้สั่ง 21 ธ.ค. 2569)
const MAX_LEAVE_DAYS = 9999.5

function isHalfStepNumber(n) {
  return Number.isFinite(n) && Math.round(n * 2) === n * 2
}

function validateLeaveForm(values, t) {
  const errors = {}
  if (!values.name.trim()) {
    errors.name = t('settings.leaveErrName')
  }

  let paidDays = 0
  if (values.is_paid) {
    // Backend บังคับ default_days (ไม่มีค่า "ไม่จำกัด" สำหรับวันรับค่าจ้าง) ปล่อยว่างจึงบันทึกไม่ได้
    if (values.default_days === '' || values.default_days === null || values.default_days === undefined) {
      paidDays = null
      errors.default_days = t('settings.leaveErrDefaultDays')
    } else {
      const days = Number(values.default_days)
      if (!isHalfStepNumber(days) || days < 0 || days > MAX_LEAVE_DAYS) {
        errors.default_days = t('settings.leaveErrDefaultDays')
      } else {
        paidDays = days
      }
    }
  }

  if (values.max_days !== '' && values.max_days !== null && values.max_days !== undefined) {
    const max = Number(values.max_days)
    if (!isHalfStepNumber(max) || max < 0 || max > MAX_LEAVE_DAYS || (paidDays !== null && max < paidDays)) {
      errors.max_days = t('settings.leaveErrMaxDays')
    }
  }

  const certDays = Number(values.cert_required_days)
  if (values.cert_required_days === '' || !Number.isInteger(certDays) || certDays < 0) {
    errors.cert_required_days = t('settings.leaveErrCertDays')
  }
  return errors
}

export default function LeaveTypesTab({ onSuccess }) {
  const { t, lang } = useLang()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState(null)

  const [formOpen, setFormOpen] = useState(false)
  useBodyScrollLock(formOpen)
  const [editingItem, setEditingItem] = useState(null)
  const [form, setForm] = useState(EMPTY_LEAVE_FORM)
  const [fieldErrors, setFieldErrors] = useState({})
  const [deleteTarget, setDeleteTarget] = useState(null)

  const [reloadKey, setReloadKey] = useState(0)

  const idPrefix = useId()
  const modalTitleId = useId()
  const nameInputRef = useRef(null)

  // popup เพิ่ม/แก้ไข: โฟกัสช่องชื่อตอนเปิด และปิดด้วย Esc (ไม่ปิดระหว่างบันทึก) เหมือน popup หน้าอื่น
  useEffect(() => {
    if (!formOpen) return undefined
    nameInputRef.current?.focus()
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !saving) {
        setFormOpen(false)
        setEditingItem(null)
        setForm(EMPTY_LEAVE_FORM)
        setFieldErrors({})
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [formOpen, saving])

  useEffect(() => {
    let cancelled = false

    async function run() {
      try {
        const response = await listLeaveTypes({ scope: 'all' })
        if (!cancelled) {
          setItems(response?.data ?? [])
          setError(null)
        }
      } catch (err) {
        if (!cancelled) {
          setError(normalizeSettingsError(err))
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    run()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const triggerReload = useCallback(() => {
    setLoading(true)
    setError(null)
    setReloadKey((prev) => prev + 1)
  }, [])

  function handleOpenCreate() {
    setEditingItem(null)
    setForm(EMPTY_LEAVE_FORM)
    setFieldErrors({})
    setError(null)
    setFormOpen(true)
  }

  function handleOpenEdit(row) {
    const unpaid = isUnpaidLeaveType(row)
    setEditingItem(row)
    setForm({
      name: row.name ?? '',
      name_en: row.name_en ?? '',
      is_paid: !unpaid,
      default_days: unpaid
        ? '0'
        : row.default_days === null || row.default_days === undefined
          ? ''
          : String(row.default_days),
      max_days: isUnlimitedLeaveMax(row.max_days) ? '' : String(row.max_days),
      cert_required_days: String(row.cert_required_days ?? 0),
      team_overlap_ok: row.team_overlap_ok ? 'true' : 'false',
      probation_exempt: row.probation_exempt ? 'true' : 'false',
      counts_holidays: row.counts_holidays ? 'true' : 'false',
      intern_only: row.intern_only ? 'true' : 'false',
    })
    setFieldErrors({})
    setError(null)
    setFormOpen(true)
  }

  function handleCancelForm() {
    setFormOpen(false)
    setEditingItem(null)
    setForm(EMPTY_LEAVE_FORM)
    setFieldErrors({})
  }

  function handleFieldChange(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }))
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[field]
        return next
      })
    }
  }

  function handleTogglePaid(checked) {
    setForm((prev) => ({
      ...prev,
      is_paid: checked,
      default_days: checked ? (prev.default_days === '0' ? '' : prev.default_days) : '0',
    }))
    if (fieldErrors.default_days) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next.default_days
        return next
      })
    }
  }

  async function handleSubmitForm(event) {
    event.preventDefault()
    setError(null)
    const validation = validateLeaveForm(form, t)
    if (Object.keys(validation).length > 0) {
      setFieldErrors(validation)
      return
    }

    const rawPaid = String(form.default_days ?? '').trim()
    const paidDays = !form.is_paid ? 0 : rawPaid === '' ? null : Number(rawPaid)
    const rawMax = String(form.max_days ?? '').trim()
    const payload = {
      name: form.name.trim(),
      name_en: form.name_en.trim() || null,
      is_paid: Boolean(form.is_paid),
      default_days: paidDays,
      // ปล่อยว่าง = null (ไม่จำกัดวันลาสูงสุด/ปี)
      max_days: rawMax === '' ? null : Number(rawMax),
      cert_required_days: Number(form.cert_required_days),
      team_overlap_ok: form.team_overlap_ok === 'true',
      probation_exempt: form.probation_exempt === 'true',
      counts_holidays: form.counts_holidays === 'true',
      intern_only: form.intern_only === 'true',
    }

    setSaving(true)
    try {
      if (editingItem) {
        await updateLeaveType(editingItem.id, payload)
      } else {
        await createLeaveType(payload)
      }
      handleCancelForm()
      triggerReload()
      onSuccess?.(t('settings.leaveSaveSuccess'))
    } catch (err) {
      const normalized = normalizeSettingsError(err)
      setError(normalized)
      if (normalized.errors && Object.keys(normalized.errors).length > 0) {
        setFieldErrors(normalized.errors)
      }
    } finally {
      setSaving(false)
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    setError(null)
    try {
      await deleteLeaveType(deleteTarget.id)
      setDeleteTarget(null)
      triggerReload()
      onSuccess?.(t('settings.leaveDeleteSuccess'))
    } catch (err) {
      setError(normalizeSettingsError(err))
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  const columns = [
    {
      key: 'name',
      label: t('settings.leaveColName'),
      render: (row) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <strong className="audit-cell-primary">
            {getLeaveTypeDisplayName(row, lang, t)}
          </strong>
          {/* ป้ายสีม่วงแบบเดียวกับป้ายใต้ชื่อนักศึกษาฝึกงาน */}
          {row.intern_only && <span className="intern-tag">{t('settings.leaveInternOnlyTag')}</span>}
        </div>
      ),
    },
    {
      key: 'default_days',
      label: t('settings.leaveColQuota'),
      render: (row) =>
        isUnpaidLeaveType(row) ? (
          <StatusBadge variant="neutral" label={t('settings.leaveUnpaidBadge')} showDot={false} />
        ) : isUnlimitedPaidDays(row) ? (
          <StatusBadge variant="info" label={t('settings.leaveMaxUnlimited')} showDot={false} />
        ) : (
          t('settings.leaveDaysUnit', { days: row.default_days })
        ),
    },
    {
      key: 'max_days',
      label: t('settings.leaveColMax'),
      render: (row) =>
        isUnlimitedLeaveMax(row.max_days) ? (
          <StatusBadge variant="info" label={t('settings.leaveMaxUnlimited')} showDot={false} />
        ) : Number(row.max_days) > Number(row.default_days ?? 0) && Number(row.default_days ?? 0) > 0 ? (
          t('settings.leaveMaxWithUnpaid', {
            max: row.max_days,
            unpaid: Number(row.max_days) - Number(row.default_days ?? 0),
          })
        ) : (
          t('settings.leaveDaysUnit', { days: row.max_days })
        ),
    },
    {
      key: 'team_overlap_ok',
      label: t('settings.leaveColOverlap'),
      render: (row) => (
        <StatusBadge
          variant={row.team_overlap_ok ? 'success' : 'danger'}
          label={row.team_overlap_ok ? t('settings.leaveOverlapOk') : t('settings.leaveOverlapNo')}
        />
      ),
    },
    {
      key: 'cert_required_days',
      label: t('settings.leaveColCert'),
      render: (row) =>
        Number(row.cert_required_days) > 0 ? (
          <StatusBadge
            variant="warning"
            label={t('settings.leaveCertDays', { days: row.cert_required_days })}
          />
        ) : (
          <StatusBadge variant="neutral" label={t('settings.leaveCertNone')} />
        ),
    },
    {
      key: 'probation_exempt',
      label: t('settings.leaveColProbation'),
      render: (row) => (
        <StatusBadge
          variant={row.probation_exempt ? 'info' : 'neutral'}
          label={row.probation_exempt ? t('settings.leaveProbationOk') : t('settings.leaveProbationNo')}
        />
      ),
    },
    {
      key: 'counts_holidays',
      label: t('settings.leaveColHolidays'),
      render: (row) => (
        <StatusBadge
          variant={row.counts_holidays ? 'warning' : 'neutral'}
          label={
            row.counts_holidays
              ? t('settings.leaveHolidaysInclude')
              : t('settings.leaveHolidaysWorkOnly')
          }
        />
      ),
    },
    {
      key: 'actions',
      label: t('settings.leaveColActions'),
      render: (row) => (
        <div className="settings-row-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => handleOpenEdit(row)}
            disabled={saving || deleting}
          >
            {t('settings.leaveEditBtn')}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => setDeleteTarget(row)}
            disabled={saving || deleting}
          >
            {t('settings.leaveDeleteBtn')}
          </button>
        </div>
      ),
    },
  ]

  return (
    <div className="settings-card-stack">
      <div className="settings-section-head">
        <div>
          <h2 className="settings-section-title">{t('settings.leaveTitle')}</h2>
          <p className="settings-section-sub">{t('settings.leaveSubtitle')}</p>
        </div>

        <div className="settings-section-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleOpenCreate}
            disabled={saving || deleting}
          >
            {t('settings.leaveAddBtn')}
          </button>
        </div>
      </div>

      {/* ขณะเปิด popup ข้อผิดพลาดของการบันทึกแสดงใน popup แทน (ไม่ให้ซ้อนอยู่หลัง backdrop) */}
      {error && !formOpen && (
        <ErrorMessage
          error={error}
          title={t('settings.leaveErrorTitle')}
          onRetry={items.length === 0 ? triggerReload : undefined}
          onDismiss={() => setError(null)}
          showCode
        />
      )}

      {formOpen && (
        <div
          className="settings-modal-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget && !saving) handleCancelForm()
          }}
        >
          <div
            className="settings-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={modalTitleId}
          >
            <form onSubmit={handleSubmitForm} noValidate className="settings-modal__form">
              <div className="settings-modal__header">
                <h2 id={modalTitleId} className="settings-modal__title">
                  {editingItem
                    ? t('settings.leaveFormEditTitle', {
                        name: getLeaveTypeDisplayName(editingItem, lang, t),
                      })
                    : t('settings.leaveFormAddTitle')}
                </h2>
                <button
                  type="button"
                  className="dialog-panel__close"
                  onClick={handleCancelForm}
                  disabled={saving}
                  aria-label={t('common.close')}
                >
                  ×
                </button>
              </div>

              <div className="settings-modal__body">
                {error && (
                  <ErrorMessage
                    error={error}
                    title={t('settings.leaveErrorTitle')}
                    onDismiss={() => setError(null)}
                    showCode
                  />
                )}

          <div className="settings-form-grid">
            <FormField
              label={t('settings.leaveFieldName')}
              htmlFor={`${idPrefix}-name`}
              required
              error={fieldErrors.name}
            >
              <input
                id={`${idPrefix}-name`}
                ref={nameInputRef}
                type="text"
                className="input-control"
                placeholder={t('settings.leaveFieldNamePlaceholder')}
                value={form.name}
                onChange={(event) => handleFieldChange('name', event.target.value)}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.name)}
              />
            </FormField>

            <FormField
              label={t('settings.leaveFieldNameEn')}
              htmlFor={`${idPrefix}-name-en`}
              helperText={t('settings.leaveFieldNameEnHelper')}
              error={fieldErrors.name_en}
            >
              <input
                id={`${idPrefix}-name-en`}
                type="text"
                className="input-control"
                placeholder={t('settings.leaveFieldNameEnPlaceholder')}
                value={form.name_en}
                onChange={(event) => handleFieldChange('name_en', event.target.value)}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.name_en)}
              />
            </FormField>

            <FormField
              label={t('settings.leaveFieldIsPaid')}
              htmlFor={`${idPrefix}-is-paid`}
              helperText={t('settings.leaveFieldIsPaidHelper')}
            >
              <SelectDropdown
                id={`${idPrefix}-is-paid`}
                className="input-control"
                value={form.is_paid ? 'true' : 'false'}
                onChange={(event) => handleTogglePaid(event.target.value === 'true')}
                disabled={saving}
              >
                <option value="true">{t('settings.leaveIsPaidYes')}</option>
                <option value="false">{t('settings.leaveIsPaidNo')}</option>
              </SelectDropdown>
            </FormField>

            <FormField
              label={t('settings.leaveFieldDefaultDays')}
              htmlFor={`${idPrefix}-days`}
              helperText={
                form.is_paid
                  ? t('settings.leaveFieldDefaultDaysHelper')
                  : t('settings.leaveFieldDefaultDaysUnpaidHelper')
              }
              error={fieldErrors.default_days}
            >
              <input
                id={`${idPrefix}-days`}
                type="number"
                min="0"
                max={MAX_LEAVE_DAYS}
                step="0.5"
                className="input-control"
                placeholder={form.is_paid ? t('settings.leaveFieldMaxDaysPlaceholder') : '0'}
                value={form.is_paid ? form.default_days : '0'}
                onChange={(event) => handleFieldChange('default_days', event.target.value)}
                disabled={saving || !form.is_paid}
                aria-invalid={Boolean(fieldErrors.default_days)}
              />
            </FormField>

            <FormField
              label={t('settings.leaveFieldMaxDays')}
              htmlFor={`${idPrefix}-max`}
              helperText={t('settings.leaveFieldMaxDaysHelper')}
              error={fieldErrors.max_days}
            >
              <input
                id={`${idPrefix}-max`}
                type="number"
                min="0"
                max={MAX_LEAVE_DAYS}
                step="0.5"
                className="input-control"
                placeholder={t('settings.leaveFieldMaxDaysPlaceholder')}
                value={form.max_days}
                onChange={(event) => handleFieldChange('max_days', event.target.value)}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.max_days)}
              />
            </FormField>

            <FormField
              label={t('settings.leaveFieldCertDays')}
              htmlFor={`${idPrefix}-cert`}
              helperText={t('settings.leaveFieldCertHelper')}
              error={fieldErrors.cert_required_days}
            >
              <input
                id={`${idPrefix}-cert`}
                type="number"
                min="0"
                step="1"
                className="input-control"
                value={form.cert_required_days}
                onChange={(event) => handleFieldChange('cert_required_days', event.target.value)}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.cert_required_days)}
              />
            </FormField>

            <FormField label={t('settings.leaveFieldOverlap')} htmlFor={`${idPrefix}-overlap`}>
              <SelectDropdown
                id={`${idPrefix}-overlap`}
                className="input-control"
                value={form.team_overlap_ok}
                onChange={(event) => handleFieldChange('team_overlap_ok', event.target.value)}
                disabled={saving}
              >
                <option value="true">{t('settings.leaveOptOverlapOk')}</option>
                <option value="false">{t('settings.leaveOptOverlapNo')}</option>
              </SelectDropdown>
            </FormField>

            <FormField label={t('settings.leaveFieldProbation')} htmlFor={`${idPrefix}-probation`}>
              <SelectDropdown
                id={`${idPrefix}-probation`}
                className="input-control"
                value={form.probation_exempt}
                onChange={(event) => handleFieldChange('probation_exempt', event.target.value)}
                disabled={saving}
              >
                <option value="true">{t('settings.leaveOptProbationOk')}</option>
                <option value="false">{t('settings.leaveOptProbationNo')}</option>
              </SelectDropdown>
            </FormField>

            <FormField label={t('settings.leaveFieldHolidays')} htmlFor={`${idPrefix}-holidays`}>
              <SelectDropdown
                id={`${idPrefix}-holidays`}
                className="input-control"
                value={form.counts_holidays}
                onChange={(event) => handleFieldChange('counts_holidays', event.target.value)}
                disabled={saving}
              >
                <option value="false">{t('settings.leaveOptHolidaysWorkOnly')}</option>
                <option value="true">{t('settings.leaveOptHolidaysInclude')}</option>
              </SelectDropdown>
            </FormField>

            {/* ผู้ใช้ประเภทนี้ (22 ธ.ค. 2569): เฉพาะนักศึกษาฝึกงาน = Intern ยื่นได้เฉพาะประเภทนี้ และพนักงานอื่นยื่นไม่ได้ทันที */}
            <FormField
              label={t('settings.leaveFieldInternOnly')}
              htmlFor={`${idPrefix}-intern-only`}
              helperText={form.intern_only === 'true' ? t('settings.leaveInternOnlyWarn') : undefined}
            >
              <SelectDropdown
                id={`${idPrefix}-intern-only`}
                className="input-control"
                value={form.intern_only}
                onChange={(event) => handleFieldChange('intern_only', event.target.value)}
                disabled={saving}
              >
                <option value="false">{t('settings.leaveOptInternOnlyNo')}</option>
                <option value="true">{t('settings.leaveOptInternOnlyYes')}</option>
              </SelectDropdown>
            </FormField>
          </div>
              </div>

              <div className="settings-modal__footer">
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? t('settings.leaveSaving') : t('settings.leaveSaveBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DataTable
        columns={columns}
        rows={items}
        rowKey="id"
        loading={loading}
        emptyMessage={t('settings.leaveEmpty')}
        mobileCardView
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('settings.leaveDeleteTitle')}
        description={
          deleteTarget
            ? t('settings.leaveDeleteDesc', {
                name: getLeaveTypeDisplayName(deleteTarget, lang, t),
              })
            : ''
        }
        variant="danger"
        confirmLabel={t('settings.leaveDeleteConfirm')}
        cancelLabel={t('settings.leaveCancelBtn')}
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
