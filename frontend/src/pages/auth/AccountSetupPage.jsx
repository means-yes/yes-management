import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../../api/client.js'
import ErrorMessage from '../../components/common/ErrorMessage.jsx'
import FormField from '../../components/common/FormField.jsx'
import { PASSWORD_HINT } from '../../components/common/passwordRules.js'
import AuthCard from './AuthCard.jsx'

// เปิดจากลิงก์ในอีเมลของพนักงานใหม่: /account/setup?user=...&hash=...&expires=...&signature=...
export default function AccountSetupPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [form, setForm] = useState({ password: '', password_confirmation: '' })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const link = {
    user: Number(params.get('user')),
    hash: params.get('hash'),
    expires: Number(params.get('expires')),
    signature: params.get('signature'),
  }
  const complete = link.user && link.hash && link.expires && link.signature

  async function handleSubmit(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const response = await api.post('/v1/auth/setup-password', { ...link, ...form })
      navigate('/login', { replace: true, state: { message: response.message } })
    } catch (apiError) {
      setError(apiError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthCard title="ยืนยันอีเมลและตั้งรหัสผ่าน">
      {!complete ? (
        <p className="notice error">ลิงก์ไม่ครบถ้วน กรุณาเปิดลิงก์จากอีเมลอีกครั้ง หรือติดต่อฝ่ายบุคคลเพื่อขอลิงก์ใหม่</p>
      ) : (
        <>
          <p>ตั้งรหัสผ่านเพื่อเริ่มใช้งาน ลิงก์นี้ใช้ได้ครั้งเดียว</p>
          <form onSubmit={handleSubmit} noValidate>
            <ErrorMessage error={error} />
            <FormField
              label="รหัสผ่าน"
              name="password"
              type="password"
              autoComplete="new-password"
              hint={PASSWORD_HINT}
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
              errors={error?.errors}
              required
            />
            <FormField
              label="ยืนยันรหัสผ่าน"
              name="password_confirmation"
              type="password"
              autoComplete="new-password"
              value={form.password_confirmation}
              onChange={(event) => setForm({ ...form, password_confirmation: event.target.value })}
              required
            />
            <button type="submit" className="button block" disabled={busy}>
              {busy ? 'กำลังบันทึก' : 'ตั้งรหัสผ่าน'}
            </button>
          </form>
        </>
      )}
    </AuthCard>
  )
}
