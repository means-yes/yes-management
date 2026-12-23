import { createContext, useContext } from 'react'

export const AvatarContext = createContext({ byId: new Map(), byCode: new Map() })

/** ข้อมูลรูปโปรไฟล์ของพนักงาน ค้นด้วย employee_id หรือรหัสพนักงาน · ไม่พบ = null */
export function useAvatarEntry(employeeId, code) {
  const { byId, byCode } = useContext(AvatarContext)
  return byId.get(Number(employeeId)) ?? byCode.get(code) ?? null
}
