import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, ApiError } from '../api/client.js'
import { AuthContext } from './authContext.js'
import { canUseAdminView } from './roles.js'

const VIEW_KEY = 'yes.view'

// เก็บผู้ใช้ที่เข้าสู่ระบบอยู่และมุมมองปัจจุบัน (ส่วนตัว / ผู้ดูแล)
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [view, setViewState] = useState(() => localStorage.getItem(VIEW_KEY) || 'personal')

  const refresh = useCallback(async () => {
    try {
      const response = await api.get('/v1/auth/me')
      setUser(response.data)
      return response.data
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setUser(null)
        return null
      }
      throw error
    } finally {
      setLoading(false)
    }
  }, [])

  // ตรวจตอนเปิดแอปว่ามี session ค้างอยู่หรือไม่ (401 = ยังไม่เข้าสู่ระบบ)
  useEffect(() => {
    api
      .get('/v1/auth/me')
      .then((response) => setUser(response.data))
      .catch(() => setUser(null))
      .finally(() => setLoading(false))
  }, [])

  const login = useCallback(async (credentials) => {
    const response = await api.post('/v1/auth/login', credentials)
    setUser(response.data)
    return response.data
  }, [])

  const logout = useCallback(async () => {
    try {
      await api.post('/v1/auth/logout')
    } finally {
      setUser(null)
    }
  }, [])

  const setView = useCallback((next) => {
    localStorage.setItem(VIEW_KEY, next)
    setViewState(next)
  }, [])

  // ผู้ใช้ที่ไม่มีหน้าในมุมมองผู้ดูแลต้องอยู่มุมมองส่วนตัวเสมอ
  const effectiveView = view === 'admin' && canUseAdminView(user) ? 'admin' : 'personal'

  const value = useMemo(
    () => ({ user, loading, login, logout, refresh, view: effectiveView, setView }),
    [user, loading, login, logout, refresh, effectiveView, setView],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
