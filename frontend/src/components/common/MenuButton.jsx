import { useEffect, useId, useRef, useState } from 'react'
import './common.css'

/**
 * ปุ่มที่กดแล้วมีเมนูตัวเลือกห้อยใต้ปุ่ม (dropdown) แทนการเปิดหน้าต่างหรือกล่องใหม่ (ADR-0005)
 * คีย์บอร์ด: ลูกศรขึ้น/ลง/Home/End เลื่อนตัวเลือก · Esc ปิดและคืนโฟกัสให้ปุ่ม · Tab ปิดเมนู · ปุ่มลูกศรลงที่ปุ่มเปิดเมนู
 * @param {{ label: React.ReactNode, items: { key: string, label: React.ReactNode, onSelect: () => void }[], className?: string, align?: 'left' | 'right' }} props
 */
export default function MenuButton({ label, items, className = 'btn btn-primary', align = 'right' }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  const buttonRef = useRef(null)
  const itemRefs = useRef([])
  const menuId = useId()

  // กดนอกเมนูเพื่อปิด
  useEffect(() => {
    if (!open) return undefined
    function handlePointerDown(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('touchstart', handlePointerDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('touchstart', handlePointerDown)
    }
  }, [open])

  // เปิดเมนูแล้วย้ายโฟกัสไปตัวเลือกแรก
  useEffect(() => {
    if (open) itemRefs.current[0]?.focus()
  }, [open])

  function close(returnFocus) {
    setOpen(false)
    if (returnFocus) buttonRef.current?.focus()
  }

  function focusItem(index) {
    const count = items.length
    itemRefs.current[(index + count) % count]?.focus()
  }

  function handleItemKeyDown(event, index) {
    switch (event.key) {
      case 'Escape':
        event.preventDefault()
        close(true)
        break
      case 'ArrowDown':
        event.preventDefault()
        focusItem(index + 1)
        break
      case 'ArrowUp':
        event.preventDefault()
        focusItem(index - 1)
        break
      case 'Home':
        event.preventDefault()
        focusItem(0)
        break
      case 'End':
        event.preventDefault()
        focusItem(items.length - 1)
        break
      case 'Tab':
        setOpen(false)
        break
      default:
    }
  }

  function handleButtonKeyDown(event) {
    if (event.key === 'ArrowDown' && !open) {
      event.preventDefault()
      setOpen(true)
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      setOpen(false)
    }
  }

  return (
    <div className="menu-btn" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={className}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleButtonKeyDown}
      >
        {label}
        <svg className="menu-btn__chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open && (
        <div id={menuId} role="menu" className={`menu-btn__list menu-btn__list--${align}`}>
          {items.map((item, index) => (
            <button
              key={item.key}
              ref={(el) => {
                itemRefs.current[index] = el
              }}
              type="button"
              role="menuitem"
              className="menu-btn__item"
              onKeyDown={(event) => handleItemKeyDown(event, index)}
              onClick={() => {
                setOpen(false)
                item.onSelect()
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
