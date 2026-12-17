import { useLang } from '../../../contexts/languageContextValue.js'
import { SelectDropdown } from '../../../components/common/index.js'

/**
 * แถบตัวกรองของแท็บทีมและแท็บตำแหน่ง (17 ธ.ค. 2569) · วางในแถวเดียวกับปุ่มเพิ่มของแท็บ
 * selects: [{ field, label, options: [[value, label], ...] }] · ช่องเลือกตั้งชื่อตามหัวข้อ (aria-label คงที่)
 * ค่าตัวกรองเก็บที่ OrganizationPage เพื่อให้จำนวนบนแท็บและ KPI ตรงกับรายการที่กรอง
 */
export default function TabFilterBar({ filter, searchPlaceholder, selects, isFiltered, onChange, onClear }) {
  const { t } = useLang()

  return (
    <div className="org-filter-bar" role="search" aria-label={t('organization.filterAria')}>
      <input
        type="search"
        className="input-control org-filter-bar__search"
        aria-label={searchPlaceholder}
        placeholder={searchPlaceholder}
        value={filter.q}
        onChange={(e) => onChange('q', e.target.value)}
      />
      {selects.map(({ field, label, options }) => (
        <SelectDropdown
          key={field}
          className="filter-select"
          aria-label={label}
          value={filter[field]}
          onChange={(e) => onChange(field, e.target.value)}
        >
          {options.map(([value, optionLabel]) => (
            <option key={value} value={value}>
              {optionLabel}
            </option>
          ))}
        </SelectDropdown>
      ))}
      {isFiltered && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClear}>
          {t('organization.clearFilters')}
        </button>
      )}
    </div>
  )
}
