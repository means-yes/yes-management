import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import jsQRModule from 'jsqr'
import { buildAssetUrl, buildQrMatrix, parseAssetScan, wrapLabel } from '../src/utils/assetQr.js'

const jsQR = jsQRModule.default || jsQRModule

function readMatrix({ size, isDark }, cell = 4) {
  const width = size * cell
  const data = new Uint8ClampedArray(width * width * 4).fill(255)
  for (let y = 0; y < width; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (isDark(Math.floor(y / cell), Math.floor(x / cell))) data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3)
    }
  }
  return jsQR(data, width, width)?.data
}

describe('QR ทรัพย์สิน', () => {
  it('QR ที่สร้างอ่านกลับได้เป็นลิงก์ของทรัพย์สินชิ้นนั้น', () => {
    for (const code of ['AST-0001', 'A', 'ABCDEFGHIJ-ABCDEFGHIJ-12345678']) {
      const url = buildAssetUrl('https://hr.example.com', code)
      assert.equal(readMatrix(buildQrMatrix(url)), url)
      assert.equal(parseAssetScan(url), code)
    }
  })

  it('รับรหัสที่พิมพ์เอง และปฏิเสธ QR ที่ไม่ใช่ของทรัพย์สิน', () => {
    assert.equal(parseAssetScan('  ast-0001 '), 'AST-0001')
    for (const text of ['', null, 'https://example.com/pay', 'https://x.com/?asset=../admin', 'WIFI:S:Office;;', 'https://']) {
      assert.equal(parseAssetScan(text), null)
    }
  })

  it('ชื่อยาวถูกตัดบรรทัดไม่เกินที่กำหนดและไม่ล้นความกว้าง', () => {
    const fits = (s) => Array.from(s).length <= 12
    const lines = wrapLabel('คอมพิวเตอร์โน้ตบุ๊กสำหรับทีมออกแบบชั้นสาม', fits, 2)
    assert.equal(lines.length, 2)
    assert.ok(lines.every(fits))
    assert.ok(lines[1].endsWith('…'))
    assert.deepEqual(wrapLabel('จอภาพ', fits, 2), ['จอภาพ'])
    assert.deepEqual(wrapLabel('', fits, 2), [])
  })
})
