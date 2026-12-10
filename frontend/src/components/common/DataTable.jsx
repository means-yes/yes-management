import { useId } from 'react'
import './common.css'

/**
 * Shared Data Table component (ADR-0005)
 * Supports search, filters, pagination, loading/empty states,
 * and automatic Mobile Card View on screens <= 767px.
 */
export default function DataTable({
  columns = [],
  rows = [],
  rowKey = 'id',
  loading = false,
  emptyMessage = 'No records found.',
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search...',
  filters,
  pagination,
  mobileCardView = true,
}) {
  const searchInputId = useId()
  const showToolbar = typeof onSearchChange === 'function' || Boolean(filters)

  return (
    <div className={`data-table ${mobileCardView ? 'data-table--mobile-cards' : ''}`}>
      {showToolbar && (
        <div className="data-table__toolbar">
          {typeof onSearchChange === 'function' && (
            <div className="data-table__search">
              <label className="sr-only" htmlFor={searchInputId}>
                {searchPlaceholder}
              </label>
              <input
                id={searchInputId}
                type="search"
                className="input-control"
                value={searchValue ?? ''}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder={searchPlaceholder}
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
                  className="data-table__th"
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
                  Loading...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={Math.max(columns.length, 1)} className="data-table__state">
                  {emptyMessage}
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
                        className="data-table__td"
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
            Page {pagination.page} of {pagination.totalPages}
            {typeof pagination.total === 'number' ? ` (${pagination.total} total)` : ''}
          </span>

          <div className="data-table__page-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pagination.page <= 1 || loading}
              onClick={() => pagination.onPageChange?.(pagination.page - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pagination.page >= pagination.totalPages || loading}
              onClick={() => pagination.onPageChange?.(pagination.page + 1)}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
