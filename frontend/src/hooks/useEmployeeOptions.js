import { useEffect, useMemo, useState } from 'react'
import { loadEmployeeOptions } from '../api/employees.js'
import { useLang } from '../contexts/languageContextValue.js'

const EMPTY = {
  nationality_types: [],
  title_prefixes: [],
  genders: [],
  job_levels: [],
  employee_types: [],
  employment_types: [],
  manpower_types: [],
  end_reasons: [],
  work_places: [],
}

/**
 * ตัวเลือกของฟอร์มพนักงานจาก Backend (GET /v1/employees/options) · โหลดครั้งเดียวต่อการเปิดแอป
 * ระหว่างโหลดคืนรายการว่าง (loading = true) · โหลดไม่สำเร็จคืน error ให้หน้าจอแสดงและลองใหม่ได้
 * แต่ละตัวเลือกมี text = ชื่อตามภาษาที่เลือก (i18n employeeOptions.<ชุด>.<value>) ส่วน label คงเป็นชื่อจาก Backend
 * เพราะฟอร์มบางช่องยังใช้ label เป็นค่าแล้วแปลงเป็นรหัสตอนส่ง (codeOf ใน api/employees.js)
 */
export default function useEmployeeOptions() {
  const { t } = useLang()
  const [state, setState] = useState({ options: EMPTY, loading: true, error: null })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    loadEmployeeOptions()
      .then((options) => {
        if (!cancelled) setState({ options: { ...EMPTY, ...options }, loading: false, error: null })
      })
      .catch((error) => {
        if (!cancelled) setState({ options: EMPTY, loading: false, error })
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  const options = useMemo(() => {
    const translated = {}
    for (const [list, items] of Object.entries(state.options)) {
      translated[list] = (items || []).map((item) => {
        const key = `employeeOptions.${list}.${item.value}`
        const text = t(key)
        return { ...item, text: text === key ? item.label : text }
      })
    }
    return translated
  }, [state.options, t])

  return { ...state, options, retry: () => setAttempt((n) => n + 1) }
}
