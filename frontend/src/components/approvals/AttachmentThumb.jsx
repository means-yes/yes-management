import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { fetchAttachment, openAttachment } from '../../api/approvals.js'
import { useLang } from '../../contexts/languageContextValue.js'
import useBodyScrollLock from '../../hooks/useBodyScrollLock.js'
import '../../pages/admin/approvals.css'

/**
 * รูปหลักฐานในรายละเอียดคำขอ กรอบขนาดเท่ากันทุกรูป กดรูปเพื่อขยายเป็น Lightbox ในหน้าต่างเดิม
 * โหลดรูปไม่สำเร็จ หรือไฟล์ไม่ใช่รูป (เช่น PDF ของใบลา) จะแสดงชื่อไฟล์แทน และกดเปิดในแท็บใหม่ได้
 * ผู้เรียกต้องใส่ key เป็น id ของไฟล์ เพื่อไม่ให้รูปของคำขอก่อนหน้าค้าง
 * basePath: ช่องทางเปิดไฟล์ (ไม่ระบุ = กล่องรวมของ Super admin · '/v1/me' = ไฟล์ของผู้ยื่นเอง)
 */
export default function AttachmentThumb({ attachment, basePath, onError }) {
  const { t } = useLang()
  const { id, name } = attachment
  const [src, setSrc] = useState(null)
  const [failed, setFailed] = useState(false)
  const [lightboxOpen, setLightboxOpen] = useState(false)

  useBodyScrollLock(lightboxOpen)

  useEffect(() => {
    const controller = new AbortController()
    let url = null
    fetchAttachment(id, { basePath, signal: controller.signal })
      .then((blob) => {
        if (controller.signal.aborted) return
        if (blob.type && !blob.type.startsWith('image/')) {
          setFailed(true)
          return
        }
        url = URL.createObjectURL(blob)
        setSrc(url)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [id, basePath])

  useEffect(() => {
    if (!lightboxOpen) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setLightboxOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [lightboxOpen])

  const canPreviewImage = Boolean(src && !failed)

  function handleThumbClick() {
    if (canPreviewImage) {
      setLightboxOpen(true)
    } else {
      openAttachment(id, basePath).catch(onError)
    }
  }

  return (
    <>
      <button
        type="button"
        className="apr-thumb"
        title={name}
        aria-label={name}
        aria-busy={!src && !failed}
        onClick={handleThumbClick}
      >
        {failed && <span className="apr-thumb__name">{name}</span>}
        {canPreviewImage && <img src={src} alt="" onError={() => setFailed(true)} />}
      </button>

      {lightboxOpen && canPreviewImage && createPortal(
        <div
          className="apr-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={t('approvals.lightbox.previewAlt', { name })}
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxOpen(false)
          }}
        >
          <div className="apr-lightbox__card">
            <div className="apr-lightbox__head">
              <span className="apr-lightbox__title" title={name}>{name}</span>
              <div className="apr-lightbox__actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => openAttachment(id, basePath).catch(onError)}
                >
                  {t('approvals.lightbox.openNewTab')}
                </button>
                <button
                  type="button"
                  className="apr-lightbox__close"
                  onClick={() => setLightboxOpen(false)}
                  aria-label={t('approvals.lightbox.closeAria')}
                  title={t('approvals.lightbox.closeAria')}
                >
                  ×
                </button>
              </div>
            </div>
            <div className="apr-lightbox__body">
              <img src={src} alt={t('approvals.lightbox.previewAlt', { name })} />
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
