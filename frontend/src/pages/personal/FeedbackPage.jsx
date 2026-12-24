import { useCallback, useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import {
  createFeedback,
  createFeedbackReply,
  deleteFeedback,
  deleteFeedbackReply,
  FEEDBACK_CATEGORIES,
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
  InternTag,
  ErrorMessage,
  LoadingState,
  SelectDropdown,
  StatusBadge,
  Toast,
} from '../../components/common/index.js'
import { ROLES } from '../../config/navigation.js'
import { useAuth } from '../../contexts/authContextValue.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { formatDate, formatTime } from '../attendanceFormat.js'
import './feedback.css'

const STATUS_VARIANTS = {
  open: 'info',
  in_progress: 'warning',
  resolved: 'success',
  closed: 'neutral',
}

// ผู้ดูแลกระทู้ (ตรงกับ FeedbackPost::MODERATOR_ROLES ฝั่ง Backend)
const ADMIN_ROLES = [ROLES.SA, ROLES.ADMIN, ROLES.HR]

function formatDateTime(iso) {
  if (!iso) return '-'
  const ymd = String(iso).slice(0, 10)
  return `${formatDate(ymd)} ${formatTime(iso)}`
}

function authorNameOf(author) {
  return author?.full_name || author?.name || '-'
}

export default function FeedbackPage() {
  const { user, role } = useAuth()
  const { t } = useLang()
  const outletCtx = useOutletContext() || {}
  const updateNavBadge = outletCtx.updateNavBadge

  const isAdmin = ADMIN_ROLES.includes(role)

  // List state
  const [posts, setPosts] = useState([])
  const [meta, setMeta] = useState({
    current_page: 1,
    last_page: 1,
    per_page: 10,
    total: 0,
    counts: { all: 0, open: 0, in_progress: 0, resolved: 0, closed: 0 },
  })
  const [statusFilter, setStatusFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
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
  const [createCategory, setCreateCategory] = useState('general')
  const [createTitle, setCreateTitle] = useState('')
  const [createBody, setCreateBody] = useState('')
  const [createSubmitting, setCreateSubmitting] = useState(false)
  const [createError, setCreateError] = useState(null)

  // Detail Modal state
  const [selectedId, setSelectedId] = useState(null)
  useBodyScrollLock(createOpen || selectedId !== null)
  const [detailPost, setDetailPost] = useState(null)
  const [replies, setReplies] = useState([])
  const [repliesMeta, setRepliesMeta] = useState({ current_page: 1, last_page: 1, total: 0 })
  const [detailLoading, setDetailLoading] = useState(false)
  const [loadingMoreReplies, setLoadingMoreReplies] = useState(false)
  const [detailError, setDetailError] = useState(null)
  const [replyBody, setReplyBody] = useState('')
  const [replySubmitting, setReplySubmitting] = useState(false)
  const [updatingMeta, setUpdatingMeta] = useState(false)

  // Confirm Dialog state
  const [confirmState, setConfirmState] = useState(null)

  // ปิด Modal ด้วยปุ่ม Escape (ปล่อยให้ ConfirmDialog จัดการเองถ้ากำลังเปิดอยู่)
  useEffect(() => {
    if ((!createOpen && selectedId === null) || confirmState) return undefined
    function handleKeyDown(event) {
      if (event.key !== 'Escape') return
      if (createOpen && !createSubmitting) {
        setCreateOpen(false)
      } else if (selectedId !== null) {
        setSelectedId(null)
        setDetailPost(null)
        setReplies([])
        setReplyBody('')
        setDetailError(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [createOpen, createSubmitting, selectedId, confirmState])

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
        const res = await listFeedback({
          q: searchQuery,
          category: categoryFilter,
          status: statusFilter,
          page,
          per_page: 10,
        })
        if (!active) return
        setPosts(res?.data || [])
        if (res?.meta) {
          setMeta((prev) => ({
            ...prev,
            ...res.meta,
            counts: res.meta.counts || prev.counts,
          }))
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
  }, [searchQuery, categoryFilter, statusFilter, page, refreshTick, t])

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

  const handleOpenDetail = (postId) => {
    setSelectedId(postId)
    setDetailPost(null)
    setReplies([])
    setReplyBody('')
    setDetailError(null)
    loadDetail(postId, 1, false)
  }

  const handleCloseDetail = () => {
    setSelectedId(null)
    setDetailPost(null)
    setReplies([])
    setReplyBody('')
    setDetailError(null)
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
      await createFeedback(
        { category: createCategory, title: createTitle, body: createBody },
        user,
      )
      setCreateOpen(false)
      setCreateCategory('general')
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

  const categoryOptions = useMemo(
    () => [
      { value: '', label: t('feedback.allCategories') },
      ...FEEDBACK_CATEGORIES.map((c) => ({ value: c, label: t(`feedback.categories.${c}`) })),
    ],
    [t],
  )

  const createCategoryOptions = useMemo(
    () => FEEDBACK_CATEGORIES.map((c) => ({ value: c, label: t(`feedback.categories.${c}`) })),
    [t],
  )

  const statusOptions = useMemo(
    () => FEEDBACK_STATUSES.map((s) => ({ value: s, label: t(`feedback.statuses.${s}`) })),
    [t],
  )

  const tabs = useMemo(
    () => [
      { key: '', label: t('feedback.statuses.all'), count: meta.counts?.all ?? 0 },
      ...FEEDBACK_STATUSES.map((s) => ({
        key: s,
        label: t(`feedback.statuses.${s}`),
        count: meta.counts?.[s] ?? 0,
      })),
    ],
    [meta.counts, t],
  )

  const canDeletePost = (post) =>
    Boolean(post) &&
    (isAdmin ||
      Boolean(post.is_owner) ||
      (user?.id != null && Number(post.author?.id) === Number(user.id)))

  const canDeleteReply = (reply) =>
    Boolean(reply) &&
    (isAdmin ||
      Boolean(reply.is_owner) ||
      (user?.id != null && Number(reply.author?.id) === Number(user.id)))

  const canReply = detailPost && (detailPost.status !== 'closed' || isAdmin)
  const remainingReplies = Math.max(0, (repliesMeta.total || 0) - replies.length)

  return (
    <div className="fb-page">
      {toast && (
        <Toast
          variant={toast.variant}
          message={toast.message}
          onClose={() => setToast(null)}
        />
      )}

      <section className="fb-card">
        <div className="fb-tabs-wrap">
          <div className="fb-tabs" role="tablist" aria-label={t('feedback.tabsAria')}>
            {tabs.map((tab) => {
              const active = statusFilter === tab.key
              return (
                <button
                  key={tab.key || 'all'}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`fb-tab${active ? ' fb-tab--active' : ''}`}
                  onClick={() => {
                    setStatusFilter(tab.key)
                    setPage(1)
                  }}
                >
                  <span>{tab.label}</span>
                  <span className="fb-tab__count">{tab.count}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="fb-toolbar">
          <div className="fb-toolbar__filters">
            <input
              type="search"
              className="fb-search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('feedback.searchPlaceholder')}
              aria-label={t('feedback.searchPlaceholder')}
            />
            <SelectDropdown
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value)
                setPage(1)
              }}
              aria-label={t('feedback.allCategories')}
            >
              {categoryOptions.map((opt) => (
                <option key={opt.value || 'all'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </SelectDropdown>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setCreateError(null)
              setCreateOpen(true)
            }}
          >
            {t('feedback.newPostBtn')}
          </button>
        </div>

        {error && (
          <div style={{ padding: 'var(--space-4) var(--space-5) 0' }}>
            <ErrorMessage error={error} showCode />
          </div>
        )}

        {loading ? (
          <LoadingState />
        ) : posts.length === 0 ? (
          <div className="fb-empty">
            <p className="fb-empty__title">{t('feedback.emptyTitle')}</p>
            <p className="fb-empty__desc">{t('feedback.emptyDesc')}</p>
          </div>
        ) : (
          <div className="fb-list">
            {posts.map((post) => (
              <button
                key={post.id}
                type="button"
                className={`fb-item${post.is_pinned ? ' fb-item--pinned' : ''}`}
                onClick={() => handleOpenDetail(post.id)}
              >
                <div className="fb-item__top">
                  <div className="fb-item__badges">
                    {post.is_pinned && (
                      <span className="fb-pin-tag">{t('feedback.pinnedBadge')}</span>
                    )}
                    <span className={`fb-cat fb-cat--${post.category || 'general'}`}>
                      {t(`feedback.categories.${post.category || 'general'}`)}
                    </span>
                  </div>
                  <StatusBadge
                    variant={STATUS_VARIANTS[post.status] || 'neutral'}
                    label={t(`feedback.statuses.${post.status || 'open'}`)}
                  />
                </div>

                <h3 className="fb-item__title">{post.title}</h3>
                <p className="fb-item__excerpt">{post.body}</p>

                <div className="fb-item__meta">
                  <span className="fb-item__author">
                    <EmployeeAvatar src={post.author?.avatar_url} name={authorNameOf(post.author)} size="sm" />
                    <span>
                      {authorNameOf(post.author)}
                      <InternTag show={post.author?.role === 'INTERN'} />
                    </span>
                    {ADMIN_ROLES.includes(post.author?.role) && (
                      <span className="fb-role-tag">{t('feedback.adminBadge')}</span>
                    )}
                    {post.author?.company_name && <span>· {post.author.company_name}</span>}
                    <span>· {formatDateTime(post.created_at)}</span>
                  </span>
                  <span>
                    {t('feedback.repliesCount', { count: post.replies_count ?? 0 })}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}

        {!loading && meta.total > 0 && (
          <div className="fb-pagination">
            <span className="fb-pagination__info">
              {t('feedback.pageInfo', {
                current: meta.current_page,
                last: meta.last_page,
                total: meta.total,
              })}
            </span>
            <div className="fb-pagination__actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={meta.current_page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {t('feedback.prevPage')}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={meta.current_page >= meta.last_page}
                onClick={() => setPage((p) => Math.min(meta.last_page, p + 1))}
              >
                {t('feedback.nextPage')}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Modal: ตั้งกระทู้ใหม่ */}
      {createOpen && (
        <div
          className="fb-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fb-create-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !createSubmitting) setCreateOpen(false)
          }}
        >
          <form className="fb-modal" onSubmit={handleCreateSubmit}>
            <div className="fb-modal__header">
              <div>
                <h2 id="fb-create-title" className="fb-modal__title">
                  {t('feedback.createModal.title')}
                </h2>
              </div>
              <button
                type="button"
                className="dialog-panel__close"
                disabled={createSubmitting}
                onClick={() => setCreateOpen(false)}
                aria-label={t('common.close')}
              >
                ×
              </button>
            </div>

            <div className="fb-modal__body">
              {createError && <ErrorMessage error={createError} showCode />}

              <div className="fb-field">
                <label htmlFor="fb-category-select" className="fb-field__label">
                  {t('feedback.createModal.categoryLabel')}
                </label>
                <SelectDropdown
                  id="fb-category-select"
                  value={createCategory}
                  onChange={(e) => setCreateCategory(e.target.value)}
                  aria-label={t('feedback.createModal.categoryLabel')}
                >
                  {createCategoryOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </SelectDropdown>
              </div>

              <div className="fb-field">
                <label htmlFor="fb-title-input" className="fb-field__label">
                  {t('feedback.createModal.titleLabel')}
                </label>
                <input
                  id="fb-title-input"
                  type="text"
                  className="input-control"
                  maxLength={200}
                  required
                  value={createTitle}
                  onChange={(e) => setCreateTitle(e.target.value)}
                  placeholder={t('feedback.createModal.titlePlaceholder')}
                />
              </div>

              <div className="fb-field">
                <label htmlFor="fb-body-input" className="fb-field__label">
                  {t('feedback.createModal.bodyLabel')}
                </label>
                <textarea
                  id="fb-body-input"
                  className="fb-textarea"
                  required
                  value={createBody}
                  onChange={(e) => setCreateBody(e.target.value)}
                  placeholder={t('feedback.createModal.bodyPlaceholder')}
                />
              </div>
            </div>

            <div className="fb-modal__footer">
              <button type="submit" className="btn btn-primary" disabled={createSubmitting}>
                {createSubmitting
                  ? t('feedback.createModal.submittingBtn')
                  : t('feedback.createModal.submitBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: รายละเอียดกระทู้ + คำตอบ */}
      {selectedId !== null && (
        <div
          className="fb-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fb-detail-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCloseDetail()
          }}
        >
          <div className="fb-modal fb-modal--detail">
            <div className="fb-modal__header">
              <div>
                {detailPost ? (
                  <>
                    <div className="fb-item__top" style={{ marginBottom: 'var(--space-2)' }}>
                      <div className="fb-item__badges">
                        {detailPost.is_pinned && (
                          <span className="fb-pin-tag">{t('feedback.pinnedBadge')}</span>
                        )}
                        <span className={`fb-cat fb-cat--${detailPost.category || 'general'}`}>
                          {t(`feedback.categories.${detailPost.category || 'general'}`)}
                        </span>
                      </div>
                      <StatusBadge
                        variant={STATUS_VARIANTS[detailPost.status] || 'neutral'}
                        label={t(`feedback.statuses.${detailPost.status || 'open'}`)}
                      />
                    </div>
                    <h2 id="fb-detail-title" className="fb-modal__title">
                      {detailPost.title}
                    </h2>
                    <div className="fb-item__meta" style={{ marginTop: 'var(--space-2)' }}>
                      <span className="fb-item__author">
                        <EmployeeAvatar src={detailPost.author?.avatar_url} name={authorNameOf(detailPost.author)} size="sm" />
                        <span>
                          {t('feedback.detail.postedBy', {
                            name: authorNameOf(detailPost.author),
                          })}
                          <InternTag show={detailPost.author?.role === 'INTERN'} />
                        </span>
                        {ADMIN_ROLES.includes(detailPost.author?.role) && (
                          <span className="fb-role-tag">{t('feedback.adminBadge')}</span>
                        )}
                        {detailPost.author?.company_name && (
                          <span>· {detailPost.author.company_name}</span>
                        )}
                        <span>· {formatDateTime(detailPost.created_at)}</span>
                      </span>
                    </div>
                  </>
                ) : (
                  <h2 id="fb-detail-title" className="fb-modal__title">
                    {t('feedback.detail.loading')}
                  </h2>
                )}
              </div>
              <button
                type="button"
                className="dialog-panel__close"
                onClick={handleCloseDetail}
                aria-label={t('common.close')}
              >
                ×
              </button>
            </div>

            <div className="fb-modal__body">
              {detailError && <ErrorMessage error={detailError} showCode />}

              {detailLoading ? (
                <LoadingState />
              ) : (
                detailPost && (
                  <>
                    <p className="fb-detail-body">{detailPost.body}</p>

                    {isAdmin && (
                      <div className="fb-admin-bar">
                        <div className="fb-admin-bar__left">
                          <span className="fb-admin-bar__label">
                            {t('feedback.detail.statusLabel')}
                          </span>
                          <SelectDropdown
                            value={detailPost.status}
                            onChange={(e) => handleStatusChange(e.target.value)}
                            disabled={updatingMeta}
                            aria-label={t('feedback.detail.statusLabel')}
                          >
                            {statusOptions.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </SelectDropdown>
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={updatingMeta}
                          onClick={handleTogglePin}
                        >
                          {detailPost.is_pinned
                            ? t('feedback.detail.unpinBtn')
                            : t('feedback.detail.pinBtn')}
                        </button>
                      </div>
                    )}

                    <div className="fb-replies">
                      <h3 className="fb-replies__heading">
                        {t('feedback.detail.repliesHeading', {
                          count: repliesMeta.total ?? replies.length,
                        })}
                      </h3>

                      {replies.length === 0 ? (
                        <p className="fb-empty__desc">{t('feedback.detail.noReplies')}</p>
                      ) : (
                        replies.map((reply) => (
                          <div key={reply.id} className="fb-reply-item">
                            <div className="fb-reply-item__head">
                              <span className="fb-reply-item__author">
                                <EmployeeAvatar src={reply.author?.avatar_url} name={authorNameOf(reply.author)} size="sm" />
                                <span>
                                  {authorNameOf(reply.author)}
                                  <InternTag show={reply.author?.role === 'INTERN'} />
                                </span>
                                {ADMIN_ROLES.includes(reply.author?.role) && (
                                  <span className="fb-role-tag">{t('feedback.adminBadge')}</span>
                                )}
                                <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>
                                  · {formatDateTime(reply.created_at)}
                                </span>
                              </span>
                              {canDeleteReply(reply) && (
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
                            <p className="fb-reply-item__body">{reply.body}</p>
                          </div>
                        ))
                      )}

                      {repliesMeta.current_page < repliesMeta.last_page && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={loadingMoreReplies}
                          onClick={() =>
                            loadDetail(selectedId, repliesMeta.current_page + 1, true)
                          }
                        >
                          {loadingMoreReplies
                            ? t('feedback.detail.loadingReplies')
                            : t('feedback.detail.loadMoreReplies', {
                                remaining: remainingReplies,
                              })}
                        </button>
                      )}

                      {canReply ? (
                        <form className="fb-reply-form" onSubmit={handleReplySubmit}>
                          <textarea
                            className="fb-textarea"
                            style={{ minHeight: 84 }}
                            value={replyBody}
                            onChange={(e) => setReplyBody(e.target.value)}
                            placeholder={t('feedback.detail.replyPlaceholder')}
                            aria-label={t('feedback.detail.replyPlaceholder')}
                            required
                          />
                          <div className="fb-reply-form__actions">
                            <button
                              type="submit"
                              className="btn btn-primary btn-sm"
                              disabled={replySubmitting || !replyBody.trim()}
                            >
                              {replySubmitting
                                ? t('feedback.detail.replyingBtn')
                                : t('feedback.detail.replyBtn')}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="fb-closed-notice">
                          {t('feedback.detail.closedNotice')}
                        </div>
                      )}
                    </div>
                  </>
                )
              )}
            </div>

            <div className="fb-modal__footer">
              {canDeletePost(detailPost) && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  style={{ marginRight: 'auto' }}
                  onClick={() =>
                    setConfirmState({
                      type: 'post',
                      id: detailPost.id,
                      title: t('feedback.confirm.deletePostTitle'),
                      message: t('feedback.confirm.deletePostMessage', {
                        title: detailPost.title,
                      }),
                    })
                  }
                >
                  {t('feedback.detail.deletePostBtn')}
                </button>
              )}
              <button type="button" className="btn btn-secondary" onClick={handleCloseDetail}>
                {t('feedback.detail.closeBtn')}
              </button>
            </div>
          </div>
        </div>
      )}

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
