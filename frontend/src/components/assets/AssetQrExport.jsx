import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../../contexts/languageContextValue.js'
import { FormModal } from '../common/index.js'
import { AssetQrSvg } from './AssetQrCode.jsx'
// รูปแบบรายการเลือกหลายรายการใช้ร่วมกับหน้าต่างเลือกพนักงานของรายงาน
import '../reports/reports.css'
import '../../pages/admin/assets.css'

// A4 แนวตั้ง 3 × 4 ป้าย ให้ตรงกับ .ast-qr-sheet ใน assets.css
const LABELS_PER_PAGE = 12

// ใช้เฉพาะตอนส่งออก จึงฝังไว้กับหน้าที่พิมพ์ ไม่กระทบการพิมพ์ของหน้าอื่น
const PRINT_CSS = `
  @page { size: A4 portrait; margin: 0; }
  @media print {
    html, body { margin: 0; background: #fff; }
    body > *:not(.ast-qr-print) { display: none !important; }
    .ast-qr-print { display: block !important; }
  }
`

/** เลือกทรัพย์สินที่จะรวมในไฟล์ QR · เริ่มจากเลือกทุกชิ้นที่ตรงกับตัวกรองในทะเบียน แล้วนำชิ้นที่ไม่ต้องการออก */
export function AssetQrExportModal({ assets, onExport, onClose }) {
  const { t } = useLang()
  const [selected, setSelected] = useState(() => new Set(assets.map((asset) => asset.id)))
  const [query, setQuery] = useState('')

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const rows = assets.filter((asset) => {
    const text = [asset.asset_code, asset.serial_number, asset.name, asset.holder_employee_code, asset.holder_name]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return words.every((word) => text.includes(word))
  })
  const checkedRows = rows.filter((asset) => selected.has(asset.id)).length
  const allChecked = rows.length > 0 && checkedRows === rows.length

  const toggle = (ids, checked) => {
    setSelected((prev) => {
      const next = new Set(prev)
      ids.forEach((id) => (checked ? next.add(id) : next.delete(id)))
      return next
    })
  }

  return (
    <FormModal open title={t('assets.admin.qrExport')} onClose={onClose}>
      <input
        type="search"
        className="input-control ast-qr-export__search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t('assets.admin.searchPlaceholder')}
        aria-label={t('assets.admin.searchAria')}
        autoComplete="off"
      />

      <div className="reports-picker__list">
        <label className="reports-check reports-picker__all">
          <input
            type="checkbox"
            checked={allChecked}
            disabled={rows.length === 0}
            ref={(input) => {
              if (input) input.indeterminate = checkedRows > 0 && !allChecked
            }}
            onChange={() => toggle(rows.map((asset) => asset.id), !allChecked)}
          />
          <span>{t('reports.picker.selectAll')}</span>
          <span className="reports-check__count" aria-live="polite">
            {t('reports.selectedCount', { count: selected.size, total: assets.length })}
          </span>
        </label>
        {rows.length === 0 && <p className="reports-empty">{t('assets.admin.empty')}</p>}
        {rows.map((asset) => (
          <label key={asset.id} className="reports-check reports-picker__row">
            <input
              type="checkbox"
              checked={selected.has(asset.id)}
              onChange={() => toggle([asset.id], !selected.has(asset.id))}
            />
            <span className="reports-picker__name">
              <b>{asset.name}</b>
              <span>{[asset.asset_code, asset.company_name].filter(Boolean).join(' · ')}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="dialog-panel__actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={selected.size === 0}
          onClick={() => onExport(assets.filter((asset) => selected.has(asset.id)))}
        >
          {t('reports.exportPdf')}
        </button>
      </div>
    </FormModal>
  )
}

/** วางป้ายทุกชิ้นไว้นอกแอป รอฟอนต์แล้วเปิดหน้าต่างพิมพ์ (บันทึกเป็น PDF) แบบเดียวกับ ReportPrint · onDone ต้องคงที่ */
export function AssetQrPrint({ assets, onDone }) {
  const { t } = useLang()
  const rootRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    const originalTitle = document.title

    async function print() {
      await document.fonts.ready
      // ป้ายถูกซ่อนไว้จนถึงตอนพิมพ์ เบราว์เซอร์จึงยังไม่โหลดฟอนต์ไทยให้เอง
      const family = getComputedStyle(document.body).fontFamily
      const text = rootRef.current.textContent
      await Promise.allSettled([400, 600, 700].map((weight) => document.fonts.load(`${weight} 16px ${family}`, text)))
      if (cancelled) return
      document.title = `QR-Assets-${new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' })}`
      window.addEventListener('afterprint', onDone, { once: true })
      window.print()
    }

    print()
    return () => {
      cancelled = true
      document.title = originalTitle
      window.removeEventListener('afterprint', onDone)
    }
  }, [onDone])

  const pages = []
  for (let i = 0; i < assets.length; i += LABELS_PER_PAGE) pages.push(assets.slice(i, i + LABELS_PER_PAGE))

  return createPortal(
    <div className="ast-qr-print" ref={rootRef}>
      <style>{PRINT_CSS}</style>
      {pages.map((page) => (
        <div key={page[0].id} className="ast-qr-sheet">
          {page.map((asset) => (
            <div key={asset.id} className="ast-qr-label">
              <AssetQrSvg code={asset.asset_code} label={t('assets.my.qrTitle')} />
              <b>{asset.asset_code}</b>
              <strong>{asset.name}</strong>
              <span>{asset.company_name}</span>
            </div>
          ))}
        </div>
      ))}
    </div>,
    document.body,
  )
}
