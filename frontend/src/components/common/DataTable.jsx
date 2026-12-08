import { useId } from 'react'
import './common.css'

/**
 * ตารางข้อมูลกลางของระบบ (ADR-0005)
 * รองรับการค้นหา ตัวกรอง แบ่งหน้า สถานะกำลังโหลด/ไม่มีข้อมูล
 * และแปลงเป็น Mobile Card View อัตโนมัติเมื่อหน้าจอ <= 767px (อิงจาก responsive.css)
 */
export default function DataTable({
  columns = [],
  rows = [],
  rowKey = 'id',
  loading = false,
  emptyMessage = 'ไม่พบข้อมูลที่ตรงตามเงื่อนไข',
  searchValue,
  onSearchChange,
  searchPlaceholder = 'ค้นหา...',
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
                  กำลังโหลดข้อมูล...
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
            หน้า {pagination.page} จาก {pagination.totalPages}
            {typeof pagination.total === 'number' ? ` (ทั้งหมด ${pagination.total} รายการ)` : ''}
          </span>

          <div className="data-table__page-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pagination.page <= 1 || loading}
              onClick={() => pagination.onPageChange?.(pagination.page - 1)}
            >
              ก่อนหน้า
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pagination.page >= pagination.totalPages || loading}
              onClick={() => pagination.onPageChange?.(pagination.page + 1)}
            >
              ถัดไป
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
