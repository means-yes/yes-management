import { useId, useLayoutEffect, useRef } from 'react'
import './common.css'

// ขนาดจอที่ตารางแสดงเป็น Mobile Card View (ตรงกับ media query ใน common.css)
const MOBILE_QUERY = '(max-width: 767px)'

const isMobileView = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(MOBILE_QUERY).matches

/**
 * ตารางข้อมูลกลางของระบบ (ADR-0005)
 * รองรับการค้นหา ตัวกรอง แบ่งหน้า สถานะกำลังโหลด/ไม่มีข้อมูล
 * และแปลงเป็น Mobile Card View อัตโนมัติเมื่อหน้าจอ <= 767px (อิงจาก responsive.css)
 *
 * keepHeight (เลือกเปิด): ตารางที่แบ่งหน้าคงความสูงเท่าหน้าที่สูงที่สุดที่เคยแสดง
 * เพื่อให้ปุ่มก่อนหน้า/ถัดไปอยู่ตำแหน่งเดิมเมื่อหน้าสุดท้ายมีแถวน้อยกว่า (ไม่ขยับหนีเมาส์)
 * ความสูงเริ่มนับใหม่เมื่อจำนวนรายการเปลี่ยน (ผู้ใช้เปลี่ยนตัวกรองหรือคำค้นหา)
 * บนมือถือไม่ล็อกความสูงเพราะจะเกิดพื้นที่ว่างยาว แต่เลื่อนกลับไปหัวตารางหลังเปลี่ยนหน้าแทน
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
  keepHeight = false,
}) {
  const searchInputId = useId()
  const showToolbar = typeof onSearchChange === 'function' || Boolean(filters)

  const rootRef = useRef(null)
  const scrollRef = useRef(null)
  const tableRef = useRef(null)
  const measured = useRef({ key: null, height: 0 })

  const paged = Boolean(pagination && pagination.totalPages > 1)
  const heightKey = keepHeight && paged ? `${pagination.total ?? ''}-${pagination.totalPages}` : null

  // วัดความสูงจริงของตาราง (ไม่ใช่กล่องที่ถูกล็อก) ก่อนเบราว์เซอร์วาดจอ แล้วล็อกกล่องไว้ที่ค่าสูงสุดของชุดข้อมูลนี้
  // ตั้ง style ที่ DOM โดยตรงเพราะเป็นงานวัดขนาด layout จึงไม่ต้อง render ซ้ำ
  useLayoutEffect(() => {
    const box = scrollRef.current
    if (!box) return
    if (heightKey === null || isMobileView()) {
      measured.current = { key: null, height: 0 }
      box.style.minHeight = ''
      return
    }
    if (loading) return
    const height = tableRef.current?.offsetHeight ?? 0
    const m = measured.current
    m.height = m.key === heightKey ? Math.max(m.height, height) : height
    m.key = heightKey
    box.style.minHeight = `${m.height}px`
  }, [heightKey, loading, rows])

  const changePage = (nextPage) => {
    pagination?.onPageChange?.(nextPage)
    // มือถือ: ปุ่มอยู่ท้ายรายการยาว จึงพากลับไปการ์ดแรกของหน้าใหม่
    if (keepHeight && mobileCardView && isMobileView()) {
      rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  return (
    <div ref={rootRef} className={`data-table ${mobileCardView ? 'data-table--mobile-cards' : ''}`}>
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

      <div ref={scrollRef} className="data-table__scroll">
        <table ref={tableRef} className="data-table__table">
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
              onClick={() => changePage(pagination.page - 1)}
            >
              ก่อนหน้า
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pagination.page >= pagination.totalPages || loading}
              onClick={() => changePage(pagination.page + 1)}
            >
              ถัดไป
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
