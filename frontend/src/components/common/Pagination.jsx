import { useLang } from '../../contexts/languageContextValue.js'

/**
 * สร้างลำดับเลขหน้าแบบย่อ (แสดงหน้าแรก, หน้าสุดท้าย, และหน้าใกล้เคียง ±1 พร้อม '...')
 */
function buildPageItems(current, total) {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1)
  }
  const items = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)
  if (start > 2) items.push('ellipsis-start')
  for (let p = start; p <= end; p += 1) items.push(p)
  if (end < total - 1) items.push('ellipsis-end')
  items.push(total)
  return items
}

/**
 * คอมโพเนนต์ Pagination กลาง (ใช้ร่วมกันทั้ง DataTable และรายการเหตุการณ์ในปฏิทินวันหยุด)
 */
export default function Pagination({
  page,
  totalPages,
  total,
  pageSize,
  disabled = false,
  onPageChange,
  className = '',
}) {
  const { t } = useLang()
  if (!totalPages || totalPages <= 1) return null

  const items = buildPageItems(page, totalPages)
  const hasRange = typeof total === 'number' && typeof pageSize === 'number' && pageSize > 0
  const from = hasRange ? (page - 1) * pageSize + 1 : null
  const to = hasRange ? Math.min(total, page * pageSize) : null

  return (
    <nav className={`app-pagination ${className}`.trim()} aria-label={t('common.paginationAria')}>
      <span className="app-pagination__info">
        {hasRange
          ? t('common.showingRange', { from, to, total })
          : `${t('common.pageInfo', { page, totalPages })}${typeof total === 'number' ? t('common.totalItems', { total }) : ''}`}
      </span>

      <div className="app-pagination__controls">
        <button
          type="button"
          className="app-pagination__btn"
          disabled={page <= 1 || disabled}
          onClick={() => onPageChange?.(page - 1)}
          aria-label={t('common.previous')}
          title={t('common.previous')}
        >
          <span aria-hidden="true">‹</span>
        </button>

        {items.map((item) =>
          typeof item === 'number' ? (
            <button
              key={item}
              type="button"
              className={`app-pagination__btn ${item === page ? 'app-pagination__btn--active' : ''}`}
              aria-current={item === page ? 'page' : undefined}
              disabled={disabled}
              onClick={() => {
                if (item !== page) onPageChange?.(item)
              }}
            >
              {item}
            </button>
          ) : (
            <span key={item} className="app-pagination__ellipsis" aria-hidden="true">
              …
            </span>
          ),
        )}

        <button
          type="button"
          className="app-pagination__btn"
          disabled={page >= totalPages || disabled}
          onClick={() => onPageChange?.(page + 1)}
          aria-label={t('common.next')}
          title={t('common.next')}
        >
          <span aria-hidden="true">›</span>
        </button>
      </div>
    </nav>
  )
}
