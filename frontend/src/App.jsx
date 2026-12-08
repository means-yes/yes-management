import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout, ErrorMessage } from './components/common/index.js'
import { ROLES } from './config/navigation.js'
import { AuthProvider } from './contexts/AuthContext.jsx'
import { useAuth } from './contexts/authContextValue.js'
import HealthCheckPage from './pages/HealthCheckPage.jsx'
import PlaceholderPage from './pages/PlaceholderPage.jsx'
import OrganizationPage from './pages/admin/OrganizationPage.jsx'
import UsersPage from './pages/admin/UsersPage.jsx'
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage.jsx'
import LoginPage from './pages/auth/LoginPage.jsx'
import VerifyEmailPage from './pages/auth/VerifyEmailPage.jsx'
import ProfilePage from './pages/personal/ProfilePage.jsx'

function RequireAuth({ children }) {
  const { isAuthenticated, loading } = useAuth()
  if (loading) {
    return (
      <main style={{ padding: '3rem 1rem', textAlign: 'center', color: 'var(--text-muted)' }}>
        กำลังตรวจสอบสิทธิ์การเข้าใช้งาน...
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
  if (!role || !allowedRoles.includes(role)) {
    return (
      <ErrorMessage
        title="ไม่มีสิทธิ์เข้าถึงหน้านี้"
        error={{
          code: 'FORBIDDEN_ROLE',
          message: 'บัญชีของท่านไม่มีสิทธิ์เข้าถึงหน้านี้ กรุณาติดต่อผู้ดูแลระบบหากต้องการขอสิทธิ์เพิ่มเติม',
        }}
        showCode
      />
    )
  }
  return children
}

function HomeEntryRoute() {
  const { canSwitchView, viewMode } = useAuth()
  if (canSwitchView && viewMode === 'admin') {
    return <Navigate to="/admin/dashboard" replace />
  }
  return (
    <PlaceholderPage
      title="หน้าแรก"
      featureLabel="F4 / F6 / F12"
      description="แสดงปุ่ม Check-in / Check-out, ตารางโควตาวันลาของตนเอง และภาพรวมบริษัทหรือทีม"
    />
  )
}

const ALL_ROLES = [ROLES.EMP, ROLES.LEAD, ROLES.HR, ROLES.ADMIN, ROLES.SA]
const LEAD_UP = [ROLES.LEAD, ROLES.HR, ROLES.ADMIN, ROLES.SA]
const HR_UP = [ROLES.HR, ROLES.ADMIN, ROLES.SA]
const SA_ONLY = [ROLES.SA]

export default function App() {
  return (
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
                  <PlaceholderPage
                    title="ลงเวลาและประวัติ"
                    featureLabel="F4 ลงเวลาและแก้เวลา"
                    description="ลงเวลาเข้า-ออกงาน ดูประวัติการลงเวลา และยื่นคำขอแก้ไขเวลา"
                  />
                </RequireRole>
              }
            />
            <Route
              path="/leave"
              element={
                <RequireRole allowedRoles={ALL_ROLES}>
                  <PlaceholderPage
                    title="ใบลา"
                    featureLabel="F5 การลา"
                    description="ยื่นใบลา แนบใบรับรองแพทย์ แก้ไขเหตุผล และติดตามสถานะคำขอ"
                  />
                </RequireRole>
              }
            />
            <Route
              path="/leave-rules"
              element={
                <RequireRole allowedRoles={ALL_ROLES}>
                  <PlaceholderPage
                    title="กติกาวันลา"
                    featureLabel="F6 โควตาวันลา / F9 วันหยุด"
                    description="แสดงกติกาการลาแต่ละประเภทจากระบบและปฏิทินวันหยุดประจำปี"
                  />
                </RequireRole>
              }
            />
            <Route
              path="/my-assets"
              element={
                <RequireRole allowedRoles={ALL_ROLES}>
                  <PlaceholderPage
                    title="ทรัพย์สินของฉัน"
                    featureLabel="F10 ทรัพย์สิน"
                    description="ตรวจสอบรายการทรัพย์สินที่ถือครอง ยื่นขอยืม/คืน/เปลี่ยน และสแกน QR"
                  />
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
                  <PlaceholderPage
                    title="Dashboard"
                    featureLabel="F12 Dashboard"
                    description="ภาพรวมสถานะวันนี้ สถิติย้อนหลัง ภาพรวมบุคลากร และตารางโควตาวันลา"
                  />
                </RequireRole>
              }
            />
            <Route
              path="/admin/approvals"
              element={
                <RequireRole allowedRoles={HR_UP}>
                  <PlaceholderPage
                    title="รออนุมัติ"
                    featureLabel="F7 การอนุมัติ"
                    description="กล่องคำขอรออนุมัติ อนุมัติ/ปฏิเสธ/ขอเหตุผลเพิ่ม และสถานะการออกรายงาน"
                  />
                </RequireRole>
              }
            />
            <Route
              path="/admin/employees"
              element={
                <RequireRole allowedRoles={LEAD_UP}>
                  <PlaceholderPage
                    title="รายชื่อและเพิ่มพนักงาน"
                    featureLabel="F3 ข้อมูลพนักงาน"
                    description="รายชื่อพนักงาน ฟอร์มเพิ่มพนักงาน 3 ขั้น และรายละเอียดพนักงาน"
                  />
                </RequireRole>
              }
            />
            <Route
              path="/admin/attendance"
              element={
                <RequireRole allowedRoles={HR_UP}>
                  <PlaceholderPage
                    title="การลงเวลาของพนักงาน"
                    featureLabel="F4 ลงเวลาและแก้เวลา"
                    description="ตรวจสอบการลงเวลาของพนักงานและพิจารณายกเว้นการสายกรณีเหตุสุดวิสัย"
                  />
                </RequireRole>
              }
            />
            <Route
              path="/admin/probation"
              element={
                <RequireRole allowedRoles={HR_UP}>
                  <PlaceholderPage
                    title="ทดลองงาน"
                    featureLabel="F8 ทดลองงาน"
                    description="ติดตามรอบทดลองงานและบันทึกผลการประเมินผ่านหรือไม่ผ่าน"
                  />
                </RequireRole>
              }
            />
            <Route
              path="/admin/holidays"
              element={
                <RequireRole allowedRoles={HR_UP}>
                  <PlaceholderPage
                    title="ปฏิทินวันหยุด"
                    featureLabel="F9 วันหยุดและปฏิทิน"
                    description="จัดการปฏิทินวันหยุด เตรียม template ปีถัดไป และนำเข้าไฟล์ Excel"
                  />
                </RequireRole>
              }
            />
            <Route
              path="/admin/assets"
              element={
                <RequireRole allowedRoles={HR_UP}>
                  <PlaceholderPage
                    title="ทรัพย์สิน"
                    featureLabel="F10 ทรัพย์สิน"
                    description="ภาพรวมทรัพย์สิน ทะเบียนทรัพย์สิน เพิ่มรายการ สแกน QR และคำขอทั้งหมด"
                  />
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
                  <PlaceholderPage
                    title="รายงานรายเดือน"
                    featureLabel="F13 รายงาน"
                    description="จัดการ template รายงาน ตรวจสอบสถานะการออกรายงาน และส่งออกไฟล์ Excel"
                  />
                </RequireRole>
              }
            />
            <Route
              path="/admin/notifications"
              element={
                <RequireRole allowedRoles={HR_UP}>
                  <PlaceholderPage
                    title="การแจ้งเตือน"
                    featureLabel="F11 การแจ้งเตือน"
                    description="ประวัติการแจ้งเตือนและตั้งค่ากติกาการแจ้งเตือนของระบบ"
                  />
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
                  <PlaceholderPage
                    title="ตั้งค่าระบบ"
                    featureLabel="F14 ตั้งค่าระบบ"
                    description="จัดการกติกาทั้งบริษัทและประเภทการลา"
                  />
                </RequireRole>
              }
            />
            <Route
              path="/admin/audit-log"
              element={
                <RequireRole allowedRoles={SA_ONLY}>
                  <PlaceholderPage
                    title="ประวัติระบบ (Audit)"
                    featureLabel="F14 ประวัติระบบ"
                    description="ตรวจสอบประวัติการแก้ไขข้อมูลสำคัญและการเปลี่ยนแปลงสิทธิ์ย้อนหลัง"
                  />
                </RequireRole>
              }
            />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
