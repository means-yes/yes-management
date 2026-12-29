// จัดหน้ารายงานจากความสูงที่วัดได้จริง ทุกตารางแบ่งข้ามหน้าได้ แถวจึงไม่ถูกตัดไม่ว่าจะมีพนักงานกี่คน
// ขนาดต้องตรงกับ reports.css (.rpt-page)
export const PAGE_WIDTH = 1122
export const PAGE_HEIGHT = 793
const PADDING_Y = 34 + 44
const HEADER = 60
const HEADER_SMALL = 46
const GAP = 14
/** ตารางต้องมีอย่างน้อยเท่านี้แถวก่อนขึ้นหน้าใหม่ เพื่อไม่ให้เหลือหัวตารางกับแถวเดียวท้ายหน้า */
const MIN_ROWS = 2

const sum = (list) => list.reduce((total, n) => total + n, 0)

/**
 * วาง block ต่อกันลงมาในคอลัมน์เดียว ขึ้นหน้าใหม่เมื่อที่ไม่พอ
 * @returns {{ pieces: {page: number, block: object, from?: number, to?: number}[], page: number, y: number }}
 */
function placeColumn(blocks, start, sizes, limitOf) {
  let { page, y } = start
  const pieces = []
  const nextPage = () => {
    page += 1
    y = 0
  }

  for (const block of blocks) {
    const size = sizes.get(block.key)
    if (!block.rows) {
      if (y > 0 && y + size.height > limitOf(page)) nextPage()
      pieces.push({ page, block })
      y += size.height + GAP
      continue
    }

    const chrome = size.height - sum(size.rows)
    const count = block.rows.length
    let from = 0
    while (from < count) {
      let used = chrome
      let to = from
      while (to < count && y + used + size.rows[to] <= limitOf(page)) {
        used += size.rows[to]
        to += 1
      }
      if (to - from < Math.min(MIN_ROWS, count - from) && y > 0) {
        nextPage()
        continue
      }
      to = Math.max(to, from + 1)
      pieces.push({ page, block, from, to })
      y += used + GAP
      from = to
      if (from < count) nextPage()
    }
  }
  return { pieces, page, y }
}

/**
 * chapters: [{ key, title, large, bands: [[block, ...]] | [[...ซ้าย], [...ขวา]] }]
 * แต่ละ chapter ขึ้นหน้าใหม่ · band 1 คอลัมน์ = เต็มความกว้าง · 2 คอลัมน์ = ซ้ายและขวาแบ่งหน้าแยกกัน
 * @param {Map<string, {height: number, rows: number[]}>} sizes
 */
export function paginate(chapters, sizes) {
  return chapters.flatMap((chapter) => {
    const limitOf = (page) => PAGE_HEIGHT - PADDING_Y - (chapter.large && page === 0 ? HEADER : HEADER_SMALL)
    const pages = []
    let cursor = { page: 0, y: 0 }

    for (const columns of chapter.bands) {
      const placed = columns.map((blocks) => placeColumn(blocks, cursor, sizes, limitOf))
      placed.forEach(({ pieces }, column) => {
        for (const piece of pieces) {
          const first = piece.page === 0
          pages[piece.page] ??= {
            key: `${chapter.key}-${piece.page}`,
            title: chapter.title,
            large: Boolean(chapter.large && first),
            issuer: Boolean(chapter.issuer && first),
            bands: [],
          }
          const { bands } = pages[piece.page]
          let band = bands.find((item) => item.columns === columns)
          if (!band) {
            band = { columns, pieces: columns.map(() => []) }
            bands.push(band)
          }
          band.pieces[column].push(piece)
        }
      })
      cursor = placed.reduce((last, end) => (end.page > last.page || (end.page === last.page && end.y > last.y) ? end : last), cursor)
    }
    return pages.filter(Boolean)
  })
}
