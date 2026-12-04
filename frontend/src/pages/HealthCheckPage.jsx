import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client.js'
import { ErrorMessage, StatusBadge } from '../components/common/index.js'

/**
 * หน้าตรวจสอบการเชื่อมต่อระหว่าง Frontend และ Laravel Backend (GET /api/v1/health)
 */
export default function HealthCheckPage() {
  const [requestId, setRequestId] = useState(0)
  const [state, setState] = useState({ status: 'loading', data: null, error: null })

  useEffect(() => {
    let cancelled = false
    api
      .get('/v1/health')
      .then((data) => {
        if (!cancelled) setState({ status: 'ok', data, error: null })
      })
      .catch((error) => {
        if (!cancelled) setState({ status: 'error', data: null, error })
      })

    return () => {
      cancelled = true
    }
  }, [requestId])

  function handleRetry() {
    setState({ status: 'loading', data: null, error: null })
    setRequestId((prev) => prev + 1)
  }

  return (
    <main style={{ maxWidth: 680, margin: '2rem auto', padding: '0 1rem' }}>
      <div className="card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            flexWrap: 'wrap',
            marginBottom: '1rem',
          }}
        >
          <h1 style={{ margin: 0, fontSize: 'var(--text-xl)' }}>
            ตรวจสอบการเชื่อมต่อระบบหลังบ้าน
          </h1>
          {state.status === 'loading' && <StatusBadge variant="info" label="กำลังตรวจสอบ" />}
          {state.status === 'ok' && <StatusBadge variant="success" label="เชื่อมต่อสำเร็จ" />}
          {state.status === 'error' && <StatusBadge variant="danger" label="เชื่อมต่อไม่สำเร็จ" />}
        </div>

        {state.status === 'loading' && <p>กำลังตรวจสอบการเชื่อมต่อกับระบบหลังบ้าน...</p>}

        {state.status === 'ok' && (
          <p style={{ marginBottom: '1rem' }}>
            เชื่อมต่อกับระบบหลังบ้านสำเร็จ เวลาของเซิร์ฟเวอร์ {state.data.time} (
            {state.data.timezone})
          </p>
        )}

        {state.status === 'error' && (
          <div style={{ marginBottom: '1rem' }}>
            <ErrorMessage error={state.error} showCode onRetry={handleRetry} />
          </div>
        )}

        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary" onClick={handleRetry}>
            ตรวจสอบอีกครั้ง
          </button>
          <Link to="/" className="btn btn-primary">
            กลับสู่หน้าแรก
          </Link>
        </div>
      </div>
    </main>
  )
}
