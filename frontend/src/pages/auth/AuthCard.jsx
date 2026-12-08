// กรอบของหน้าก่อนเข้าสู่ระบบ (เข้าสู่ระบบ ลืมรหัสผ่าน ตั้งรหัสผ่าน)
export default function AuthCard({ title, children }) {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <p className="brand">Yes Web Management</p>
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  )
}
