import { useState } from 'react'
import { OFFICE_PIN_PRESETS } from '../../../config/mapPresets.js'
import { useLang } from '../../../contexts/languageContextValue.js'

// ค้นหาที่อยู่ด้วย Nominatim ของ OpenStreetMap (ฟรี ไม่ต้องใช้คีย์)
// นโยบายการใช้งานจำกัด 1 ครั้งต่อวินาทีและห้ามค้นหาอัตโนมัติขณะพิมพ์ จึงค้นหาเฉพาะตอนกดปุ่ม
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search'

// รับพิกัดที่วางตรง ๆ เช่น "13.743613, 100.532953" (คัดลอกจาก Google Maps ได้)
function parseLatLng(text) {
  const match = text.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/)
  if (!match) return null
  const lat = Number(match[1])
  const lng = Number(match[2])
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  return { lat, lng }
}

/**
 * ปุ่มปักหมุดสำเร็จรูป (สำนักงาน) + ช่องค้นหาที่อยู่/วางพิกัด
 * onSelect({ lat, lng, name, address }) จะเติมพิกัดในฟอร์ม ส่วนการบันทึกใช้ปุ่มบันทึกของฟอร์มเดิม
 * actions = ปุ่มเพิ่มเติมที่วางแถวเดียวกับปุ่มปักหมุดสำเร็จรูป (เช่น ปุ่มทดสอบปักตำแหน่งมือถือ · 17 ธ.ค. 2569)
 */
export default function AddressPinSearch({ onSelect, disabled, actions }) {
  const { t, lang } = useLang()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [message, setMessage] = useState(null)

  async function handleSearch(event) {
    event.preventDefault()
    const text = query.trim()
    if (!text) return
    setMessage(null)
    setResults([])

    const coords = parseLatLng(text)
    if (coords) {
      onSelect({ ...coords, name: '', address: text })
      return
    }

    setSearching(true)
    try {
      const params = new URLSearchParams({
        q: text,
        format: 'jsonv2',
        limit: '5',
        countrycodes: 'th',
        'accept-language': lang === 'en' ? 'en' : 'th',
      })
      const response = await fetch(`${NOMINATIM_URL}?${params.toString()}`)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json()
      if (!Array.isArray(data) || data.length === 0) {
        setMessage(t('organization.addressNotFound'))
        return
      }
      if (data.length === 1) {
        pick(data[0])
      } else {
        setResults(data)
      }
    } catch {
      setMessage(t('organization.addressSearchError'))
    } finally {
      setSearching(false)
    }
  }

  function pick(item) {
    setResults([])
    onSelect({
      lat: Number(item.lat),
      lng: Number(item.lon),
      name: item.name || '',
      address: item.display_name,
    })
  }

  return (
    <div className="addr-pin">
      <div className="addr-pin__presets">
        {OFFICE_PIN_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="btn btn-primary btn-sm"
            title={preset.address}
            disabled={disabled}
            onClick={() => onSelect(preset)}
          >
            {t('organization.pinPresetBtn', { name: preset.name })}
          </button>
        ))}
        {actions}
      </div>

      <form className="addr-pin__search" onSubmit={handleSearch}>
        <input
          type="text"
          className="input-control"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('organization.addressSearchPlaceholder')}
          aria-label={t('organization.addressSearchPlaceholder')}
          disabled={disabled || searching}
        />
        <button
          type="submit"
          className="btn btn-secondary btn-sm"
          disabled={disabled || searching || !query.trim()}
        >
          {searching ? t('organization.addressSearching') : t('organization.addressSearchBtn')}
        </button>
      </form>

      {message && <div className="gmap-note">{message}</div>}

      {results.length > 0 && (
        <ul className="addr-pin__results">
          {results.map((item) => (
            <li key={item.place_id}>
              <button type="button" onClick={() => pick(item)}>
                {item.display_name}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="gmap-note">{t('organization.addressSearchHint')}</div>
    </div>
  )
}
