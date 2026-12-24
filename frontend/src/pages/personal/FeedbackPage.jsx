import { useCallback, useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import {
  createFeedback,
  createFeedbackReply,
  deleteFeedback,
  deleteFeedbackReply,
  FEEDBACK_STATUSES,
  getFeedbackDetail,
  listFeedback,
  markFeedbackRead,
  toFeedbackError,
  updateFeedback,
} from '../../api/feedback.js'
import {
  ConfirmDialog,
  EmployeeAvatar,
  ErrorMessage,
  FormField,
  FormModal,
  InternTag,
  LoadingState,
  SelectDropdown,
  StatusBadge,
  Toast,
} from '../../components/common/index.js'
import { ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import { formatDate, formatTime } from '../attendanceFormat.js'
import './feedback.css'

/**
 * กระดานข้อเสนอแนะ (Feature 15)
 * แสดงกระทู้ทั้งหมดในรายการเดียว ไม่จำแนกหมวดหมู่และไม่แยกแท็บตามสถานะ (ผู้ใช้สั่ง 24 ธ.ค. 2569)
 * สถานะยังแสดงเป็นป้ายและผู้ดูแลเปลี่ยนได้ เพราะใช้ปิดรับคำตอบและนับกระทู้ที่ยังไม่อ่าน
 */

const PER_PAGE = 10

const STATUS_VARIANTS = {
  open: 'info',
  in_progress: 'warning',
  resolved: 'success',
  closed: 'neutral',
}

// ผู้ดูแลกระทู้ (ตรงกับ FeedbackPost::MODERATOR_ROLES ฝั่ง Backend)
const ADMIN_ROLES = [ROLES.SA, ROLES.ADMIN, ROLES.HR]

const EMPTY_REPLIES_META = { current_page: 1, last_page: 1, total: 0 }

function formatDateTime(iso) {
  if (!iso) return '-'
  const ymd = String(iso).slice(0, 10)
  return `${formatDate(ymd)} ${formatTime(iso)}`
}

function authorNameOf(author) {
  return author?.full_name || author?.name || '-'
}

/** ผู้โพสต์หรือผู้ตอบ: รูป ชื่อ ป้ายผู้ดูแล บริษัท (เฉพาะกระทู้) และเวลา */
function AuthorLine({ author, createdAt, showCompany = false }) {
  const { t } = useLang()
  return (
    <span className="fb-author">
      <EmployeeAvatar src={author?.avatar_url} name={authorNameOf(author)} size="sm" />
      <span className="fb-author__name">
        {authorNameOf(author)}
        <InternTag show={author?.role === 'INTERN'} />
      </span>
      {ADMIN_ROLES.includes(author?.role) && (
        <StatusBadge variant="info" label={t('feedback.adminBadge')} showDot={false} />
      )}
      {showCompany && author?.company_name && <span>· {author.company_name}</span>}
      <span>· {formatDateTime(createdAt)}</span>
    </span>
  )
}

/** ป้ายปักหมุดและสถานะของกระทู้ */
function PostBadges({ post }) {
  const { t } = useLang()
  const status = post.status || 'open'
  return (
    <span className="fb-badges">
      {post.is_pinned && <StatusBadge variant="danger" label={t('feedback.pinnedBadge')} showDot={false} />}
      <StatusBadge variant={STATUS_VARIANTS[status] || 'neutral'} label={t(`feedback.statuses.${status}`)} />
    </span>
  )
}

export default function FeedbackPage() {
  const { user, role } = useAuth()
  const { t } = useLang()
  const { setHeaderActions, updateNavBadge } = useOutletContext() || {}

  const isAdmin = ADMIN_ROLES.includes(role)

  // List state
  const [posts, setPosts] = useState([])
  const [meta, setMeta] = useState({ current_page: 1, last_page: 1, total: 0 })
  const [searchInput, setSearchInput] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [refreshTick, setRefreshTick] = useState(0)

  // Toast
  const [toast, setToast] = useState(null)

  // Create Modal state
  const [createOpen, setCreateOpen] = useState(false)
  const [createTitle, setCreateTitle] = useState('')
  const [createBody, setCreateBody] = useState('')
  const [createSubmitting, setCreateSubmitting] = useState(false)
  const [createError, setCreateError] = useState(null)

  // Detail Modal state
  const [selectedId, setSelectedId] = useState(null)
  const [detailPost, setDetailPost] = useState(null)
  const [replies, setReplies] = useState([])
  const [repliesMeta, setRepliesMeta] = useState(EMPTY_REPLIES_META)
  const [detailLoading, setDetailLoading] = useState(false)
  const [loadingMoreReplies, setLoadingMoreReplies] = useState(false)
  const [detailError, setDetailError] = useState(null)
  const [replyBody, setReplyBody] = useState('')
  const [replySubmitting, setReplySubmitting] = useState(false)
  const [updatingMeta, setUpdatingMeta] = useState(false)

  // Confirm Dialog state
  const [confirmState, setConfirmState] = useState(null)

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(searchInput)
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchInput])

  const triggerRefresh = useCallback(() => {
    setRefreshTick((n) => n + 1)
  }, [])

  // ปุ่มตั้งกระทู้อยู่ที่ส่วนหัวของหน้าเหมือนหน้าพนักงานและทรัพย์สิน
  useEffect(() => {
    if (!setHeaderActions) return undefined
    setHeaderActions(
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => {
          setCreateError(null)
          setCreateOpen(true)
        }}
      >
        {t('feedback.newPostBtn')}
      </button>,
    )
    return () => setHeaderActions(null)
  }, [setHeaderActions, t])

  // เปิดหน้าข้อเสนอแนะ = อ่านทุกกระทู้แล้ว ตัวเลขบนเมนูหายทันทีโดยไม่ต้องเปิดทีละกระทู้ (ผู้ใช้สั่ง 21 ธ.ค. 2569)
  // ตั้งตัวเลขที่นี่ที่เดียว ไม่ตั้งจากผลโหลดรายการ เพื่อไม่ให้ผลรายการที่มาช้ากว่าเขียนทับเป็นตัวเลขเดิม
  useEffect(() => {
    let active = true
    markFeedbackRead()
      .then(() => {
        if (active && isAdmin) updateNavBadge?.('/admin/feedback', 0)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [isAdmin, updateNavBadge])

  useEffect(() => {
    let active = true
    const run = async () => {
      setLoading(true)
      setError(null)
      try {
        const res = await listFeedback({ q: searchQuery, page, per_page: PER_PAGE })
        if (!active) return
        setPosts(res?.data || [])
        if (res?.meta) {
          setMeta((prev) => ({ ...prev, ...res.meta }))
          // ลบกระทู้สุดท้ายของหน้าสุดท้ายแล้ว: กลับไปหน้าที่ยังมีรายการ
          if (page > res.meta.last_page) setPage(res.meta.last_page)
        }
      } catch (err) {
        if (active) setError(toFeedbackError(err, t))
      } finally {
        if (active) setLoading(false)
      }
    }
    run()
    return () => {
      active = false
    }
  }, [searchQuery, page, refreshTick, t])

  const loadDetail = useCallback(
    async (id, repliesPage = 1, append = false) => {
      if (append) setLoadingMoreReplies(true)
      else {
        setDetailLoading(true)
        setDetailError(null)
      }
      try {
        const res = await getFeedbackDetail(id, {
          replies_page: repliesPage,
          replies_per_page: 20,
        })
        setDetailPost(res?.data || null)
        const nextReplies = res?.replies?.data || []
        setReplies((prev) => (append ? [...prev, ...nextReplies] : nextReplies))
        setRepliesMeta(
          res?.replies?.meta || { current_page: 1, last_page: 1, total: nextReplies.length },
        )
      } catch (err) {
        setDetailError(toFeedbackError(err, t))
      } finally {
        setDetailLoading(false)
        setLoadingMoreReplies(false)
      }
    },
    [t],
  )

  const resetDetail = () => {
    setDetailPost(null)
    setReplies([])
    setRepliesMeta(EMPTY_REPLIES_META)
    setReplyBody('')
    setDetailError(null)
  }

  const handleOpenDetail = (postId) => {
    resetDetail()
    setSelectedId(postId)
    loadDetail(postId, 1, false)
  }

  const handleCloseDetail = () => {
    setSelectedId(null)
    resetDetail()
  }

  const handleCreateSubmit = async (e) => {
    e.preventDefault()
    if (!createTitle.trim() || !createBody.trim()) {
      setCreateError({ code: 'VALIDATION_ERROR', message: t('feedback.createModal.validationRequired') })
      return
    }
    setCreateSubmitting(true)
    setCreateError(null)
    try {
      await createFeedback({ title: createTitle, body: createBody }, user)
      setCreateOpen(false)
      setCreateTitle('')
      setCreateBody('')
      setToast({ variant: 'success', message: t('feedback.createModal.createdToast') })
      setPage(1)
      triggerRefresh()
    } catch (err) {
      setCreateError(toFeedbackError(err, t))
    } finally {
      setCreateSubmitting(false)
    }
  }

  const handleReplySubmit = async (e) => {
    e.preventDefault()
    if (!replyBody.trim() || !selectedId) return
    setReplySubmitting(true)
    setDetailError(null)
    try {
      const res = await createFeedbackReply(selectedId, { body: replyBody }, user)
      const created = res?.data
      if (created) {
        setReplies((prev) => [...prev, created])
        setRepliesMeta((prev) => ({ ...prev, total: (prev.total || 0) + 1 }))
      }
      setReplyBody('')
      setToast({ variant: 'success', message: t('feedback.detail.repliedToast') })
      triggerRefresh()
    } catch (err) {
      setDetailError(toFeedbackError(err, t))
    } finally {
      setReplySubmitting(false)
    }
  }

  const handleStatusChange = async (newStatus) => {
    if (!detailPost || newStatus === detailPost.status) return
    setUpdatingMeta(true)
    setDetailError(null)
    try {
      const res = await updateFeedback(detailPost.id, { status: newStatus })
      if (res?.data) setDetailPost(res.data)
      setToast({ variant: 'success', message: t('feedback.detail.updatedToast') })
      triggerRefresh()
    } catch (err) {
      setDetailError(toFeedbackError(err, t))
    } finally {
      setUpdatingMeta(false)
    }
  }

  const handleTogglePin = async () => {
    if (!detailPost) return
    setUpdatingMeta(true)
    setDetailError(null)
    try {
      const nextPin = !detailPost.is_pinned
      const res = await updateFeedback(detailPost.id, { is_pinned: nextPin })
      if (res?.data) setDetailPost(res.data)
      setToast({
        variant: 'success',
        message: nextPin ? t('feedback.detail.pinnedToast') : t('feedback.detail.unpinnedToast'),
      })
      triggerRefresh()
    } catch (err) {
      setDetailError(toFeedbackError(err, t))
    } finally {
      setUpdatingMeta(false)
    }
  }

  const handleConfirmAction = async () => {
    if (!confirmState) return
    const { type, id } = confirmState
    setConfirmState(null)
    try {
      if (type === 'post') {
        await deleteFeedback(id)
        handleCloseDetail()
        setToast({ variant: 'success', message: t('feedback.detail.deletedPostToast') })
        triggerRefresh()
      } else if (type === 'reply') {
        await deleteFeedbackReply(id)
        setReplies((prev) => prev.filter((r) => Number(r.id) !== Number(id)))
        setRepliesMeta((prev) => ({ ...prev, total: Math.max(0, (prev.total || 1) - 1) }))
        setToast({ variant: 'success', message: t('feedback.detail.deletedReplyToast') })
        triggerRefresh()
      }
    } catch (err) {
      setDetailError(toFeedbackError(err, t))
    }
  }

  /** เจ้าของหรือผู้ดูแลลบได้ (Backend ตรวจสิทธิ์จริง) */
  const canDelete = (entry) =>
    Boolean(entry) &&
    (isAdmin ||
      Boolean(entry.is_owner) ||
      (user?.id != null && Number(entry.author?.id) === Number(user.id)))

  const canReply = detailPost && (detailPost.status !== 'closed' || isAdmin)
  const remainingReplies = Math.max(0, (repliesMeta.total || 0) - replies.length)

  return (
    <div className="page-stack">
      {toast && <Toast variant={toast.variant} message={toast.message} onClose={() => setToast(null)} />}

      {error && <ErrorMessage error={error} showCode />}

      <section className="data-table" aria-label={t('nav.items.feedback')}>
        <div className="data-table__toolbar">
          <div className="data-table__search">
            <input
              type="search"
              className="input-control"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('feedback.searchPlaceholder')}
              aria-label={t('feedback.searchPlaceholder')}
            />
          </div>
        </div>

        {loading ? (
          <div className="data-table__state">
            <LoadingState compact />
          </div>
        ) : posts.length === 0 ? (
          <div className="data-table__state">{t('feedback.emptyTitle')}</div>
        ) : (
          <ul className="fb-list">
            {posts.map((post) => (
              <li key={post.id}>
                <button type="button" className="fb-item" onClick={() => handleOpenDetail(post.id)}>
                  <span className="fb-item__top">
                    <span className="fb-item__title">{post.title}</span>
                    <PostBadges post={post} />
                  </span>
                  <span className="fb-item__excerpt">{post.body}</span>
                  <span className="fb-item__meta">
                    <AuthorLine author={post.author} createdAt={post.created_at} showCompany />
                    <span>{t('feedback.repliesCount', { count: post.replies_count ?? 0 })}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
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

      {/* Modal: ตั้งกระทู้ใหม่ */}
      <FormModal
        open={createOpen}
        title={t('feedback.createModal.title')}
        busy={createSubmitting}
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleCreateSubmit} noValidate>
          {createError && <ErrorMessage error={createError} showCode />}
          <FormField label={t('feedback.createModal.titleLabel')} htmlFor="fb-title-input" required>
            <input
              id="fb-title-input"
              type="text"
              className="input-control"
              maxLength={200}
              value={createTitle}
              onChange={(e) => setCreateTitle(e.target.value)}
              placeholder={t('feedback.createModal.titlePlaceholder')}
            />
          </FormField>
          <FormField label={t('feedback.createModal.bodyLabel')} htmlFor="fb-body-input" required>
            <textarea
              id="fb-body-input"
              className="input-control"
              rows={5}
              maxLength={5000}
              value={createBody}
              onChange={(e) => setCreateBody(e.target.value)}
              placeholder={t('feedback.createModal.bodyPlaceholder')}
            />
          </FormField>
          <div className="dialog-panel__actions">
            <button type="submit" className="btn btn-primary" disabled={createSubmitting}>
              {createSubmitting ? t('feedback.createModal.submittingBtn') : t('feedback.createModal.submitBtn')}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Modal: รายละเอียดกระทู้ + คำตอบ · busy ระหว่างยืนยันการลบ เพื่อไม่ให้ปุ่ม Escape ปิดทั้ง 2 ชั้นพร้อมกัน */}
      <FormModal
        open={selectedId !== null}
        title={detailPost?.title || t('feedback.detail.loading')}
        busy={Boolean(confirmState)}
        onClose={handleCloseDetail}
      >
        <div className="card-stack">
          {detailError && <ErrorMessage error={detailError} showCode />}

          {detailLoading && <LoadingState />}

          {!detailLoading && detailPost && (
            <>
              <div className="fb-item__meta">
                <AuthorLine author={detailPost.author} createdAt={detailPost.created_at} showCompany />
                <PostBadges post={detailPost} />
              </div>

              <p className="fb-text">{detailPost.body}</p>

              {isAdmin && (
                <div className="fb-admin-bar">
                  <span className="fb-admin-bar__label">{t('feedback.detail.statusLabel')}</span>
                  <SelectDropdown
                    className="input-control"
                    value={detailPost.status}
                    onChange={(e) => handleStatusChange(e.target.value)}
                    disabled={updatingMeta}
                    aria-label={t('feedback.detail.statusLabel')}
                  >
                    {FEEDBACK_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {t(`feedback.statuses.${status}`)}
                      </option>
                    ))}
                  </SelectDropdown>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={updatingMeta}
                    onClick={handleTogglePin}
                  >
                    {detailPost.is_pinned ? t('feedback.detail.unpinBtn') : t('feedback.detail.pinBtn')}
                  </button>
                </div>
              )}

              <section className="fb-replies">
                <h3 className="fb-replies__heading">
                  {t('feedback.detail.repliesHeading', { count: repliesMeta.total ?? replies.length })}
                </h3>

                {replies.length === 0 ? (
                  <p className="fb-note">{t('feedback.detail.noReplies')}</p>
                ) : (
                  <ul className="fb-replies__list">
                    {replies.map((reply) => (
                      <li key={reply.id} className="fb-reply">
                        <div className="fb-reply__head">
                          <AuthorLine author={reply.author} createdAt={reply.created_at} />
                          {canDelete(reply) && (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() =>
                                setConfirmState({
                                  type: 'reply',
                                  id: reply.id,
                                  title: t('feedback.confirm.deleteReplyTitle'),
                                  message: t('feedback.confirm.deleteReplyMessage'),
                                })
                              }
                            >
                              {t('feedback.detail.deleteReplyBtn')}
                            </button>
                          )}
                        </div>
                        <p className="fb-text">{reply.body}</p>
                      </li>
                    ))}
                  </ul>
                )}

                {repliesMeta.current_page < repliesMeta.last_page && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={loadingMoreReplies}
                    onClick={() => loadDetail(selectedId, repliesMeta.current_page + 1, true)}
                  >
                    {loadingMoreReplies
                      ? t('feedback.detail.loadingReplies')
                      : t('feedback.detail.loadMoreReplies', { remaining: remainingReplies })}
                  </button>
                )}

                {canReply ? (
                  <form className="fb-reply-form" onSubmit={handleReplySubmit}>
                    <textarea
                      className="input-control"
                      maxLength={5000}
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      placeholder={t('feedback.detail.replyPlaceholder')}
                      aria-label={t('feedback.detail.replyPlaceholder')}
                    />
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={replySubmitting || !replyBody.trim()}
                    >
                      {replySubmitting ? t('feedback.detail.replyingBtn') : t('feedback.detail.replyBtn')}
                    </button>
                  </form>
                ) : (
                  <p className="fb-note">{t('feedback.detail.closedNotice')}</p>
                )}
              </section>
            </>
          )}
        </div>

        {!detailLoading && canDelete(detailPost) && (
          <div className="dialog-panel__actions">
            <button
              type="button"
              className="btn btn-danger"
              onClick={() =>
                setConfirmState({
                  type: 'post',
                  id: detailPost.id,
                  title: t('feedback.confirm.deletePostTitle'),
                  message: t('feedback.confirm.deletePostMessage', { title: detailPost.title }),
                })
              }
            >
              {t('feedback.detail.deletePostBtn')}
            </button>
          </div>
        )}
      </FormModal>

      {confirmState && (
        <ConfirmDialog
          open
          title={confirmState.title}
          description={confirmState.message}
          confirmLabel={t('feedback.confirm.confirmBtn')}
          cancelLabel={t('feedback.confirm.cancelBtn')}
          variant="danger"
          onConfirm={handleConfirmAction}
          onCancel={() => setConfirmState(null)}
        />
      )}
    </div>
  )
}
