import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './useAuth.js'
import { hasRole } from './roles.js'

function FullPageMessage({ children }) {
  return <p className="page-message">{children}</p>
}

// หน้าที่ต้องเข้าสู่ระบบก่อน
export function RequireAuth({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) return <FullPageMessage>กำลังโหลด</FullPageMessage>
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return children
}

// หน้าที่ใช้ได้เฉพาะบาง role (ซ่อนจากหน้าจอเท่านั้น Backend ตรวจสิทธิ์ซ้ำทุกครั้ง)
export function RequireRole({ roles, children }) {
  const { user } = useAuth()
  if (!hasRole(user, ...roles)) {
    return <FullPageMessage>ท่านไม่มีสิทธิ์เข้าหน้านี้</FullPageMessage>
  }
  return children
}

// หน้าสำหรับผู้ที่ยังไม่เข้าสู่ระบบ เช่น หน้าเข้าสู่ระบบ
export function GuestOnly({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <FullPageMessage>กำลังโหลด</FullPageMessage>
  if (user) return <Navigate to="/" replace />
  return children
}
