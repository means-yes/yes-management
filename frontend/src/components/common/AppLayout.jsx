import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/useAuth.js'
import { canUseAdminView, menuFor } from '../../auth/roles.js'

// โครงหน้าหลักหลังเข้าสู่ระบบ (ADR-0005): แถบด้านบนมีตัวสลับมุมมองและปุ่มออกจากระบบ เมนูไฮไลต์หน้าปัจจุบัน
export default function AppLayout() {
  const { user, logout, view, setView } = useAuth()
  const navigate = useNavigate()
  const menu = menuFor(user, view)

  function switchView(next) {
    setView(next)
    navigate(menuFor(user, next)[0]?.to ?? '/')
  }

  async function handleLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">Yes Web Management</span>
        {canUseAdminView(user) && (
          <div className="view-switch" role="group" aria-label="สลับมุมมอง">
            <button type="button" aria-pressed={view === 'personal'} onClick={() => switchView('personal')}>
              มุมมองส่วนตัว
            </button>
            <button type="button" aria-pressed={view === 'admin'} onClick={() => switchView('admin')}>
              มุมมองผู้ดูแล
            </button>
          </div>
        )}
        <span className="topbar-user">
          {user.email} · {user.role?.name}
        </span>
        <button type="button" className="button secondary" onClick={handleLogout}>
          ออกจากระบบ
        </button>
      </header>
      <div className="app-body">
        <nav className="sidebar" aria-label="เมนูหลัก">
          {menu.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
