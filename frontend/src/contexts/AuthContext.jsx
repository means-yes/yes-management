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

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [viewMode, setViewModeState] = useState('personal')

  const refreshUser = useCallback(async () => {
    try {
      const response = await getMe()
      const nextUser = response?.data ?? response ?? null
      setUser(nextUser)
      if (!canAccessAdminView(nextUser?.role)) {
        setViewModeState('personal')
      }
      return nextUser
    } catch {
      setUser(null)
      setViewModeState('personal')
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
        setViewModeState(canAccessAdminView(nextUser?.role) ? 'admin' : 'personal')
      })
      .catch(() => {
        if (cancelled) return
        setUser(null)
        setViewModeState('personal')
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
      if (nextMode === 'admin' && !canSwitchView) {
        setViewModeState('personal')
        return
      }
      setViewModeState(nextMode === 'admin' ? 'admin' : 'personal')
    },
    [canSwitchView],
  )

  const login = useCallback(async ({ email, password, remember = false }) => {
    const response = await loginApi({ email, password, remember })
    const nextUser = response?.data ?? response ?? null
    setUser(nextUser)
    setViewModeState(canAccessAdminView(nextUser?.role) ? 'admin' : 'personal')
    return nextUser
  }, [])

  const logout = useCallback(async () => {
    try {
      await logoutApi()
    } finally {
      setUser(null)
      setViewModeState('personal')
    }
  }, [])

  const setDevRole = useCallback((nextRole) => {
    if (!isDevMockEnabled) return
    const nextUser = setMockCurrentRole(nextRole)
    setUser(nextUser)
    if (!canAccessAdminView(nextUser?.role)) {
      setViewModeState('personal')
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
