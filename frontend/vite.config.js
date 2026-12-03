import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// ตอนพัฒนา ส่ง /api และ /sanctum ต่อไปที่ Laravel ผ่าน proxy
// เพื่อให้ React กับ API อยู่โดเมนเดียวกันเหมือนบน NGINX (ADR-0003: Sanctum แบบ SPA ใช้ cookie)
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = env.DEV_API_PROXY_TARGET || 'http://localhost:8000'

  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        '/api': { target: apiTarget, changeOrigin: false },
        '/sanctum': { target: apiTarget, changeOrigin: false },
      },
    },
  }
})
