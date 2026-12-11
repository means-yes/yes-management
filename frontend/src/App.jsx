import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout, ErrorMessage } from './components/common/index.js'
import { ROLES } from './config/navigation.js'
import { AuthProvider } from './contexts/AuthContext.jsx'
import { useAuth } from './contexts/authContextValue.js'
import { LanguageProvider } from './contexts/LanguageContext.jsx'
import { useLang } from './contexts/languageContextValue.js'
import HealthCheckPage from './pages/HealthCheckPage.jsx'
import PlaceholderPage from './pages/PlaceholderPage.jsx'
import AdminAttendancePage from './pages/admin/AdminAttendancePage.jsx'
import ApprovalsPage from './pages/admin/ApprovalsPage.jsx'
import AuditLogPage from './pages/admin/AuditLogPage.jsx'
import EmployeesPage from './pages/admin/EmployeesPage.jsx'
import HolidaysPage from './pages/admin/HolidaysPage.jsx'
import OrganizationPage from './pages/admin/OrganizationPage.jsx'
import ProbationPage from './pages/admin/ProbationPage.jsx'
import SettingsPage from './pages/admin/SettingsPage.jsx'
import UsersPage from './pages/admin/UsersPage.jsx'
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage.jsx'
import LoginPage from './pages/auth/LoginPage.jsx'
import VerifyEmailPage from './pages/auth/VerifyEmailPage.jsx'
import AttendancePage from './pages/personal/AttendancePage.jsx'
import LeavePage from './pages/personal/LeavePage.jsx'
import ProfilePage from './pages/personal/ProfilePage.jsx'
import HomePage from './pages/personal/HomePage.jsx'
import DashboardPage from './pages/admin/DashboardPage.jsx'
import MyAssetsPage from './pages/personal/MyAssetsPage.jsx'
import AdminAssetsPage from './pages/admin/AdminAssetsPage.jsx'

function RequireAuth({ children }) {
  const { isAuthenticated, loading } = useAuth()
  const { t } = useLang()

  if (loading) {
    return (
      <main style={{ padding: '3rem 1rem', textAlign: 'center', color: 'var(--text-muted)' }}>
        {t('common.verifyingSession')}
      </main>
    )
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }
  return children
}

function RequireRole({ allowedRoles, children }) {
  const { role } = useAuth()
  const { t } = useLang()

  if (!role || !allowedRoles.includes(role)) {
    return (
      <ErrorMessage
        title={t('common.accessDenied')}
        error={{
          code: 'FORBIDDEN_ROLE',
          message: t('common.accessDeniedDesc'),
        }}
        showCode
      />
    )
  }
  return children
}

function HomeEntryRoute() {
  const { role, canSwitchView, viewMode } = useAuth()
  // Employee เข้าหน้าลงเวลาก่อน (จาก branch feat/i18n-th-en-switcher)
  if (role === ROLES.EMP) {
    return <Navigate to="/attendance" replace />
  }
  if (canSwitchView && viewMode === 'admin') {
    return <Navigate to="/admin/dashboard" replace />
  }
  return <HomePage />
}

const ALL_ROLES = [ROLES.EMP, ROLES.LEAD, ROLES.HR, ROLES.ADMIN, ROLES.SA]
const LEAD_UP = [ROLES.LEAD, ROLES.HR, ROLES.ADMIN, ROLES.SA]
const HR_UP = [ROLES.HR, ROLES.ADMIN, ROLES.SA]
const SA_ONLY = [ROLES.SA]

/** หน้าที่ยังไม่ได้พัฒนา · ชื่อและคำอธิบายอ่านจาก pageMeta ตามภาษาที่เลือก */
function PendingPage({ path, feature }) {
  const { t } = useLang()
  return (
    <PlaceholderPage
      title={t(`pageMeta.${path}.title`)}
      featureLabel={feature}
      description={t(`pageMeta.${path}.subtitle`)}
    />
  )
}

export default function App() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* ตรวจการเชื่อมต่อระบบหลังบ้าน */}
            <Route path="/health" element={<HealthCheckPage />} />

            {/* กลุ่มที่ 1: หน้าก่อนเข้าระบบ (Public) */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />

            {/* กลุ่มที่ 2 และ 3: หน้าหลังเข้าสู่ระบบ ภายใต้ AppLayout */}
            <Route
              element={
                <RequireAuth>
                  <AppLayout />
                </RequireAuth>
              }
            >
              {/* มุมมองส่วนตัว (ทุก Role) */}
              <Route
                path="/"
                element={
                  <RequireRole allowedRoles={ALL_ROLES}>
                    <HomeEntryRoute />
                  </RequireRole>
                }
              />
              <Route
                path="/attendance"
                element={
                  <RequireRole allowedRoles={ALL_ROLES}>
                    <AttendancePage />
                  </RequireRole>
                }
              />
              <Route
                path="/leave"
                element={
                  <RequireRole allowedRoles={ALL_ROLES}>
                    <LeavePage />
                  </RequireRole>
                }
              />
              <Route path="/leave-rules" element={<Navigate to="/leave" replace />} />
              <Route
                path="/my-assets"
                element={
                  <RequireRole allowedRoles={ALL_ROLES}>
                    <MyAssetsPage />
                  </RequireRole>
                }
              />
              <Route
                path="/profile"
                element={
                  <RequireRole allowedRoles={ALL_ROLES}>
                    <ProfilePage />
                  </RequireRole>
                }
              />

              {/* มุมมองผู้ดูแล (Lead ขึ้นไป ตามตารางสิทธิ์ ADR-0006) */}
              <Route
                path="/admin/dashboard"
                element={
                  <RequireRole allowedRoles={LEAD_UP}>
                    <DashboardPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/approvals"
                element={
                  <RequireRole allowedRoles={HR_UP}>
                    <ApprovalsPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/employees"
                element={
                  <RequireRole allowedRoles={LEAD_UP}>
                    <EmployeesPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/attendance"
                element={
                  <RequireRole allowedRoles={HR_UP}>
                    <AdminAttendancePage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/probation"
                element={
                  <RequireRole allowedRoles={HR_UP}>
                    <ProbationPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/holidays"
                element={
                  <RequireRole allowedRoles={HR_UP}>
                    <HolidaysPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/assets"
                element={
                  <RequireRole allowedRoles={HR_UP}>
                    <AdminAssetsPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/users"
                element={
                  <RequireRole allowedRoles={HR_UP}>
                    <UsersPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/reports"
                element={
                  <RequireRole allowedRoles={HR_UP}>
                    <PendingPage path="/admin/reports" feature="F13" />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/notifications"
                element={
                  <RequireRole allowedRoles={HR_UP}>
                    <PendingPage path="/admin/notifications" feature="F11" />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/organization"
                element={
                  <RequireRole allowedRoles={SA_ONLY}>
                    <OrganizationPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/settings"
                element={
                  <RequireRole allowedRoles={SA_ONLY}>
                    <SettingsPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/audit-log"
                element={
                  <RequireRole allowedRoles={SA_ONLY}>
                    <AuditLogPage />
                  </RequireRole>
                }
              />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </LanguageProvider>
  )
}
