// แสดงข้อความจาก ApiError (message ภาษาไทยจาก Backend ตาม ADR-0004) หรือข้อความสำเร็จ
export default function ErrorMessage({ error, success }) {
  if (success) {
    return (
      <p className="notice success" role="status">
        {success}
      </p>
    )
  }
  if (!error) return null
  return (
    <p className="notice error" role="alert">
      {error.message || 'ระบบไม่สามารถดำเนินการได้ กรุณาลองใหม่อีกครั้ง'}
    </p>
  )
}
