import { createContext } from 'react'

// แยกไฟล์จาก AuthProvider เพื่อให้ Fast Refresh ของ Vite ทำงานได้
export const AuthContext = createContext(null)
