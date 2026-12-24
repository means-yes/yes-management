import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLocation, useOutletContext } from 'react-router-dom'
import {
  createPatchNote,
  deletePatchNote,
  listPatchNotes,
  markPatchNotesRead,
  PATCH_NOTE_AUDIENCES,
  PATCH_NOTE_MENUS,
  PATCH_NOTE_TYPES,
  toPatchNoteError,
  updatePatchNote,
} from '../../api/patchNotes.js'
import {
  ConfirmDialog,
  ErrorMessage,
  FormField,
  LoadingState,
  SelectDropdown,
  StatusBadge,
  Toast,
} from '../../components/common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { activeLocale } from '../../i18n/index.js'
import { formatTime } from '../attendanceFormat.js'
import './patchNotes.css'

/**
 * อัปเดตระบบ (Feature 16 · Patch Notes · ผู้ใช้สั่งเพิ่ม 18 ธ.ค. 2569)
 * - /patch-notes (มุมมองส่วนตัว ทุก role): เฉพาะอัปเดตส่วนตัว
 * - /admin/patch-notes (มุมมองผู้ดูแล SA, Admin, HR): อัปเดตทั้งส่วนตัวและผู้ดูแล กรองกลุ่มได้ · SA เพิ่ม แก้ ลบ
 * - โหลดรายการก่อนแล้วจึงทำเครื่องหมายอ่านแล้ว รายการที่ยังไม่ได้อ่านจึงมีป้าย "ใหม่" ในการเปิดครั้งนี้
 */

const TYPE_VARIANTS = { feature: 'info', improvement: 'success', fix: 'warning' }
const PER_PAGE = 20

const EMPTY_FORM = { audience: 'personal', type: 'feature', menu: 'general', title: '', body: '', published_at: '' }

/** วันที่ (YYYY-MM-DD) ตามเขต Asia/Bangkok ใช้จัดกลุ่มรายการตามวัน */
function bangkokYmd(iso) {
  return new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' })
}

/** ISO → ค่าของช่อง datetime-local (YYYY-MM-DDTHH:mm) ตามเวลา Asia/Bangkok */
function toLocalInput(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Bangkok' }).slice(0, 16).replace(' ', 'T')
}

function formatDayHeading(ymd) {
  return new Date(`${ymd}T00:00:00+07:00`).toLocaleDateString(activeLocale(), {
    timeZone: 'Asia/Bangkok',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

export default function PatchNotesPage() {
  const { role } = useAuth()
  const { t } = useLang()
  const location = useLocation()
  const outletCtx = useOutletContext() || {}
  const updateNavBadge = outletCtx.updateNavBadge
  const formId = useId()

  const scope = location.pathname.startsWith('/admin') ? 'all' : 'personal'

  const [notes, setNotes] = useState([])
  const [meta, setMeta] = useState({
    current_page: 1,
    last_page: 1,
    total: 0,
    counts: { all: 0, feature: 0, improvement: 0, fix: 0 },
    can_manage: false,
  })
  const [typeFilter, setTypeFilter] = useState('')
  const [menuFilter, setMenuFilter] = useState('')
  const [audienceFilter, setAudienceFilter] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const [toast, setToast] = useState(null)

  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [formError, setFormError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const canManage = scope === 'all' && Boolean(meta.can_manage)

  // ตัวเลขบนเมนู: อัปเดตทั้ง 2 เมนูจากผลล่าสุดของ Backend
  const applyUnread = useCallback(
    (unread) => {
      if (!unread) return
      updateNavBadge?.('/patch-notes', unread.personal ?? 0)
      if (unread.all !== null && unread.all !== undefined) updateNavBadge?.('/admin/patch-notes', unread.all)
    },
    [updateNavBadge],
  )

  const markRead = useCallback(async () => {
    try {
      const res = await markPatchNotesRead(scope, role)
      applyUnread(res?.data)
    } catch {
      // ทำเครื่องหมายไม่สำเร็จไม่กระทบการแสดงรายการ ตัวเลขจะถูกนับใหม่ในการเปิดครั้งถัดไป
    }
  }, [scope, role, applyUnread])

  // 2 route ใช้ key ต่างกันใน App.jsx สลับมุมมองแล้วหน้านี้ถูกสร้างใหม่ ตัวกรองจึงเริ่มใหม่เอง
  const markedRef = useRef(false)

  useEffect(() => {
    let active = true
    const run = async () => {
      setLoading(true)
      setError(null)
      try {
        const res = await listPatchNotes(
          { scope, audience: audienceFilter, type: typeFilter, menu: menuFilter, page, per_page: PER_PAGE },
          role,
        )
        if (!active) return
        setNotes(res?.data || [])
        if (res?.meta) setMeta((prev) => ({ ...prev, ...res.meta, counts: res.meta.counts || prev.counts }))
        // ทำเครื่องหมายอ่านแล้วครั้งเดียวต่อการเปิดหน้า (หลังได้รายการพร้อมป้าย "ใหม่" แล้ว)
        if (!markedRef.current) {
          markedRef.current = true
          markRead()
        }
      } catch (err) {
        if (active) setError(toPatchNoteError(err, t))
      } finally {
        if (active) setLoading(false)
      }
    }
    run()
    return () => {
      active = false
    }
  }, [scope, audienceFilter, typeFilter, menuFilter, page, refreshTick, role, markRead, t])

  const groups = useMemo(() => {
    const byDay = []
    for (const note of notes) {
      const ymd = bangkokYmd(note.published_at)
      const last = byDay[byDay.length - 1]
      if (last && last.ymd === ymd) last.items.push(note)
      else byDay.push({ ymd, items: [note] })
    }
    return byDay
  }, [notes])

  const tabs = useMemo(
    () => [
      { key: '', label: t('patchNotes.types.all'), count: meta.counts?.all ?? 0 },
      ...PATCH_NOTE_TYPES.map((type) => ({
        key: type,
        label: t(`patchNotes.types.${type}`),
        count: meta.counts?.[type] ?? 0,
      })),
    ],
    [meta.counts, t],
  )

  function openCreate() {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setFormError(null)
    setFormOpen(true)
  }

  function openEdit(note) {
    setEditingId(note.id)
    setForm({
      audience: note.audience,
      type: note.type,
      menu: note.menu,
      title: note.title,
      body: note.body,
      published_at: toLocalInput(note.published_at),
    })
    setFormError(null)
    setFormOpen(true)
  }

  function closeForm() {
    if (saving) return
    setFormOpen(false)
  }

  function updateForm(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setFormError(null)
    try {
      if (editingId) await updatePatchNote(editingId, form)
      else await createPatchNote(form)
      setFormOpen(false)
      setToast({ variant: 'success', message: t(editingId ? 'patchNotes.updatedToast' : 'patchNotes.createdToast') })
      setRefreshTick((n) => n + 1)
      // ผู้เพิ่มเห็นรายการแล้ว ไม่ต้องนับเป็นรายการใหม่ของตนเอง
      markRead()
    } catch (err) {
      setFormError(toPatchNoteError(err, t))
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    try {
      await deletePatchNote(target.id)
      setToast({ variant: 'success', message: t('patchNotes.deletedToast') })
      setRefreshTick((n) => n + 1)
      markRead()
    } catch (err) {
      setError(toPatchNoteError(err, t))
    }
  }

  const fieldErrors = formError?.errors || {}

  return (
    <div className="pn-page">
      {toast && <Toast variant={toast.variant} message={toast.message} onClose={() => setToast(null)} />}

      <section className="pn-card">
        <div className="pn-tabs-wrap">
          <div className="pn-tabs" role="tablist" aria-label={t('patchNotes.typeTabsAria')}>
            {tabs.map((tab) => {
              const active = typeFilter === tab.key
              return (
                <button
                  key={tab.key || 'all'}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`pn-tab${active ? ' pn-tab--active' : ''}`}
                  onClick={() => {
                    setTypeFilter(tab.key)
                    setPage(1)
                  }}
                >
                  <span>{tab.label}</span>
                  <span className="pn-tab__count">{tab.count}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="pn-toolbar">
          <div className="pn-toolbar__filters">
            <SelectDropdown
              value={menuFilter}
              onChange={(e) => {
                setMenuFilter(e.target.value)
                setPage(1)
              }}
              aria-label={t('patchNotes.menuFilterAria')}
            >
              <option value="">{t('patchNotes.allMenus')}</option>
              {PATCH_NOTE_MENUS.map((menu) => (
                <option key={menu} value={menu}>
                  {t(`patchNotes.menus.${menu}`)}
                </option>
              ))}
            </SelectDropdown>
            {scope === 'all' && (
              <SelectDropdown
                value={audienceFilter}
                onChange={(e) => {
                  setAudienceFilter(e.target.value)
                  setPage(1)
                }}
                aria-label={t('patchNotes.audienceFilterAria')}
              >
                <option value="">{t('patchNotes.allAudiences')}</option>
                {PATCH_NOTE_AUDIENCES.map((audience) => (
                  <option key={audience} value={audience}>
                    {t(`patchNotes.audiences.${audience}`)}
                  </option>
                ))}
              </SelectDropdown>
            )}
          </div>
          {canManage && (
            <button type="button" className="btn btn-primary" onClick={openCreate}>
              {t('patchNotes.addBtn')}
            </button>
          )}
        </div>

        {error && (
          <div className="pn-error">
            <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />
          </div>
        )}

        {loading ? (
          <LoadingState />
        ) : notes.length === 0 ? (
          <div className="pn-empty">
            <p className="pn-empty__title">{t('patchNotes.emptyTitle')}</p>
            <p className="pn-empty__desc">{t('patchNotes.emptyDesc')}</p>
          </div>
        ) : (
          <div className="pn-timeline">
            {groups.map((group) => (
              <section key={group.ymd} className="pn-day" aria-label={formatDayHeading(group.ymd)}>
                <h3 className="pn-day__heading">{formatDayHeading(group.ymd)}</h3>
                <ul className="pn-day__list">
                  {group.items.map((note) => (
                    <li key={note.id} className={`pn-item${note.is_read ? '' : ' pn-item--new'}`}>
                      <div className="pn-item__top">
                        <div className="pn-item__badges">
                          {!note.is_read && !note.is_scheduled && <span className="pn-new">{t('patchNotes.newBadge')}</span>}
                          <StatusBadge
                            variant={TYPE_VARIANTS[note.type] || 'neutral'}
                            label={t(`patchNotes.types.${note.type}`)}
                            showDot={false}
                          />
                          <span className="pn-tag">{t(`patchNotes.menus.${note.menu}`)}</span>
                          {scope === 'all' && (
                            <span className={`pn-tag pn-tag--${note.audience}`}>
                              {t(`patchNotes.audiences.${note.audience}`)}
                            </span>
                          )}
                          {note.is_scheduled && <span className="pn-tag pn-tag--scheduled">{t('patchNotes.scheduledBadge')}</span>}
                        </div>
                        <time className="pn-item__time" dateTime={note.published_at}>
                          {t('patchNotes.timeAt', { time: formatTime(note.published_at) })}
                        </time>
                      </div>
                      <h4 className="pn-item__title">{note.title}</h4>
                      {note.items?.length > 0 && (
                        <ul className="pn-item__changes">
                          {note.items.map((line, index) => (
                            <li key={index}>{line}</li>
                          ))}
                        </ul>
                      )}
                      {canManage && (
                        <div className="pn-item__actions">
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(note)}>
                            {t('patchNotes.editBtn')}
                          </button>
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => setDeleteTarget(note)}>
                            {t('patchNotes.deleteBtn')}
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        {!loading && meta.total > 0 && meta.last_page > 1 && (
          <div className="pn-pagination">
            <span className="pn-pagination__info">
              {t('patchNotes.pageInfo', { current: meta.current_page, last: meta.last_page, total: meta.total })}
            </span>
            <div className="pn-pagination__actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={meta.current_page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {t('patchNotes.prevPage')}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={meta.current_page >= meta.last_page}
                onClick={() => setPage((p) => Math.min(meta.last_page, p + 1))}
              >
                {t('patchNotes.nextPage')}
              </button>
            </div>
          </div>
        )}
      </section>

      <PatchNoteDialog
        open={formOpen}
        title={editingId ? t('patchNotes.editTitle') : t('patchNotes.addTitle')}
        busy={saving}
        onClose={closeForm}
      >
        {formError && <ErrorMessage error={formError} showCode />}
        <form id={formId} className="pn-form" onSubmit={handleSubmit} noValidate>
          <div className="pn-form__row">
            <FormField label={t('patchNotes.form.audience')} htmlFor="pn-audience" required error={fieldErrors.audience}>
              <SelectDropdown id="pn-audience" value={form.audience} onChange={(e) => updateForm('audience', e.target.value)}>
                {PATCH_NOTE_AUDIENCES.map((audience) => (
                  <option key={audience} value={audience}>
                    {t(`patchNotes.audiences.${audience}`)}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>
            <FormField label={t('patchNotes.form.type')} htmlFor="pn-type" required error={fieldErrors.type}>
              <SelectDropdown id="pn-type" value={form.type} onChange={(e) => updateForm('type', e.target.value)}>
                {PATCH_NOTE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(`patchNotes.types.${type}`)}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>
            <FormField label={t('patchNotes.form.menu')} htmlFor="pn-menu" required error={fieldErrors.menu}>
              <SelectDropdown id="pn-menu" value={form.menu} onChange={(e) => updateForm('menu', e.target.value)}>
                {PATCH_NOTE_MENUS.map((menu) => (
                  <option key={menu} value={menu}>
                    {t(`patchNotes.menus.${menu}`)}
                  </option>
                ))}
              </SelectDropdown>
            </FormField>
          </div>
          <FormField label={t('patchNotes.form.title')} htmlFor="pn-title" required error={fieldErrors.title}>
            <input
              id="pn-title"
              type="text"
              className="input-control"
              maxLength={200}
              value={form.title}
              onChange={(e) => updateForm('title', e.target.value)}
              placeholder={t('patchNotes.form.titlePlaceholder')}
            />
          </FormField>
          <FormField
            label={t('patchNotes.form.body')}
            htmlFor="pn-body"
            required
            helperText={t('patchNotes.form.bodyHelper')}
            error={fieldErrors.body}
          >
            <textarea
              id="pn-body"
              className="input-control pn-textarea"
              maxLength={5000}
              value={form.body}
              onChange={(e) => updateForm('body', e.target.value)}
              placeholder={t('patchNotes.form.bodyPlaceholder')}
            />
          </FormField>
          <FormField
            label={t('patchNotes.form.publishedAt')}
            htmlFor="pn-published"
            helperText={t(editingId ? 'patchNotes.form.publishedAtEditHelper' : 'patchNotes.form.publishedAtHelper')}
            error={fieldErrors.published_at}
          >
            <input
              id="pn-published"
              type="datetime-local"
              className="input-control"
              value={form.published_at}
              onChange={(e) => updateForm('published_at', e.target.value)}
            />
          </FormField>
        </form>
        <div className="dialog-panel__actions">
          <button type="button" className="btn btn-secondary" disabled={saving} onClick={closeForm}>
            {t('patchNotes.cancelBtn')}
          </button>
          <button type="submit" form={formId} className="btn btn-primary" disabled={saving}>
            {saving ? t('patchNotes.savingBtn') : t('patchNotes.saveBtn')}
          </button>
        </div>
      </PatchNoteDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('patchNotes.deleteTitle')}
        description={t('patchNotes.deleteMessage', { title: deleteTarget?.title || '' })}
        confirmLabel={t('patchNotes.deleteConfirmBtn')}
        cancelLabel={t('patchNotes.cancelBtn')}
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}

/**
 * Pop up ฟอร์มเพิ่ม / แก้ไขอัปเดต (สไตล์ dialog-backdrop / dialog-panel เดียวกับ ConfirmDialog)
 * ปิดด้วยพื้นหลังเฉพาะเมื่อกดและปล่อยเมาส์บนพื้นหลังทั้งคู่ · ระหว่างบันทึกปิดไม่ได้
 */
function PatchNoteDialog({ open, title, busy, onClose, children }) {
  const titleId = useId()
  const pressedOnBackdropRef = useRef(false)
  useBodyScrollLock(Boolean(open))

  useEffect(() => {
    if (!open) return undefined
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !busy) onClose?.()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, busy, onClose])

  if (!open) return null
  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        pressedOnBackdropRef.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        const pressedOnBackdrop = pressedOnBackdropRef.current
        pressedOnBackdropRef.current = false
        if (pressedOnBackdrop && event.target === event.currentTarget && !busy) onClose?.()
      }}
    >
      <div className="dialog-panel pn-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="dialog-panel__head">
          <h2 id={titleId} className="dialog-panel__title">
            {title}
          </h2>
          <button
            type="button"
            className="dialog-panel__close"
            onClick={onClose}
            disabled={busy}
            aria-label={t('common.close')}
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
