import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AppLayout, ErrorMessage } from './components/common/index.js'
import { ROLES } from './config/navigation.js'
import { AuthProvider } from './contexts/AuthContext.jsx'
import { useAuth } from './contexts/authContextValue.js'
import { AvatarProvider } from './contexts/AvatarContext.jsx'
import { LanguageProvider } from './contexts/LanguageContext.jsx'
import { useLang } from './contexts/languageContextValue.js'
import { ThemeProvider } from './contexts/ThemeContext.jsx'
// แยกไฟล์ทุกหน้า (code splitting) โหลดเมื่อเปิดหน้านั้นครั้งแรก ผู้ใช้จึงไม่ต้องโหลดโค้ดของทุกหน้าตั้งแต่เข้าเว็บ
const LoginPage = lazy(() => import('./pages/auth/LoginPage.jsx'))
const HealthCheckPage = lazy(() => import('./pages/HealthCheckPage.jsx'))
const AdminAttendancePage = lazy(() => import('./pages/admin/AdminAttendancePage.jsx'))
const ApprovalsPage = lazy(() => import('./pages/admin/ApprovalsPage.jsx'))
const AuditLogPage = lazy(() => import('./pages/admin/AuditLogPage.jsx'))
const EmployeesPage = lazy(() => import('./pages/admin/EmployeesPage.jsx'))
const HolidaysPage = lazy(() => import('./pages/admin/HolidaysPage.jsx'))
const NotificationsPage = lazy(() => import('./pages/admin/NotificationsPage.jsx'))
const OrganizationPage = lazy(() => import('./pages/admin/OrganizationPage.jsx'))
const ProbationPage = lazy(() => import('./pages/admin/ProbationPage.jsx'))
const ReportsPage = lazy(() => import('./pages/admin/ReportsPage.jsx'))
const SettingsPage = lazy(() => import('./pages/admin/SettingsPage.jsx'))
const UsersPage = lazy(() => import('./pages/admin/UsersPage.jsx'))
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage.jsx'))
const VerifyEmailPage = lazy(() => import('./pages/auth/VerifyEmailPage.jsx'))
const AttendancePage = lazy(() => import('./pages/personal/AttendancePage.jsx'))
const LeavePage = lazy(() => import('./pages/personal/LeavePage.jsx'))
const ProfilePage = lazy(() => import('./pages/personal/ProfilePage.jsx'))
const HomePage = lazy(() => import('./pages/personal/HomePage.jsx'))
const DashboardPage = lazy(() => import('./pages/admin/DashboardPage.jsx'))
const MyAssetsPage = lazy(() => import('./pages/personal/MyAssetsPage.jsx'))
const OrgChartPage = lazy(() => import('./pages/personal/OrgChartPage.jsx'))
const FeedbackPage = lazy(() => import('./pages/personal/FeedbackPage.jsx'))
const PatchNotesPage = lazy(() => import('./pages/personal/PatchNotesPage.jsx'))
const UserGuidePage = lazy(() => import('./pages/personal/UserGuidePage.jsx'))
const AdminAssetsPage = lazy(() => import('./pages/admin/AdminAssetsPage.jsx'))
const NotFoundPage = lazy(() => import('./pages/NotFoundPage.jsx'))

/** ข้อความระหว่างโหลดไฟล์ของหน้า (แสดงในพื้นที่เนื้อหา เมนูและแถบด้านบนยังอยู่) */
function PageLoading() {
  const { t } = useLang()
  return (
    <div role="status" style={{ padding: '3rem 1rem', textAlign: 'center', color: 'var(--text-muted)' }}>
      {t('common.loading')}
    </div>
  )
}

/** หน้าก่อนเข้าระบบที่แยกไฟล์ */
function Lazy({ children }) {
  return <Suspense fallback={<PageLoading />}>{children}</Suspense>
}

// เคยเข้าสู่ระบบแล้วตั้งแต่โหลดเว็บครั้งนี้หรือไม่ เก็บนอกคอมโพเนนต์เพราะ RequireAuth ถูกถอดเมื่อไปหน้า login
// (ออกจากระบบแล้วกดย้อนกลับ ต้องไม่จำหน้าของคนก่อนให้คนถัดไปในเครื่องเดียวกัน)
let signedInSinceLoad = false

function RequireAuth({ children }) {
  const { isAuthenticated, loading } = useAuth()
  const { t } = useLang()
  const { pathname, search, hash } = useLocation()

  useEffect(() => {
    if (isAuthenticated) signedInSinceLoad = true
  }, [isAuthenticated])

  if (loading) {
    return (
      <main style={{ padding: '3rem 1rem', textAlign: 'center', color: 'var(--text-muted)' }}>
        {t('common.verifyingSession')}
      </main>
    )
  }
  if (!isAuthenticated) {
    // จำหน้าที่เปิดจากลิงก์ (เช่น QR ทรัพย์สิน) ไว้พากลับหลังเข้าสู่ระบบ
    const remembers = !signedInSinceLoad && pathname !== '/'
    return (
      <Navigate to="/login" replace state={remembers ? { from: `${pathname}${search}${hash}` } : undefined} />
    )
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
  // Suspense อยู่ใน AppLayout จึงแสดงข้อความโหลดเฉพาะพื้นที่เนื้อหา
  return <Suspense fallback={<PageLoading />}>{children}</Suspense>
}

function HomeEntryRoute() {
  const { role, canSwitchView, viewMode } = useAuth()
  // โหมดผู้ดูแลไปหน้า Dashboard ก่อนเสมอ
  if (canSwitchView && viewMode === 'admin') {
    return <Navigate to="/admin/dashboard" replace />
  }
  // Employee/Intern และ Lead/HR ในมุมมองส่วนตัว เข้าหน้าเช็คอินก่อนเสมอ
  if (role === ROLES.EMP || role === ROLES.INTERN || role === ROLES.LEAD || role === ROLES.HR) {
    return <Navigate to="/attendance" replace />
  }
  return <HomePage />
}

const ALL_ROLES = [ROLES.INTERN, ROLES.EMP, ROLES.LEAD, ROLES.HR, ROLES.ADMIN, ROLES.SA]
const LEAD_UP = [ROLES.LEAD, ROLES.HR, ROLES.ADMIN, ROLES.SA]
const HR_UP = [ROLES.HR, ROLES.ADMIN, ROLES.SA]
const ADMIN_UP = [ROLES.ADMIN, ROLES.SA]
const SA_ONLY = [ROLES.SA]

export default function App() {
  return (
    <ThemeProvider>
      <LanguageProvider>
      <AuthProvider>
      <AvatarProvider>
        <BrowserRouter>
          <Routes>
            {/* ตรวจการเชื่อมต่อระบบหลังบ้าน */}
            <Route path="/health" element={<Lazy><HealthCheckPage /></Lazy>} />

            {/* กลุ่มที่ 1: หน้าก่อนเข้าระบบ (Public) */}
            <Route path="/login" element={<Lazy><LoginPage /></Lazy>} />
            <Route path="/forgot-password" element={<Lazy><ForgotPasswordPage /></Lazy>} />
            <Route path="/verify-email" element={<Lazy><VerifyEmailPage /></Lazy>} />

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
                path="/feedback"
                element={
                  <RequireRole allowedRoles={ALL_ROLES}>
                    <FeedbackPage />
                  </RequireRole>
                }
              />
              <Route
                path="/patch-notes"
                element={
                  <RequireRole allowedRoles={ALL_ROLES}>
                    {/* key แยกมุมมอง: สลับส่วนตัว ↔ ผู้ดูแลแล้วสร้างหน้าใหม่ การแบ่งหน้าและการทำเครื่องหมายอ่านเริ่มใหม่ */}
                    <PatchNotesPage key="personal" />
                  </RequireRole>
                }
              />
              <Route
                path="/guide"
                element={
                  <RequireRole allowedRoles={ALL_ROLES}>
                    <UserGuidePage />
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
                  // Lead เปิดได้เฉพาะใบลานักศึกษาฝึกงานในทีมที่ตนเป็นหัวหน้า (21 ธ.ค. 2569 · Backend จำกัดข้อมูล)
                  <RequireRole allowedRoles={LEAD_UP}>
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
                    <ReportsPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/notifications"
                element={
                  <RequireRole allowedRoles={HR_UP}>
                    <NotificationsPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/feedback"
                element={
                  <RequireRole allowedRoles={HR_UP}>
                    <FeedbackPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/patch-notes"
                element={
                  <RequireRole allowedRoles={HR_UP}>
                    <PatchNotesPage key="admin" />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/organization"
                element={
                  <RequireRole allowedRoles={ADMIN_UP}>
                    <OrganizationPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/org-chart"
                element={
                  <RequireRole allowedRoles={LEAD_UP}>
                    <OrgChartPage />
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

            <Route path="*" element={<Lazy><NotFoundPage /></Lazy>} />
          </Routes>
        </BrowserRouter>
      </AvatarProvider>
      </AuthProvider>
    </LanguageProvider>
    </ThemeProvider>
  )
}
