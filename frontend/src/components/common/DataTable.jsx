import { useId } from 'react'
import { useLang } from '../../contexts/languageContextValue.js'
import LoadingState from './LoadingState.jsx'
import './common.css'

export default function DataTable({
  columns = [],
  rows = [],
  rowKey = 'id',
  loading = false,
  emptyMessage,
  searchValue,
  onSearchChange,
  searchPlaceholder,
  filters,
  pagination,
  mobileCardView = true,
  mobileStack = false,
}) {
  const { t } = useLang()
  const searchInputId = useId()
  const showToolbar = typeof onSearchChange === 'function' || Boolean(filters)
  const resolvedEmpty = emptyMessage ?? t('common.noRecords')
  const resolvedSearchPlaceholder = searchPlaceholder ?? t('common.search')

  return (
    <div
      className={`data-table ${mobileCardView ? 'data-table--mobile-cards' : ''} ${mobileStack ? 'data-table--mobile-stack' : ''}`.trim()}
    >
      {showToolbar && (
        <div className="data-table__toolbar">
          {typeof onSearchChange === 'function' && (
            <div className="data-table__search">
              <label className="sr-only" htmlFor={searchInputId}>
                {resolvedSearchPlaceholder}
              </label>
              <input
                id={searchInputId}
                type="search"
                className="input-control"
                value={searchValue ?? ''}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder={resolvedSearchPlaceholder}
              />
            </div>
          )}

          {filters && <div className="data-table__filters">{filters}</div>}
        </div>
      )}

      <div className="data-table__scroll">
        <table className="data-table__table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={`data-table__th ${column.className || ''}`.trim()}
                  style={column.align ? { textAlign: column.align } : undefined}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {loading ? (
              <tr>
                <td colSpan={Math.max(columns.length, 1)} className="data-table__state">
                  <LoadingState compact />
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={Math.max(columns.length, 1)} className="data-table__state">
                  {resolvedEmpty}
                </td>
              </tr>
            ) : (
              rows.map((row, index) => {
                const key = typeof rowKey === 'function' ? rowKey(row, index) : row[rowKey] ?? index
                return (
                  <tr key={key} className="data-table__row">
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={`data-table__td ${column.className || ''}`.trim()}
                        data-label={column.label}
                        style={column.align ? { textAlign: column.align } : undefined}
                      >
                        {typeof column.render === 'function'
                          ? column.render(row, index)
                          : row[column.key] ?? '-'}
                      </td>
                    ))}
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {pagination && pagination.totalPages > 1 && (
        <div className="data-table__pagination">
          <span>
            {t('common.pageInfo', { page: pagination.page, totalPages: pagination.totalPages })}
            {typeof pagination.total === 'number'
              ? t('common.totalItems', { total: pagination.total })
              : ''}
          </span>

          <div className="data-table__page-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pagination.page <= 1 || loading}
              onClick={() => pagination.onPageChange?.(pagination.page - 1)}
            >
              {t('common.previous')}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pagination.page >= pagination.totalPages || loading}
              onClick={() => pagination.onPageChange?.(pagination.page + 1)}
            >
              {t('common.next')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
