import { useState } from 'react'
import { changePassword } from '../../api/auth.js'
import { ErrorMessage, FormField } from '../../components/common/index.js'
import { useAuth } from '../../contexts/authContextValue.js'
import '../admin/users.css'

/**
 * ส่วนเปลี่ยนรหัสผ่านตนเองในหน้า ข้อมูลของฉัน (อิงจาก profile.html)
 */
export default function ChangePasswordSection() {
  const { user } = useAuth()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const [successMessage, setSuccessMessage] = useState('')

  const fieldErrors = error?.errors || {}

  const passMinLength = newPassword.length >= 8
  const passAlphanumeric = /[A-Za-z]/.test(newPassword) && /\d/.test(newPassword)
  const passNotEmail =
    Boolean(newPassword) &&
    (!user?.email || newPassword.toLowerCase() !== user.email.toLowerCase())
  const passMatches = Boolean(newPassword) && newPassword === confirmPassword

  async function handleSubmit(event) {
    event.preventDefault()
    setError(null)
    setSuccessMessage('')
    setSubmitting(true)
    try {
      const response = await changePassword({
        current_password: currentPassword,
        password: newPassword,
        password_confirmation: confirmPassword,
      })
      setSuccessMessage(
        response?.message ||
          'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว ระบบจะออกจากระบบอุปกรณ์อื่นและส่งอีเมลแจ้งเตือนให้ท่าน',
      )
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="sub-card" aria-labelledby="change-password-heading">
      <div>
        <h3 id="change-password-heading" className="h3">
          เปลี่ยนรหัสผ่าน (Change Password)
        </h3>
        <div className="mut">
          เมื่อเปลี่ยนรหัสผ่านสำเร็จ ระบบจะออกจากระบบทุกอุปกรณ์และส่งอีเมลแจ้งเตือนไปยังอีเมลบริษัทของท่าน
        </div>
      </div>

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      {successMessage && (
        <div className="notice-banner--success" role="status">
          <span>{successMessage}</span>
        </div>
      )}

      <form className="form-narrow" onSubmit={handleSubmit} noValidate>
        <FormField
          label="รหัสผ่านเดิม"
          htmlFor="current-password"
          required
          error={fieldErrors.current_password}
        >
          <input
            id="current-password"
            type="password"
            autoComplete="current-password"
            className="input-control"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            disabled={submitting}
            aria-invalid={Boolean(fieldErrors.current_password)}
          />
        </FormField>

        <FormField
          label="รหัสผ่านใหม่"
          htmlFor="new-password"
          required
          error={fieldErrors.password}
        >
          <input
            id="new-password"
            type="password"
            autoComplete="new-password"
            className="input-control"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            disabled={submitting}
            aria-invalid={Boolean(fieldErrors.password)}
          />
        </FormField>

        <FormField
          label="ยืนยันรหัสผ่านใหม่"
          htmlFor="confirm-new-password"
          required
          error={fieldErrors.password_confirmation}
        >
          <input
            id="confirm-new-password"
            type="password"
            autoComplete="new-password"
            className="input-control"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            disabled={submitting}
            aria-invalid={Boolean(fieldErrors.password_confirmation)}
          />
        </FormField>

        <div className="pw-rules" aria-label="เกณฑ์ความปลอดภัยรหัสผ่าน">
          <div className={passMinLength ? 'pw-rule--pass' : ''}>
            {passMinLength ? '✓' : '•'} ความยาวอย่างน้อย 8 ตัวอักษร
          </div>
          <div className={passAlphanumeric ? 'pw-rule--pass' : ''}>
            {passAlphanumeric ? '✓' : '•'} ประกอบด้วยตัวอักษรภาษาอังกฤษและตัวเลข
          </div>
          <div className={passNotEmail ? 'pw-rule--pass' : ''}>
            {passNotEmail ? '✓' : '•'} ต้องไม่ตรงกับอีเมลผู้ใช้งาน
          </div>
          <div className={passMatches ? 'pw-rule--pass' : ''}>
            {passMatches ? '✓' : '•'} ยืนยันรหัสผ่านใหม่ตรงกัน
          </div>
        </div>

        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่านใหม่'}
        </button>
      </form>
    </div>
  )
}
