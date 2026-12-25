import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  getMe,
  isDevMockEnabled,
  login as loginApi,
  logout as logoutApi,
  setMockCurrentRole,
} from '../api/auth.js'
import { canAccessAdminView } from '../config/navigation.js'
import { AuthContext } from './authContextValue.js'

const VIEW_MODE_STORAGE_KEY = 'yes.viewMode'

function readSavedViewMode() {
  try {
    const saved = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY)
    return saved === 'admin' || saved === 'personal' ? saved : null
  } catch {
    return null
  }
}

function writeSavedViewMode(mode) {
  try {
    if (mode === 'admin' || mode === 'personal') {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode)
    } else {
      window.localStorage.removeItem(VIEW_MODE_STORAGE_KEY)
    }
  } catch {
    // ละเว้นกรณีเบราว์เซอร์ปิด localStorage (เช่น โหมดส่วนตัวบางแบบ)
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [viewMode, setViewModeState] = useState(() => readSavedViewMode() || 'personal')

  const refreshUser = useCallback(async () => {
    try {
      const response = await getMe()
      const nextUser = response?.data ?? response ?? null
      setUser(nextUser)
      if (!canAccessAdminView(nextUser?.role)) {
        setViewModeState('personal')
        writeSavedViewMode('personal')
      }
      return nextUser
    } catch {
      setUser(null)
      setViewModeState('personal')
      writeSavedViewMode(null)
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    getMe()
      .then((response) => {
        if (cancelled) return
        const nextUser = response?.data ?? response ?? null
        setUser(nextUser)
        if (!canAccessAdminView(nextUser?.role)) {
          setViewModeState('personal')
          writeSavedViewMode('personal')
          return
        }
        const saved = readSavedViewMode()
        const nextMode = saved ?? 'admin'
        setViewModeState(nextMode)
        writeSavedViewMode(nextMode)
      })
      .catch(() => {
        if (cancelled) return
        setUser(null)
        setViewModeState('personal')
        writeSavedViewMode(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  const role = user?.role ?? null
  const canSwitchView = canAccessAdminView(role)

  const setViewMode = useCallback(
    (nextMode) => {
      const resolved = nextMode === 'admin' && canSwitchView ? 'admin' : 'personal'
      setViewModeState(resolved)
      writeSavedViewMode(resolved)
    },
    [canSwitchView],
  )

  const login = useCallback(async ({ email, password, remember = false }) => {
    const response = await loginApi({ email, password, remember })
    const nextUser = response?.data ?? response ?? null
    const nextMode = canAccessAdminView(nextUser?.role) ? 'admin' : 'personal'
    setUser(nextUser)
    setViewModeState(nextMode)
    writeSavedViewMode(nextMode)
    return nextUser
  }, [])

  const logout = useCallback(async () => {
    try {
      await logoutApi()
    } finally {
      setUser(null)
      setViewModeState('personal')
      writeSavedViewMode(null)
    }
  }, [])

  const setDevRole = useCallback((nextRole) => {
    if (!isDevMockEnabled) return
    const nextUser = setMockCurrentRole(nextRole)
    setUser(nextUser)
    if (!canAccessAdminView(nextUser?.role)) {
      setViewModeState('personal')
      writeSavedViewMode('personal')
    }
  }, [])

  const value = useMemo(
    () => ({
      user,
      role,
      loading,
      isAuthenticated: Boolean(user),
      viewMode: canSwitchView ? viewMode : 'personal',
      canSwitchView,
      isDevMode: isDevMockEnabled,
      devRole: role,
      login,
      logout,
      refreshUser,
      setUser,
      setViewMode,
      setDevRole,
    }),
    [user, role, loading, canSwitchView, viewMode, login, logout, refreshUser, setViewMode, setDevRole],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
