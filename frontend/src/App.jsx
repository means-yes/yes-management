import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './auth/AuthContext.jsx'
import { GuestOnly, RequireAuth, RequireRole } from './auth/guards.jsx'
import { ACCOUNT_MANAGERS } from './auth/roles.js'
import AppLayout from './components/common/AppLayout.jsx'
import AccountsPage from './pages/accounts/AccountsPage.jsx'
import RolesPage from './pages/accounts/RolesPage.jsx'
import AccountSetupPage from './pages/auth/AccountSetupPage.jsx'
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage.jsx'
import LoginPage from './pages/auth/LoginPage.jsx'
import ResetPasswordPage from './pages/auth/ResetPasswordPage.jsx'
import HomePage from './pages/home/HomePage.jsx'
import MyProfilePage from './pages/profile/MyProfilePage.jsx'

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          {/* หน้าก่อนเข้าสู่ระบบ */}
          <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
          <Route path="/forgot-password" element={<GuestOnly><ForgotPasswordPage /></GuestOnly>} />
          {/* ลิงก์จากอีเมลเปิดได้แม้มีคนเข้าสู่ระบบค้างอยู่ในเครื่อง */}
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/account/setup" element={<AccountSetupPage />} />

          {/* หน้าหลังเข้าสู่ระบบ */}
          <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
            <Route index element={<HomePage />} />
            <Route path="me" element={<MyProfilePage />} />
            <Route
              path="admin/accounts"
              element={<RequireRole roles={ACCOUNT_MANAGERS}><AccountsPage /></RequireRole>}
            />
            <Route
              path="admin/roles"
              element={<RequireRole roles={ACCOUNT_MANAGERS}><RolesPage /></RequireRole>}
            />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
