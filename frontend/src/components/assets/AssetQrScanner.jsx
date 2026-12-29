import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../contexts/languageContextValue.js'

const SCAN_INTERVAL_MS = 150
const FRAME_MAX = 640
// ตัวอ่านไวต่อขนาดภาพ รูปจากกล้องมือถือใหญ่มาก จึงลองหลายขนาด
const PHOTO_SIZES = [1600, 1000, 600]

// ใช้ jsQR ทุกเบราว์เซอร์ เพราะ BarcodeDetector ไม่มีใน Safari ของ iPhone · โหลดเมื่อเริ่มสแกนเท่านั้น
const loadDecoder = () => import('jsqr').then((m) => m.default)

function decode(jsQR, source, width, height, max) {
  const scale = Math.min(1, max / Math.max(width, height))
  const w = Math.round(width * scale)
  const h = Math.round(height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(source, 0, 0, w, h)
  return jsQR(ctx.getImageData(0, 0, w, h).data, w, h)?.data || null
}

// กล้องทำงานเท่าที่ component นี้แสดงอยู่ ปิดหน้าต่างด้วยวิธีใดก็หยุดกล้องเสมอ
function CameraView({ onScan, onError, label }) {
  const videoRef = useRef(null)
  const handlers = useRef({ onScan, onError })

  useEffect(() => {
    handlers.current = { onScan, onError }
  })

  useEffect(() => {
    const video = videoRef.current
    let stopped = false
    let stream = null
    let timer = null

    async function start() {
      try {
        const [jsQR, media] = await Promise.all([
          loadDecoder(),
          navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }),
        ])
        stream = media
        // ผู้ใช้ปิดหน้าต่างก่อนกดอนุญาตกล้อง
        if (stopped) {
          stopStream()
          return
        }
        video.srcObject = media
        await video.play()
        const tick = () => {
          if (stopped) return
          const text = video.videoWidth
            ? decode(jsQR, video, video.videoWidth, video.videoHeight, FRAME_MAX)
            : null
          if (text) {
            stopped = true
            stopStream()
            handlers.current.onScan(text)
            return
          }
          timer = setTimeout(tick, SCAN_INTERVAL_MS)
        }
        tick()
      } catch {
        stopStream()
        if (!stopped) handlers.current.onError()
      }
    }

    function stopStream() {
      stream?.getTracks().forEach((track) => track.stop())
    }

    start()
    return () => {
      stopped = true
      clearTimeout(timer)
      stopStream()
    }
  }, [])

  return <video ref={videoRef} className="ast-scan-video" aria-label={label} playsInline muted />
}

export default function AssetQrScanner({ onScan, onError }) {
  const { t } = useLang()
  const [cameraOn, setCameraOn] = useState(false)
  const fileRef = useRef(null)

  async function handlePhoto(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setCameraOn(false)
    let text = null
    try {
      const [jsQR, image] = await Promise.all([loadDecoder(), createImageBitmap(file)])
      for (const size of PHOTO_SIZES) {
        text = decode(jsQR, image, image.width, image.height, size)
        if (text) break
      }
      image.close()
    } catch {
      text = null
    }
    if (text) onScan(text)
    else onError(t('assets.my.scanPhotoNotFound'))
  }

  function toggleCamera() {
    if (cameraOn) {
      setCameraOn(false)
      return
    }
    // เบราว์เซอร์เปิดกล้องให้เฉพาะ HTTPS หรือ localhost
    if (!navigator.mediaDevices?.getUserMedia) {
      onError(t('assets.my.scanCameraError'))
      return
    }
    setCameraOn(true)
  }

  return (
    <div className="ast-scan-tools">
      {cameraOn && (
        <CameraView
          label={t('assets.my.scanAria')}
          onScan={(text) => {
            setCameraOn(false)
            onScan(text)
          }}
          onError={() => {
            setCameraOn(false)
            onError(t('assets.my.scanCameraError'))
          }}
        />
      )}
      <div className="ast-scan-tools__actions">
        <button type="button" className="ast-btn ast-btn--primary" onClick={toggleCamera}>
          {cameraOn ? t('assets.my.scanCameraStop') : t('assets.my.scanCamera')}
        </button>
        <button type="button" className="ast-btn ast-btn--secondary" onClick={() => fileRef.current?.click()}>
          {t('assets.my.scanPhoto')}
        </button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={handlePhoto} />
      </div>
    </div>
  )
}
