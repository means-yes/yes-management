import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import { formatDate } from '../../pages/attendanceFormat.js'
import { ReportBlock } from './ReportParts.jsx'
import { PAGE_HEIGHT, PAGE_WIDTH, paginate } from './reportLayout.js'
import './reports.css'

const DEFAULT_LOGO = '/pwa-192x192.png'
/** จอเล็กไม่ย่อต่ำกว่านี้เมื่อขยายตัวอย่าง เพื่อให้อ่านได้ และเลื่อนแนวนอนแทน */
const MIN_VIEWER_SCALE = 0.9
/** popup ใช้พื้นที่จอได้ไม่เกินสัดส่วนนี้ */
const VIEWER_MAX = 0.96
/** ระยะขอบใน 8px และเส้นกรอบ 1px สองด้าน เผื่อปัดเศษ 2px */
const VIEWER_EDGE = 20

// ใช้เฉพาะตอนส่งออก จึงฝังไว้กับหน้าที่พิมพ์ ไม่กระทบการพิมพ์ของหน้าอื่นที่เปิดต่อจากหน้านี้
const PRINT_CSS = `
  @page { size: A4 landscape; margin: 0; }
  @media print {
    html, body { margin: 0; background: #fff; }
    body > *:not(.rpt-print) { display: none !important; }
    .rpt-print { display: block !important; }
  }
`

function ReportPage({ page, index, total, report, logoUrl }) {
  const { t } = useLang()
  return (
    <article className="rpt rpt-page">
      <header className={`rpt-head${page.large ? ' rpt-head--large' : ''}`}>
        <img src={logoUrl || DEFAULT_LOGO} alt="" />
        <div>
          <h1>{page.title}</h1>
          <p>{[report.company.name, report.team?.name].filter(Boolean).join(' · ')}</p>
        </div>
        {report.is_draft && <span className="rpt-draft">{t('reports.draft')}</span>}
        {page.issuer && (
          <div className="rpt-head__issuer">
            <p>
              {t('reports.issuedBy')} <b>{report.issue?.issued_by ?? report.generated_by}</b>
            </p>
            <p>
              {t('reports.issuedAt')} <b>{formatDate((report.issue?.issued_at ?? report.generated_at).slice(0, 10))}</b>
            </p>
          </div>
        )}
      </header>
      <div className="rpt-body">
        {page.bands.map((band) => (
          <div key={band.columns[0][0].key} className={band.columns.length > 1 ? 'rpt-two' : 'rpt-one'}>
            {band.pieces.map((pieces, column) => (
              <div key={band.columns[column][0].key} className="rpt-column">
                {pieces.map(({ block, from, to }) => (
                  <ReportBlock key={block.key} block={block} from={from} to={to} />
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>
      <footer>{t('reports.pageOf', { page: index + 1, total })}</footer>
    </article>
  )
}

/** วาดทุก block นอกจอเพื่อวัดความสูงจริง แล้วส่งหน้าที่จัดแล้วกลับ · onLayout ต้องคงที่ (setState) */
export function ReportMeasure({ chapters, onLayout }) {
  const rootRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    const root = rootRef.current

    async function measure() {
      // บังคับจัดวางก่อน เพื่อให้เบราว์เซอร์เริ่มโหลดฟอนต์ที่ข้อความใช้ แล้วจึงรอให้โหลดครบ
      root.getBoundingClientRect()
      await document.fonts.ready
      if (cancelled) return
      const sizes = new Map()
      for (const element of root.querySelectorAll('[data-block]')) {
        sizes.set(element.dataset.block, {
          height: Math.ceil(element.getBoundingClientRect().height),
          rows: [...element.querySelectorAll('tbody > tr')].map((row) => row.getBoundingClientRect().height),
        })
      }
      onLayout({ chapters, pages: paginate(chapters, sizes) })
    }

    measure()
    return () => {
      cancelled = true
    }
  }, [chapters, onLayout])

  return createPortal(
    <div className="rpt rpt-measure" ref={rootRef} aria-hidden="true">
      {chapters.map((chapter) =>
        chapter.bands.map((columns) => (
          <div key={columns[0][0].key} className={columns.length > 1 ? 'rpt-two' : 'rpt-one'}>
            {columns.map((blocks) => (
              <div key={blocks[0].key} className="rpt-column">
                {blocks.map((block) => (
                  <ReportBlock key={block.key} block={block} />
                ))}
              </div>
            ))}
          </div>
        )),
      )}
    </div>,
    document.body,
  )
}

/** อัตราส่วนที่ทำให้หน้ากระดาษกว้างเท่ากรอบ ปรับตามขนาดจอ */
function useFitScale(frameRef) {
  const [scale, setScale] = useState(0)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / PAGE_WIDTH))
    observer.observe(frameRef.current)
    return () => observer.disconnect()
  }, [frameRef])
  return scale
}

/**
 * อัตราส่วนของ popup: จอ 768px ขึ้นไปเห็นทั้งหน้าโดยไม่ต้องเลื่อน · จอเล็กกว่านั้นคงขนาดที่อ่านได้แล้วเลื่อนดู
 * ค่าขอบต้องตรงกับ .rpt-viewer ใน reports.css
 */
function useViewerScale(barRef) {
  const [scale, setScale] = useState(0)
  useLayoutEffect(() => {
    function update() {
      const { clientWidth, clientHeight } = document.documentElement
      if (clientWidth < 768) {
        setScale(MIN_VIEWER_SCALE)
        return
      }
      const width = clientWidth * VIEWER_MAX - VIEWER_EDGE
      const height = clientHeight * VIEWER_MAX - VIEWER_EDGE - barRef.current.offsetHeight
      setScale(Math.min(width / PAGE_WIDTH, height / PAGE_HEIGHT))
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [barRef])
  return scale
}

function ScaledPage({ pages, index, report, logoUrl, scale }) {
  return (
    <div className="rpt-scaled" style={{ width: PAGE_WIDTH * scale, height: PAGE_HEIGHT * scale }}>
      <div style={{ transform: `scale(${scale})` }}>
        <ReportPage page={pages[index]} index={index} total={pages.length} report={report} logoUrl={logoUrl} />
      </div>
    </div>
  )
}

export function ReportNav({ index, total, onChange }) {
  const { t } = useLang()
  return (
    <div className="reports-nav">
      <button type="button" className="btn btn-secondary btn-sm" disabled={index === 0} onClick={() => onChange(index - 1)}>
        {t('reports.previousPage')}
      </button>
      <span>{t('reports.pageOf', { page: index + 1, total })}</span>
      <button type="button" className="btn btn-secondary btn-sm" disabled={index >= total - 1} onClick={() => onChange(index + 1)}>
        {t('reports.nextPage')}
      </button>
    </div>
  )
}

/** ตัวอย่าง 1 หน้า ย่อให้พอดีความกว้างของการ์ด กดเพื่อขยาย */
export function ReportPreview({ pages, index, report, logoUrl, onOpen }) {
  const { t } = useLang()
  const frameRef = useRef(null)
  const scale = useFitScale(frameRef)
  return (
    <div className="rpt-preview" ref={frameRef}>
      <ScaledPage pages={pages} index={index} report={report} logoUrl={logoUrl} scale={scale} />
      <button type="button" className="rpt-preview__open" aria-label={t('reports.openPreview')} onClick={onOpen} />
    </div>
  )
}

/** ตัวอย่างขนาดใหญ่ใน popup กลางจอ · <dialog> แบบ modal กักโฟกัส ปิดด้วย Escape และคืนโฟกัสให้ปุ่มเดิมเมื่อปิด */
export function ReportViewer({ pages, index, report, logoUrl, onChange, onClose }) {
  const { t } = useLang()
  const dialogRef = useRef(null)
  const scrollRef = useRef(null)
  const pressedOnBackdropRef = useRef(false)
  const barRef = useRef(null)
  const total = pages.length

  useBodyScrollLock(true)

  // ต้องสั่งปิดก่อน element ถูกถอดออก เบราว์เซอร์จึงคืนโฟกัสให้
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  // หลัง showModal เพราะต้องวัดความสูงของแถบหัว
  const scale = useViewerScale(barRef)

  useEffect(() => {
    scrollRef.current.scrollTo(0, 0)
  }, [index])

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'ArrowLeft' && index > 0) onChange(index - 1)
      if (event.key === 'ArrowRight' && index < total - 1) onChange(index + 1)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [index, total, onChange])

  return createPortal(
    <dialog
      ref={dialogRef}
      className="rpt-viewer"
      aria-modal="true"
      aria-label={t('reports.previewTitle')}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onMouseDown={(event) => {
        pressedOnBackdropRef.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        // เนื้อหาเต็มกรอบ popup จึงถือว่าการกดที่ตัว dialog เองเป็นการกดฉากหลัง
        if (pressedOnBackdropRef.current && event.target === event.currentTarget) onClose()
      }}
    >
      <div className="rpt-viewer__bar" ref={barRef}>
        <h2 className="dialog-panel__title">{t('reports.previewTitle')}</h2>
        <ReportNav index={index} total={total} onChange={onChange} />
        <button type="button" className="dialog-panel__close" onClick={onClose} aria-label={t('common.close')} title={t('common.close')}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
      <div className="rpt-viewer__scroll" ref={scrollRef}>
        <ScaledPage pages={pages} index={index} report={report} logoUrl={logoUrl} scale={scale} />
      </div>
    </dialog>,
    document.body,
  )
}

/** วางทุกหน้าไว้นอกแอป รอฟอนต์และรูปครบแล้วเปิดหน้าต่างพิมพ์ (บันทึกเป็น PDF) · onDone ต้องคงที่ */
export function ReportPrint({ pages, report, logoUrl, fileName, onDone }) {
  const rootRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    const originalTitle = document.title

    async function print() {
      await document.fonts.ready
      // โหลดโลโก้ไม่สำเร็จไม่ควรทำให้ส่งออกไม่ได้
      await Promise.allSettled([...rootRef.current.querySelectorAll('img')].map((image) => image.decode()))
      if (cancelled) return
      document.title = fileName
      window.addEventListener('afterprint', onDone, { once: true })
      window.print()
    }

    print()
    return () => {
      cancelled = true
      document.title = originalTitle
      window.removeEventListener('afterprint', onDone)
    }
  }, [fileName, onDone])

  return createPortal(
    <div className="rpt-print" ref={rootRef}>
      <style>{PRINT_CSS}</style>
      {pages.map((page, index) => (
        <ReportPage key={page.key} page={page} index={index} total={pages.length} report={report} logoUrl={logoUrl} />
      ))}
    </div>,
    document.body,
  )
}
