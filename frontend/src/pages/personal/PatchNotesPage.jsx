import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useOutletContext } from 'react-router-dom'
import {
  createPatchNote,
  deletePatchNote,
  listPatchNotes,
  markPatchNotesRead,
  PATCH_NOTE_STAFF_ROLES,
  toPatchNoteError,
  updatePatchNote,
} from '../../api/patchNotes.js'
import {
  ConfirmDialog,
  ErrorMessage,
  FormField,
  FormModal,
  LoadingState,
  StatusBadge,
  Toast,
} from '../../components/common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { activeLocale } from '../../i18n/index.js'
import { formatTime } from '../attendanceFormat.js'
import './patchNotes.css'

/**
 * อัปเดตระบบ (Feature 16 · Patch Notes · ผู้ใช้สั่งเพิ่ม 18 ธ.ค. 2569)
 * - รายการเดียวเรียงตามวัน ไม่จำแนกประเภทงาน เมนู หรือกลุ่มผู้ใช้ (ผู้ใช้สั่ง 24 ธ.ค. 2569)
 * - /patch-notes และ /admin/patch-notes แสดงรายการเดียวกัน ขอบเขตขึ้นกับ role ไม่ขึ้นกับมุมมอง
 *   SA, Admin, HR เห็นทุกรายการ · role อื่นไม่เห็นอัปเดตเดิมของผู้ดูแล (Backend กรอง) · SA เพิ่ม แก้ ลบ
 * - โหลดรายการก่อนแล้วจึงทำเครื่องหมายอ่านแล้ว รายการที่ยังไม่ได้อ่านจึงมีป้าย "ใหม่" ในการเปิดครั้งนี้
 */

const PER_PAGE = 20

const EMPTY_FORM = { title: '', body: '', published_at: '' }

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

/** กระดิ่งแบบเดียวกับเมนูการแจ้งเตือน (AppLayout) · ความหมายอยู่ที่ป้าย "ใหม่" ข้างกันแล้ว จึงซ่อนจากโปรแกรมอ่านหน้าจอ */
function BellIcon() {
  return (
    <svg
      className="pn-new-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  )
}

export default function PatchNotesPage() {
  const { role } = useAuth()
  const { t } = useLang()
  const location = useLocation()
  const { setHeaderActions, updateNavBadge } = useOutletContext() || {}

  // แยกขอบเขตตามมุมมอง: ส่วนตัว (/patch-notes) และผู้ดูแล (/admin/patch-notes)
  const isAdminView = location.pathname.startsWith('/admin/')
  const scope = isAdminView && PATCH_NOTE_STAFF_ROLES.includes(role) ? 'all' : 'personal'

  const [notes, setNotes] = useState([])
  const [meta, setMeta] = useState({ current_page: 1, last_page: 1, total: 0, can_manage: false })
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

  const canManage = Boolean(meta.can_manage)

  // อัปเดตตัวเลขแจ้งเตือนแยกกันระหว่างมุมมองส่วนตัว (personal) และผู้ดูแล (ส่วนต่าง all - personal)
  const markRead = useCallback(async () => {
    try {
      const res = await markPatchNotesRead(scope, role)
      if (!res?.data) return
      const personalUnread = Number(res.data.personal) || 0
      const adminUnread =
        res.data.all !== null && res.data.all !== undefined
          ? Math.max(0, (Number(res.data.all) || 0) - personalUnread)
          : 0
      updateNavBadge?.('/patch-notes', personalUnread)
      updateNavBadge?.('/admin/patch-notes', adminUnread)
    } catch {
      // ทำเครื่องหมายไม่สำเร็จไม่กระทบการแสดงรายการ ตัวเลขจะถูกนับใหม่ในการเปิดครั้งถัดไป
    }
  }, [scope, role, updateNavBadge])

  const markedRef = useRef(false)

  useEffect(() => {
    let active = true
    const run = async () => {
      setLoading(true)
      setError(null)
      try {
        const res = await listPatchNotes({ scope, page, per_page: PER_PAGE }, role)
        if (!active) return
        setNotes(res?.data || [])
        if (res?.meta) {
          setMeta((prev) => ({ ...prev, ...res.meta }))
          // ลบรายการสุดท้ายของหน้าสุดท้ายแล้ว: กลับไปหน้าที่ยังมีรายการ
          if (page > res.meta.last_page) setPage(res.meta.last_page)
        }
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
  }, [scope, page, refreshTick, role, markRead, t])

  // ปุ่มเพิ่มอยู่ที่ส่วนหัวของหน้าเหมือนหน้าพนักงานและทรัพย์สิน
  useEffect(() => {
    if (!setHeaderActions || !canManage) return undefined
    setHeaderActions(
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => {
          setEditingId(null)
          setForm(EMPTY_FORM)
          setFormError(null)
          setFormOpen(true)
        }}
      >
        {t('patchNotes.addBtn')}
      </button>,
    )
    return () => setHeaderActions(null)
  }, [setHeaderActions, canManage, t])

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

  function openEdit(note) {
    setEditingId(note.id)
    setForm({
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
    <div className="page-stack">
      {toast && <Toast variant={toast.variant} message={toast.message} onClose={() => setToast(null)} />}

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      <section className="data-table" aria-label={t('nav.items.patchNotes')}>
        {loading ? (
          <div className="data-table__state">
            <LoadingState compact />
          </div>
        ) : notes.length === 0 ? (
          <div className="data-table__state">{t('patchNotes.emptyTitle')}</div>
        ) : (
          groups.map((group) => (
            <section key={group.ymd} className="pn-day" aria-label={formatDayHeading(group.ymd)}>
              <h2 className="pn-day__heading">{formatDayHeading(group.ymd)}</h2>
              <ul className="pn-day__list">
                {group.items.map((note) => (
                  <li key={note.id} className="pn-item">
                    <div className="pn-item__top">
                      <h3 className="pn-item__title">
                        {/* ป้ายเดียวกับหน้ารออนุมัติ อยู่ในหัวข้อเพื่อให้หัวข้อยาวตัดบรรทัดต่อจากป้าย */}
                        {!note.is_read && !note.is_scheduled && (
                          <>
                            <BellIcon />
                            <span className="pn-new-badge">{t('patchNotes.newBadge')}</span>
                          </>
                        )}
                        {note.title}
                      </h3>
                      {note.is_scheduled && (
                        <StatusBadge variant="neutral" label={t('patchNotes.scheduledBadge')} showDot={false} />
                      )}
                      <time className="pn-item__time" dateTime={note.published_at}>
                        {t('patchNotes.timeAt', { time: formatTime(note.published_at) })}
                      </time>
                    </div>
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
          ))
        )}

        {meta.last_page > 1 && (
          <div className="data-table__pagination">
            <span>
              {t('common.pageInfo', { page: meta.current_page, totalPages: meta.last_page })}
              {t('common.totalItems', { total: meta.total })}
            </span>
            <div className="data-table__page-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={loading || meta.current_page <= 1}
                onClick={() => setPage(meta.current_page - 1)}
              >
                {t('common.previous')}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={loading || meta.current_page >= meta.last_page}
                onClick={() => setPage(meta.current_page + 1)}
              >
                {t('common.next')}
              </button>
            </div>
          </div>
        )}
      </section>

      <FormModal
        open={formOpen}
        title={editingId ? t('patchNotes.editTitle') : t('patchNotes.addTitle')}
        busy={saving}
        onClose={closeForm}
      >
        <form onSubmit={handleSubmit} noValidate>
          {formError && <ErrorMessage error={formError} showCode />}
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
              className="input-control"
              rows={6}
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
          <div className="dialog-panel__actions">
            <button type="button" className="btn btn-secondary" disabled={saving} onClick={closeForm}>
              {t('patchNotes.cancelBtn')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? t('patchNotes.savingBtn') : t('patchNotes.saveBtn')}
            </button>
          </div>
        </form>
      </FormModal>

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
