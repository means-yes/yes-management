import { useMemo, useState } from 'react'
import { useLang } from '../../contexts/languageContextValue.js'
import { buildAssetUrl, buildQrMatrix, wrapLabel } from '../../utils/assetQr.js'

// QR เป็นดำบนขาวเสมอทั้งโหมดสว่างและมืด เพราะกล้องหลายรุ่นอ่าน QR กลับสีไม่ได้
const DARK = '#000000'
const LIGHT = '#ffffff'

// ใช้โดเมนที่เปิดอยู่ จึงต้อง export จากเว็บจริงก่อนนำไปติดบนอุปกรณ์
const assetUrl = (code) => buildAssetUrl(window.location.origin, code)

export function AssetQrSvg({ code, label }) {
  const { size, path } = useMemo(() => {
    const qr = buildQrMatrix(assetUrl(code))
    let d = ''
    for (let row = 0; row < qr.size; row += 1) {
      for (let col = 0; col < qr.size; col += 1) {
        if (qr.isDark(row, col)) d += `M${col} ${row}h1v1h-1z`
      }
    }
    return { size: qr.size, path: d }
  }, [code])

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="ast-qr-svg"
      role="img"
      aria-label={`${label} ${code}`}
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill={LIGHT} />
      <path d={path} fill={DARK} />
    </svg>
  )
}

// ป้ายพร้อมพิมพ์: QR + รหัส + ชื่อ + บริษัท · ไม่ใส่ผู้ถือครอง เพราะเปลี่ยนได้และเป็นข้อมูลส่วนบุคคล
async function drawLabel(asset) {
  const qr = buildQrMatrix(assetUrl(asset.asset_code))
  // ขนาดช่องเป็นจำนวนเต็มพิกเซล ขอบ QR จึงคมเมื่อพิมพ์
  const cell = Math.ceil(880 / qr.size)
  const width = qr.size * cell
  const maxText = width - cell * 8
  const family = getComputedStyle(document.body).fontFamily
  const rows = [
    { text: asset.asset_code, weight: 700, px: 64, maxLines: 2 },
    { text: asset.name, weight: 600, px: 40, maxLines: 2 },
    { text: asset.company_name, weight: 400, px: 34, maxLines: 2 },
  ].filter((r) => r.text)

  // รอฟอนต์ไทยก่อนวาด มิฉะนั้น canvas จะใช้ฟอนต์สำรอง · โหลดไม่ได้ก็ยังวาดต่อได้
  await Promise.all(
    rows.map((r) => document.fonts.load(`${r.weight} ${r.px}px ${family}`, r.text).catch(() => {})),
  )

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const lines = rows.flatMap((r) => {
    const font = `${r.weight} ${r.px}px ${family}`
    ctx.font = font
    return wrapLabel(r.text, (s) => ctx.measureText(s).width <= maxText, r.maxLines)
      .map((text) => ({ text, font, height: Math.round(r.px * 1.5) }))
  })

  canvas.width = width
  canvas.height = width + lines.reduce((sum, l) => sum + l.height, 0) + cell * 3
  ctx.fillStyle = LIGHT
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = DARK
  for (let row = 0; row < qr.size; row += 1) {
    for (let col = 0; col < qr.size; col += 1) {
      if (qr.isDark(row, col)) ctx.fillRect(col * cell, row * cell, cell, cell)
    }
  }
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  let y = width
  for (const line of lines) {
    ctx.font = line.font
    ctx.fillText(line.text, width / 2, y + line.height / 2)
    y += line.height
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('QR_EXPORT_FAILED'))), 'image/png')
  })
}

export function AssetQrDownloadButton({ asset }) {
  const { t } = useLang()
  const [busy, setBusy] = useState(false)

  async function handleDownload() {
    setBusy(true)
    try {
      const url = URL.createObjectURL(await drawLabel(asset))
      const link = document.createElement('a')
      link.href = url
      link.download = `QR-${asset.asset_code}.png`
      document.body.appendChild(link)
      link.click()
      link.remove()
      // Safari บน iPhone เริ่มดาวน์โหลดช้ากว่าการคลิก จึงยังไม่คืนหน่วยความจำทันที
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } finally {
      setBusy(false)
    }
  }

  return (
    <button type="button" className="ast-btn ast-btn--primary" onClick={handleDownload} disabled={busy}>
      {t('assets.my.qrDownload')}
    </button>
  )
}
