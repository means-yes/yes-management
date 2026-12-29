import qrcode from 'qrcode-generator'

// QR ทรัพย์สิน (Feature 10) · เนื้อหาเป็นลิงก์เว็บเต็ม กล้องของมือถือทุกเครื่องจึงเปิดได้โดยไม่ต้องมีแอปของบริษัท
const ASSET_CODE = /^[A-Za-z0-9-]{1,30}$/
// ขอบขาวรอบ QR ตามมาตรฐาน ISO/IEC 18004 หากแคบกว่านี้กล้องบางรุ่นอ่านไม่ได้
const QUIET_ZONE = 4

export function buildAssetUrl(origin, code) {
  return `${origin}/my-assets?asset=${encodeURIComponent(code)}`
}

// รับได้ทั้งลิงก์จาก QR และรหัสที่พิมพ์เอง คืนรหัสทรัพย์สิน หรือ null เมื่อไม่ใช่ของระบบนี้
// อ่านเฉพาะรหัสจากลิงก์ ไม่เปิดลิงก์ที่สแกนได้ เพราะ QR อาจพาไปเว็บไซต์อื่น
export function parseAssetScan(text) {
  let code = String(text ?? '').trim()
  if (/^https?:\/\//i.test(code)) {
    try {
      code = new URL(code).searchParams.get('asset') || ''
    } catch {
      return null
    }
  }
  return ASSET_CODE.test(code) ? code.toUpperCase() : null
}

// ตาราง QR รวมขอบขาวแล้ว · ระดับ M ทนรอยเปื้อนราว 15% พอสำหรับสติกเกอร์บนอุปกรณ์
export function buildQrMatrix(text) {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const count = qr.getModuleCount()
  return {
    size: count + QUIET_ZONE * 2,
    isDark: (row, col) => {
      const r = row - QUIET_ZONE
      const c = col - QUIET_ZONE
      return r >= 0 && c >= 0 && r < count && c < count && qr.isDark(r, c)
    },
  }
}

function segments(text, granularity) {
  return Array.from(new Intl.Segmenter('th', { granularity }).segment(text), (s) => s.segment)
}

// แบ่งบรรทัดตามคำ (ภาษาไทยไม่มีช่องว่างระหว่างคำ) โดย fits บอกว่าข้อความยังพอดีความกว้างไหม
// เกิน maxLines ให้ลงท้ายบรรทัดสุดท้ายด้วย …
export function wrapLabel(text, fits, maxLines) {
  const parts = segments(String(text ?? '').trim(), 'word')
    .flatMap((word) => (fits(word) ? [word] : segments(word, 'grapheme')))
  const lines = []
  for (const part of parts) {
    const last = lines.length - 1
    if (last >= 0 && fits(lines[last] + part.trimEnd())) lines[last] += part
    else if (part.trim()) lines.push(part)
  }
  if (lines.length <= maxLines) return lines.map((line) => line.trim())
  const kept = lines.slice(0, maxLines).map((line) => line.trim())
  const tail = segments(kept[maxLines - 1], 'grapheme')
  while (tail.length > 1 && !fits(`${tail.join('')}…`)) tail.pop()
  kept[maxLines - 1] = `${tail.join('').trimEnd()}…`
  return kept
}
