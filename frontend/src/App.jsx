import { useEffect, useState } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { api } from './api/client.js'

// หน้าเริ่มต้นชั่วคราว ใช้ตรวจว่า React ต่อกับ Laravel API ได้
// หน้าจริงของแต่ละ Feature ให้เพิ่มที่ src/pages/ และใช้คอมโพเนนต์กลางจาก src/components/common/ (ADR-0005)
function ConnectionCheck() {
  const [status, setStatus] = useState({ state: 'loading' })

  useEffect(() => {
    api
      .get('/v1/health')
      .then((data) => setStatus({ state: 'ok', data }))
      .catch((error) => setStatus({ state: 'error', message: error.message }))
  }, [])

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: '2rem', maxWidth: 640 }}>
      <h1>Yes Web Management</h1>
      {status.state === 'loading' && <p>กำลังตรวจสอบการเชื่อมต่อกับระบบหลังบ้าน</p>}
      {status.state === 'ok' && (
        <p>
          เชื่อมต่อกับระบบหลังบ้านสำเร็จ เวลาของระบบ {status.data.time} ({status.data.timezone})
        </p>
      )}
      {status.state === 'error' && (
        <p role="alert">ไม่สามารถเชื่อมต่อกับระบบหลังบ้านได้: {status.message}</p>
      )}
    </main>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="*" element={<ConnectionCheck />} />
      </Routes>
    </BrowserRouter>
  )
}
