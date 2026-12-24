import { useEffect, useId, useRef, useState } from 'react'

/**
 * ช่องชื่อบริษัท: เลือกชื่อที่มีอยู่หรือพิมพ์ชื่อใหม่ได้ · ใช้หน้าตาเมนูเดียวกับ SelectDropdown
 * (แทน <datalist> ซึ่งเบราว์เซอร์กำหนดหน้าตาเอง · ผู้ใช้สั่ง 24 ธ.ค. 2569)
 */
export default function CompanyNameInput({ id, value, names, placeholder, disabled, invalid, onChange }) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const rootRef = useRef(null)
  const listId = useId()

  // ค่าที่ตรงกับชื่อเดิมพอดีแสดงทุกชื่อ เพื่อให้เปลี่ยนไปเลือกชื่ออื่นได้
  const query = value.trim().toLowerCase()
  const options = names.includes(value.trim()) ? names : names.filter((n) => n.toLowerCase().includes(query))
  const isOpen = open && options.length > 0

  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  function show() {
    setActiveIndex(-1)
    setOpen(true)
  }

  function select(name) {
    onChange(name)
    setOpen(false)
  }

  function handleKeyDown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!isOpen) {
        show()
        return
      }
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((prev) => (prev + step + options.length) % options.length)
    } else if (event.key === 'Enter' && isOpen && options[activeIndex]) {
      event.preventDefault()
      select(options[activeIndex])
    } else if (event.key === 'Escape' && isOpen) {
      // ปิดเฉพาะเมนู ไม่ปิด pop up
      event.stopPropagation()
      setOpen(false)
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <div className="ui-select org-name-combo" ref={rootRef}>
      <input
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-activedescendant={isOpen && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        aria-invalid={invalid}
        className="input-control"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onClick={show}
        onChange={(event) => {
          onChange(event.target.value)
          show()
        }}
        onKeyDown={handleKeyDown}
      />
      {names.length > 0 && (
        <svg
          className="ui-select__chev"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      )}
      {isOpen && (
        <div id={listId} className="ui-select__menu" role="listbox">
          {options.map((name, index) => (
            <button
              key={name}
              id={`${listId}-${index}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={name === value.trim()}
              className={`ui-select__opt${name === value.trim() || index === activeIndex ? ' ui-select__opt--active' : ''}`}
              onClick={() => select(name)}
            >
              {name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
