import { useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../contexts/languageContextValue.js'

const DEFAULT_MAX_FILES = 5
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function fileKey(file) {
  return `${file.name}::${file.size}::${file.lastModified}`
}

function isAccepted(file, accept) {
  if (!accept) return true
  const tokens = accept
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  if (tokens.length === 0) return true
  const lowerName = (file.name || '').toLowerCase()
  const lowerType = (file.type || '').toLowerCase()
  return tokens.some((tok) => {
    if (tok.startsWith('.')) return lowerName.endsWith(tok)
    if (tok.endsWith('/*')) return lowerType.startsWith(tok.slice(0, -1))
    return lowerType === tok
  })
}

function FileItemThumb({ file }) {
  const isImage = Boolean(file?.type?.startsWith('image/'))
  const imgRef = useRef(null)

  useEffect(() => {
    if (!isImage) return undefined
    const img = imgRef.current
    if (!img) return undefined
    const url = URL.createObjectURL(file)
    img.src = url
    return () => {
      img.removeAttribute('src')
      URL.revokeObjectURL(url)
    }
  }, [file, isImage])

  if (isImage) {
    return (
      <span className="multi-file-picker__thumb" aria-hidden="true">
        <img ref={imgRef} alt="" />
      </span>
    )
  }

  return (
    <span className="multi-file-picker__thumb multi-file-picker__thumb--doc" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
      </svg>
    </span>
  )
}

/**
 * คอมโพเนนต์กลางเลือกไฟล์แนบหลายไฟล์ (สูงสุด maxFiles ไฟล์, ขนาดไม่เกิน maxFileSizeBytes ต่อไฟล์)
 * เลือกเพิ่มทีละรอบได้ กันไฟล์ซ้ำ และแสดงรายการไฟล์พร้อมปุ่มลบทีละไฟล์
 */
export default function MultiFilePicker({
  id,
  files = [],
  onChange,
  accept = '.pdf,.jpg,.jpeg,.png',
  maxFiles = DEFAULT_MAX_FILES,
  maxFileSizeBytes = DEFAULT_MAX_BYTES,
  disabled = false,
  className = '',
  existingCount = 0,
}) {
  const { t } = useLang()
  const inputRef = useRef(null)
  const [localWarning, setLocalWarning] = useState('')

  const maxMb = useMemo(() => Math.round(maxFileSizeBytes / (1024 * 1024)), [maxFileSizeBytes])
  const remainingSlots = Math.max(0, maxFiles - existingCount - files.length)
  const totalSelected = existingCount + files.length

  function handleInputChange(e) {
    const incoming = Array.from(e.target.files || [])
    // ล้างค่า input เพื่อให้อัปโหลดไฟล์ชื่อเดิมซ้ำได้หากผู้ใช้เพิ่งลบออก
    e.target.value = ''
    if (incoming.length === 0) return

    const existingKeys = new Set(files.map(fileKey))
    const next = [...files]
    const warnings = []

    for (const file of incoming) {
      if (!isAccepted(file, accept)) {
        warnings.push(t('common.multiFile.unsupportedType', { name: file.name }))
        continue
      }
      if (file.size > maxFileSizeBytes) {
        warnings.push(t('common.multiFile.tooLarge', { name: file.name, maxMb }))
        continue
      }
      const key = fileKey(file)
      if (existingKeys.has(key)) {
        warnings.push(t('common.multiFile.duplicateSkipped', { name: file.name }))
        continue
      }
      if (existingCount + next.length >= maxFiles) {
        warnings.push(t('common.multiFile.maxReached', { max: maxFiles }))
        break
      }
      existingKeys.add(key)
      next.push(file)
    }

    setLocalWarning(warnings[0] || '')
    if (next.length !== files.length) {
      onChange?.(next)
    }
  }

  function handleRemove(index) {
    setLocalWarning('')
    const next = files.filter((_, i) => i !== index)
    onChange?.(next)
  }

  return (
    <div className={`multi-file-picker ${className}`.trim()}>
      <input
        ref={inputRef}
        id={id}
        type="file"
        multiple
        accept={accept}
        className="input-control lq-file-input"
        disabled={disabled || remainingSlots === 0}
        onChange={handleInputChange}
      />

      <div className="multi-file-picker__meta">
        <span>{t('common.multiFile.countLabel', { count: totalSelected, max: maxFiles })}</span>
        <span className="multi-file-picker__hint">
          {t('common.multiFile.hintMax', { max: maxFiles, maxMb })}
        </span>
      </div>

      {localWarning && (
        <p className="multi-file-picker__warn" role="alert">
          {localWarning}
        </p>
      )}

      {files.length > 0 && (
        <ul className="multi-file-picker__list">
          {files.map((file, idx) => (
            <li key={fileKey(file)} className="multi-file-picker__item">
              <FileItemThumb file={file} />
              <div className="multi-file-picker__info">
                <span className="multi-file-picker__name" title={file.name}>
                  {file.name}
                </span>
                <span className="multi-file-picker__size">{formatBytes(file.size)}</span>
              </div>
              <button
                type="button"
                className="multi-file-picker__remove"
                disabled={disabled}
                onClick={() => handleRemove(idx)}
                aria-label={t('common.multiFile.removeAria', { name: file.name })}
                title={t('common.multiFile.removeAria', { name: file.name })}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
