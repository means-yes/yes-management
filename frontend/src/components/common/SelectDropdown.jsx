import { Children, isValidElement, useEffect, useMemo, useRef, useState } from 'react'

function extractOptions(children, result = []) {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return
    if (child.type === 'option') {
      const val = child.props.value !== undefined ? String(child.props.value) : ''
      const label =
        typeof child.props.children === 'string' || typeof child.props.children === 'number'
          ? String(child.props.children)
          : Children.toArray(child.props.children).join('')
      result.push({
        value: val,
        label,
        disabled: Boolean(child.props.disabled),
      })
    } else if (child.props?.children) {
      extractOptions(child.props.children, result)
    }
  })
  return result
}

/**
 * Drop-in custom dropdown component แทน native <select> ทั้งระบบ
 * รองรับ <option> children และ onChange({ target: { value, name } }) เหมือน <select> ปกติ
 * badges (ไม่บังคับ): { [value]: ReactNode } ป้ายท้ายชื่อตัวเลือก เช่น StatusBadge
 */
export default function SelectDropdown({
  id,
  name,
  className = '',
  value,
  defaultValue,
  onChange,
  disabled = false,
  required = false,
  children,
  badges,
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}) {
  const [open, setOpen] = useState(false)
  const [menuStyle, setMenuStyle] = useState(null)
  const rootRef = useRef(null)
  const btnRef = useRef(null)

  const options = useMemo(() => extractOptions(children), [children])
  const currentVal = value !== undefined && value !== null ? String(value) : String(defaultValue ?? '')
  const selectedOpt = options.find((opt) => opt.value === currentVal) || options[0]
  const displayLabel = selectedOpt ? selectedOpt.label : ''

  const updatePosition = () => {
    const rect = btnRef.current?.getBoundingClientRect()
    if (!rect) return
    const menuMaxH = 240
    const spaceBelow = window.innerHeight - rect.bottom - 12
    const spaceAbove = rect.top - 12
    const openUp = spaceBelow < 180 && spaceAbove > spaceBelow
    const width = Math.min(Math.max(rect.width, 160), window.innerWidth - 24)
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12)
    setMenuStyle({
      position: 'fixed',
      left: `${left}px`,
      width: `${width}px`,
      maxHeight: `${Math.min(menuMaxH, Math.max(120, openUp ? spaceAbove : spaceBelow))}px`,
      ...(openUp
        ? { bottom: `${window.innerHeight - rect.top + 4}px` }
        : { top: `${rect.bottom + 4}px` }),
    })
  }

  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false)
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        btnRef.current?.focus()
      }
    }
    const onResize = () => setOpen(false)
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onResize)
    }
  }, [open])

  const handleSelect = (optValue) => {
    setOpen(false)
    if (onChange) {
      onChange({ target: { value: optValue, name: name || '' } })
    }
  }

  return (
    <div className="ui-select" ref={rootRef}>
      <button
        id={id}
        ref={btnRef}
        type="button"
        className={`ui-select__btn ${className}${open ? ' ui-select__btn--open' : ''}`.trim()}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-required={required || undefined}
        disabled={disabled}
        onClick={() => {
          if (!open) updatePosition()
          setOpen((v) => !v)
        }}
      >
        <span className="ui-select__text">{displayLabel}</span>
        {badges?.[selectedOpt?.value]}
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
      </button>

      {open && menuStyle && (
        <div className="ui-select__menu" role="listbox" aria-label={ariaLabel} style={menuStyle}>
          {options.map((opt, idx) => {
            const isSelected = opt.value === currentVal
            return (
              <button
                key={`${opt.value}-${idx}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                className={`ui-select__opt${isSelected ? ' ui-select__opt--active' : ''}${badges ? ' ui-select__opt--badge' : ''}`}
                onClick={() => handleSelect(opt.value)}
              >
                {badges ? <span className="ui-select__text">{opt.label}</span> : opt.label}
                {badges?.[opt.value]}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
