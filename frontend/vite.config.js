import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// ตอนพัฒนา ส่ง /api และ /sanctum ต่อไปที่ Laravel ผ่าน proxy
// เพื่อให้ React กับ API อยู่โดเมนเดียวกันเหมือนบน NGINX (ADR-0003: Sanctum แบบ SPA ใช้ cookie)
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = env.DEV_API_PROXY_TARGET || 'http://localhost:8000'

  return {
    plugins: [react()],
    build: {
      rolldownOptions: {
        output: {
          // แยก React และ router เป็นไฟล์ของตัวเอง: แทบไม่เปลี่ยนระหว่าง deploy เบราว์เซอร์จึงใช้ cache เดิมได้
          // หลัง deploy ผู้ใช้โหลดใหม่เฉพาะโค้ดของแอป (หน้าต่าง ๆ แยกไฟล์ด้วย React.lazy ใน App.jsx)
          codeSplitting: {
            groups: [{ name: 'vendor-react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ }],
          },
        },
      },
    },
    server: {
      port: 5173,
      proxy: {
        '/api': { target: apiTarget, changeOrigin: false },
        '/sanctum': { target: apiTarget, changeOrigin: false },
      },
    },
  }
})
