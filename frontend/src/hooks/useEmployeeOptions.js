import { useEffect, useState } from 'react'
import { loadEmployeeOptions } from '../api/employees.js'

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
 */
export default function useEmployeeOptions() {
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

  return { ...state, retry: () => setAttempt((n) => n + 1) }
}
