# แผนการพัฒนาฝั่ง Frontend — Yes Web Management

เอกสารนี้สรุปแผนการทำงานฝั่ง Frontend ของระบบ HRMS **Yes Web Management** โดยอ้างอิงจาก `CLAUDE.md`, `docs/feature-summary.md`, `docs/er-diagram.md`, `docs/test-plan.md` และ `docs/adr/0001`–`0006`

---

## 1. ภาพรวม Tech Stack และมาตรฐานทีม

| หัวข้อ | รายละเอียด |
| --- | --- |
| Framework & Build | React 19 + JavaScript + Vite 8 + React Router v7 + `oxlint` (`frontend/`) |
| Node.js | v22 LTS (ใช้เฉพาะพัฒนาและ build ไม่ใช้เป็น Backend) |
| Authentication | Laravel Sanctum แบบ SPA (Cookie + CSRF ผ่าน `frontend/src/api/client.js` ไม่เก็บ token ใน `localStorage`) |
| API & Proxy | Dev server พอร์ต `5173` ส่ง `/api` และ `/sanctum` ไปยัง Laravel (`http://localhost:8000`) |
| API Convention (ADR-0003) | prefix `/api/v1`, URL พหูพจน์ `kebab-case`, JSON key `snake_case`, วันเวลา ISO 8601 เขตเวลา `Asia/Bangkok` (`+07:00`) |
| Error Format (ADR-0004) | `{ message, code, errors }` — แสดง `message` ภาษาไทยทางการ, ตรวจเงื่อนไขจาก `code` (`UPPER_SNAKE_CASE`), ผูก `errors` รายช่องเมื่อได้ HTTP `422` |
| มือถือ (ADR-0001) | Responsive Web App (ไม่ใช้ PWA / ไม่มี service worker) ต้องมี `favicon` และ `apple-touch-icon` สำหรับ Add to Home Screen |
| คอมโพเนนต์ (ADR-0005) | เขียนคอมโพเนนต์กลางเองไว้ที่ `frontend/src/components/common/` ไม่ใช้ UI library สำเร็จรูป |
| Code Style | `.editorconfig` — indent 2 spaces สำหรับ `.js`, `.jsx`, `.css`, `.json`, UTF-8, LF |

---

## 2. Git Workflow และโครงสร้าง Branch

- **ลำดับ Branch:** `main` (เสถียร) ← `dev` (รวมงานทีม) ← `feature/f<เลข Feature>-<ชื่อสั้น>`
- **ขอบเขตงานเพื่อไม่ให้ชนกับ Backend:**
  - Frontend แก้เฉพาะไฟล์ใน `frontend/` (และเอกสารที่เกี่ยวข้องเมื่อตกลงกัน)
  - Backend แก้เฉพาะไฟล์ใน `backend/` และ `docs/postman/`
- **กติกา Git:** ห้าม push ตรงเข้า `main` ทุกงานเปิด Pull Request ให้อีกคนตรวจก่อนรวม และผู้พัฒนาเป็นผู้ commit/push เอง
- **คำสั่งใช้งานประจำวัน:**
  ```powershell
  # ดึงอัปเดตล่าสุดจาก dev เข้ามาใน feature branch
  git fetch origin
  git merge origin/dev

  # ตรวจสอบก่อน commit
  cd frontend
  npm run lint
  npm run build
  ```

---

## 3. Design System เบื้องต้น (ค่าสีเบื้องต้น — อาจมีการปรับเปลี่ยนในอนาคต)

> เก็บค่าสีทั้งหมดไว้ใน `frontend/src/styles/tokens.css` (CSS Custom Properties) ที่เดียว เพื่อให้ปรับเปลี่ยนธีมสีในอนาคตได้ทันทีโดยไม่ต้องแก้รายหน้า

| Token | HEX | RGB / HSL | การใช้งาน |
| --- | --- | --- | --- |
| `--color-primary` (สีหลัก) | `#F11712` | `rgb(241, 23, 18)` / `hsl(1, 89%, 51%)` | สีหลักของหน้าเว็บ, ปุ่มหลัก (CTA), แอ็กชันเด่น |
| `--color-logo` (สีโลโก้) | `#F01713` | `rgb(240, 23, 19)` / `hsl(1, 88%, 51%)` | โลโก้ Yes Web Management และไอคอนแอป |
| `--color-secondary-1` (สีรอง 1) | `#FFFFFF` | `rgb(255, 255, 255)` / `hsl(0, 0%, 100%)` | พื้นผิวการ์ด, ตาราง, โมดอล และตัวอักษรบนพื้นสีเข้ม |
| `--color-secondary-2` (สีรอง 2) | `#2452FD` | `rgb(36, 82, 253)` / `hsl(227, 98%, 57%)` | สีรองเน้นลิงก์, ปุ่มรอง, เมนูที่กำลังเปิด (Active) |
| `--color-secondary-3` (สีรอง 3) | `#798EF7` | `rgb(121, 142, 247)` / `hsl(230, 89%, 72%)` | สีรองอ่อนสำหรับไฮไลต์, hover/active tint, ขอบเน้น หรือกราฟ |
| `--bg-page` | `#F4F6FA` | — | พื้นหลังหน้าหลัก |
| `--bg-sidebar` | `#17203A` | — | แถบเมนูด้านซ้าย (โครง Layout จาก Mockup) |
| `--color-focus` | `#F5B301` | — | Focus ring (`3px solid`) สำหรับการนำทางด้วยคีย์บอร์ด |
| `--color-success` / `--color-warning` / `--color-danger` | `#1E7F4F` / `#8A5200` / `#B3261E` | — | ป้ายสถานะ (ตรงเวลา/อนุมัติ · รออนุมัติ/ทดลองงาน · สาย/ขาด/ปฏิเสธ) |
| `--text-primary` / `--text-muted` | `#1B2333` / `#4A5570` | — | ข้อความหลัก / ข้อความรอง |
| Typography | `'Noto Sans Thai', 'Leelawadee UI', system-ui, sans-serif` | — | ข้อความภาษาไทยแบบทางการทั้งระบบ |
| Breakpoints | Mobile `≤ 767px` · Tablet `768px–1024px` · Desktop `≥ 1025px` | — | มาตรฐานการออกแบบ Responsive ทั้งระบบ |
| Accessibility | ปุ่มและ input สูงขั้นต่ำ `44px`, มี `.skip-link`, รองรับ `Tab`/`Enter`/`Escape` | — | ใช้งานสะดวกทั้งเดสก์ท็อปและมือถือ |

---

## 4. โครงสร้างหน้าจอ มุมมอง และสิทธิ์ 5 Role

ระบบมี 5 บทบาท: `SA` (CEO, 2 บริษัท) ⊇ `ADMIN` (Director, บริษัทตน) ⊇ `HR` (บริษัทตน), `LEAD` (ทีมตน), `EMP` (ส่วนตัว)  
*หมายเหตุ: การซ่อนเมนูฝั่ง Frontend เป็นเพียงการแสดงผล Backend ตรวจสิทธิ์จริง 3 ชั้นเสมอ (ADR-0006)*

### กลุ่มที่ 1: หน้าก่อนเข้าระบบ (Public)
- เข้าสู่ระบบ (`/login`)
- ลืมรหัสผ่าน (`/forgot-password`)
- ยืนยันอีเมลและตั้งรหัสผ่านครั้งแรก (`/verify-email`)

### กลุ่มที่ 2: มุมมองส่วนตัว (ทุก Role)
| หน้า | Route | ฟีเจอร์หลัก |
| --- | --- | --- |
| หน้าแรก | `/` | ปุ่ม Check-in / Check-out (ปุ่มแรก), ตารางโควตาวันลาของตนเอง, ภาพรวมบริษัท (EMP) หรือทีม (LEAD) |
| ลงเวลาและประวัติ | `/attendance` | Check-in/out, ตารางประวัติลงเวลา, ปุ่ม "ขอแก้เวลา" ในแต่ละแถว + สถานะคำขอ |
| ใบลา | `/leave` | ยื่นใบลา (พักร้อน/ลากิจ/ลาป่วย/ลาคลอด 120 วัน), แนบใบรับรองแพทย์, แก้เหตุผล (สูงสุด 1 ครั้ง), ติดตามสถานะ |
| กติกาวันลา | `/leave-rules` | แสดงกติกาการลาแต่ละประเภท + ดูปฏิทินวันหยุด |
| ทรัพย์สินของฉัน | `/my-assets` | รายการที่ถือครอง, ยื่นคืน/เปลี่ยน, ยื่นขอยืมจากรายการว่าง, สแกน QR, สถานะคำขอ |
| ข้อมูลของฉัน | `/profile` | ดูข้อมูลส่วนตัว (แสดงบริษัทที่สังกัดชัดเจน 1 จาก 2 บริษัท) + เปลี่ยนรหัสผ่าน |

### กลุ่มที่ 3: มุมมองผู้ดูแล (เข้าผ่านตัวสลับมุมมอง "ส่วนตัว / ผู้ดูแล" สำหรับ Lead ขึ้นไป)
| หน้า | Route | Role ที่เข้าได้ | ฟีเจอร์หลัก |
| --- | --- | --- | --- |
| Dashboard | `/admin/dashboard` | `LEAD`, `HR`, `ADMIN`, `SA` | สถานะวันนี้, ดูย้อนหลัง 3/6/9/12 เดือน, ภาพรวมบุคลากร (HR+), ตารางโควตาวันลา |
| รออนุมัติ | `/admin/approvals` | `HR`, `ADMIN`, `SA` | อนุมัติ/ปฏิเสธ/ขอเหตุผลเพิ่ม, ดูรายละเอียด + ประวัติอนุมัติ, สถานะออกรายงานเดือนปัจจุบัน *(SA อนุมัติลา+แก้เวลา+ทรัพย์สิน · HR/ADMIN อนุมัติเฉพาะทรัพย์สิน)* |
| รายชื่อและเพิ่มพนักงาน | `/admin/employees` | `LEAD` (ดูทีม), `HR`, `ADMIN`, `SA` | ตารางรายชื่อ + ปุ่มเพิ่มพนักงาน (ฟอร์ม 3 ขั้น + สร้างบัญชีพร้อมกัน) + หน้ารายละเอียดพนักงาน |
| การลงเวลาของพนักงาน | `/admin/attendance` | `HR`, `ADMIN`, `SA` | ดูการลงเวลาทุกคน + ยกเว้นการสาย (หลัง 09:40 บังคับกรอกเหตุผลเหตุสุดวิสัย) |
| ทดลองงาน | `/admin/probation` | `HR`, `ADMIN`, `SA` | รายการทดลองงาน (ไทย 119 วัน / ต่างชาติ 15 + 119 วัน) + บันทึกผล |
| ปฏิทินวันหยุด | `/admin/holidays` | `HR`, `ADMIN`, `SA` | เตรียม template ปีหน้า, นำเข้า Excel, แก้ไขวันหยุด, จัดการหลายปฏิทิน |
| ทรัพย์สิน | `/admin/assets` | `HR`, `ADMIN`, `SA` | ภาพรวมตามประเภท/สถานะ, ทะเบียน + เพิ่มทรัพย์สิน, สแกน QR, คำขอทั้งหมด |
| บัญชีผู้ใช้และ Role | `/admin/users` | `HR`, `ADMIN`, `SA` | กำหนด role Employee/Lead, เปิด/ปิดบัญชี, ส่งอีเมลยืนยันซ้ำ, ตารางสิทธิ์, หน้าต่างพิเศษกำหนด Admin/SA (เฉพาะ SA) |
| รายงานรายเดือน | `/admin/reports` | `HR`, `ADMIN`, `SA` | Template รายงาน, Sheet สรุปการลา, รายงานเวลาทำงาน, Export Excel, สถานะออกรายงาน |
| การแจ้งเตือน | `/admin/notifications` | `HR`, `ADMIN`, `SA` | ประวัติการแจ้งเตือน + ตั้งค่ากติกาการแจ้งเตือน |
| องค์กร | `/admin/organization` | `SA` เท่านั้น | บริษัท/branch, ตำแหน่ง, ทีม + Lead, จุด Check-in (IP + GPS + รัศมี) |
| ตั้งค่าระบบ | `/admin/settings` | `SA` เท่านั้น | กติกาทั้งบริษัท, จัดการประเภทลา, ประวัติระบบ (Audit log) |

---

## 5. แผนการดำเนินงานทีละ Phase

### Phase 0: วางรากฐาน Frontend (`feature/f0-frontend-foundation`) — *จุดเริ่มต้น*
**สิ่งที่มีแล้วใน `dev`:** โครง Vite + React 19 + Router v7 + `oxlint` + `src/api/client.js` + Vite proxy  
**สิ่งที่ต้องทำให้เสร็จใน Phase 0:**
1. **ติดตั้งและตั้งค่าเริ่มต้น:** รัน `npm install` ใน `frontend/` และสร้าง `frontend/.env` จาก `.env.example`
2. **Design Tokens & Assets:**
   - อัปเดต `frontend/index.html` (ฟอนต์ `Noto Sans Thai`, `apple-touch-icon`, `theme-color`)
   - สร้าง `frontend/public/apple-touch-icon.png`
   - สร้าง `frontend/src/styles/tokens.css` และอัปเดต `frontend/src/index.css`
3. **คอมโพเนนต์กลาง 7 ชิ้นใน `frontend/src/components/common/` (ADR-0005):**
   - `AppLayout` (Sidebar `#17203A`, Mobile Drawer, Topbar, ตัวสลับมุมมองส่วนตัว/ผู้ดูแล, ป้ายบริษัท/Role, ปุ่มออกจากระบบ)
   - `DataTable` (ค้นหา, กรอง, แบ่งหน้า, loading/empty state, responsive scroll)
   - `FormField` (label, required, helper text, ผูก validation error `422` รายช่อง)
   - `StepForm` (Stepper 3 ขั้นพร้อม validation ต่อขั้น สำหรับฟอร์มเพิ่มพนักงาน)
   - `StatusBadge` (ป้ายสถานะมาตรฐาน 5 ระดับสี)
   - `ConfirmDialog` (Modal ยืนยัน + ช่องกรอกเหตุผลเสริม + ปิดด้วย `Escape`)
   - `ErrorMessage` (แสดง error จาก `ApiError` ด้วย `role="alert"`)
4. **Navigation, AuthContext & Router:**
   - `frontend/src/config/navigation.js` (ตารางเมนูตาม Role และมุมมอง)
   - `frontend/src/contexts/AuthContext.jsx` (จัดการ session/role/viewMode + โหมดจำลอง role เฉพาะตอน dev ระหว่างรอ API F1)
   - อัปเดต `frontend/src/App.jsx` เชื่อม Router ครบทุกกลุ่มหน้า และคง `/health` ไว้ตรวจการเชื่อมต่อ Laravel

---

### Phase 1: ฐานระบบ (ประมาณ 2 สัปดาห์)
| ลำดับ | Branch | Feature | งานฝั่ง Frontend |
| --- | --- | --- | --- |
| 1 | `feature/f1-auth` | F1 บัญชีผู้ใช้และ role | Login, ลืมรหัสผ่าน, ยืนยันอีเมล+ตั้งรหัสผ่าน, เปลี่ยนรหัสผ่านในหน้าข้อมูลของฉัน, หน้าบัญชีผู้ใช้และ Role (+ หน้าต่างพิเศษ SA) |
| 2 | `feature/f2-organization` | F2 องค์กร | หน้าองค์กร (เฉพาะ SA): บริษัท/branch, ตำแหน่ง, ทีม+Lead, จุด Check-in (IP + พิกัด GPS + รัศมี) |
| 3 | `feature/f14-settings` | F14 ตั้งค่าระบบ | หน้าตั้งค่าระบบ (เฉพาะ SA): กติกาทั้งบริษัท, จัดการประเภทลา (รวมลาคลอด), ประวัติระบบ |
| 4 | `feature/f3-employees` | F3 ข้อมูลพนักงาน | หน้ารายชื่อและเพิ่มพนักงาน (รวมหน้า + ฟอร์ม 3 ขั้นด้วย `StepForm` + บัตรประชาชน/Passport + สร้างบัญชีพร้อมกัน), หน้ารายละเอียดพนักงาน (แก้ข้อมูล/ลาออก), หน้าข้อมูลของฉัน |

---

### Phase 2A: กฎที่ส่งผลต่อการลา (ประมาณ 1 สัปดาห์)
| ลำดับ | Branch | Feature | งานฝั่ง Frontend |
| --- | --- | --- | --- |
| 5 | `feature/f9-holidays` | F9 วันหยุดและปฏิทิน | หน้าปฏิทินวันหยุด (เตรียม template ปีหน้า, นำเข้า Excel, แก้ไขวันหยุด, หลายปฏิทิน) + มุมมองดูปฏิทินของทุกคน |
| 6 | `feature/f8-probation` | F8 ทดลองงาน | หน้าทดลองงาน (แสดงรอบ 15 วันของต่างชาติและ 119 วัน + บันทึกผลผ่าน/ไม่ผ่าน) |
| 7 | `feature/f6-leave-quota` | F6 โควตาวันลา | หน้ากติกาวันลา + ส่วนแก้ไขยอด/เพิ่มวันลาในหน้ารายละเอียดพนักงาน + คอมโพเนนต์ตารางโควตาวันลา |

---

### Phase 2B: งานหลักรายวัน (ประมาณ 2–3 สัปดาห์)
| ลำดับ | Branch | Feature | งานฝั่ง Frontend |
| --- | --- | --- | --- |
| 8 | `feature/f4-attendance` | F4 ลงเวลาและแก้เวลา | ปุ่ม Check-in/out บนหน้าแรกและหน้าลงเวลา (Responsive มือถือ + ขอพิกัด GPS + ข้อความกรณีปฏิเสธสิทธิ์ GPS), ประวัติ + ขอแก้เวลาจากแถว, หน้าการลงเวลาของพนักงาน + ยกเว้นสาย |
| 9 | `feature/f7-approvals` | F7 การอนุมัติ | กล่องรออนุมัติกลาง (ดูรายละเอียด, ประวัติการอนุมัติ, อนุมัติ/ปฏิเสธ/ขอเหตุผลเพิ่ม, แสดงสถานะการออกรายงานเดือนปัจจุบัน) |
| 10 | `feature/f5-leave` | F5 การลา | หน้าใบลา (เต็มวัน/ครึ่งเช้า/ครึ่งบ่าย, ลาคลอด 120 วัน, อัปโหลดใบรับรองแพทย์เมื่อป่วย 3 วันติด, แก้เหตุผล 1 ครั้ง, ติดตามสถานะ) |

---

### Phase 3: ส่วนเสริม (ประมาณ 2 สัปดาห์)
| ลำดับ | Branch | Feature | งานฝั่ง Frontend |
| --- | --- | --- | --- |
| 11 | `feature/f11-notifications` | F11 การแจ้งเตือน | หน้าการแจ้งเตือน (ประวัติการแจ้งเตือน + ตั้งค่ากติกาการแจ้งเตือน) |
| 12 | `feature/f12-dashboard` | F12 Dashboard | สถานะวันนี้, ดูย้อนหลัง 3/6/9/12 เดือน (รายคน/รายทีม), ภาพรวมบุคลากร, ตารางโควตาวันลา |
| 13 | `feature/f13-reports` | F13 รายงาน | จัดการ template รายงาน, ดูสถานะการออกรายงาน, Sheet สรุปการลาและเวลาทำงาน, Export Excel |
| 14 | `feature/f10-assets` | F10 ทรัพย์สิน | หน้าทรัพย์สินของฉัน (ยืม/คืน/เปลี่ยน + QR) และหน้าทรัพย์สินผู้ดูแล (ภาพรวม + ทะเบียน + เพิ่มทรัพย์สิน) |

---

### Phase 4: ปิดงานและตรวจรับ (ประมาณ 1–2 สัปดาห์)
- ทดสอบกับผู้ใช้จริง (UAT) ครบทั้ง 5 Role (ลงเวลา ยื่นลา อนุมัติ ออกรายงาน)
- ตรวจสอบการใช้งานบนมือถือจริง (iOS/Android Add to Home Screen + GPS check-in)
- ตรวจ Accessibility (คีย์บอร์ด, คอนทราสต์, ขนาดปุ่ม ≥ 44px) และภาษาไทยแบบทางการทั้งระบบ

---

## 6. กติกาสำคัญที่ห้ามผิดฝั่ง Frontend

1. **ห้าม Hard-code ค่ากติกาธุรกิจ:** เวลางาน (09:30–18:30), เกณฑ์สาย (09:40), รัศมี (100 ม.), โควตา, ประเภทลา ต้องอ่านจาก API/ฐานข้อมูลเสมอ
2. **ยึดเวลาเซิร์ฟเวอร์ (`Asia/Bangkok`):** ห้ามใช้เวลาเครื่องผู้ใช้ในการตัดสินสายหรือคำนวณวันลา
3. **แยก Error ด้วย `code` เสมอ:** ห้ามเขียนเงื่อนไข `if (error.message.includes(...))` ให้เช็กจาก `error.code` ตาม ADR-0004
4. **ไม่ใส่ข้อมูลจริงหรือความลับใน Repo:** ใช้ข้อมูลสมมติเท่านั้น และห้าม commit ไฟล์ `.env`
5. **เลข Feature คงเดิม (1–14):** แม้ลำดับการพัฒนาจะสลับตามความเชื่อมโยงของข้อมูล

---

## 7. เกณฑ์ตรวจรับก่อนจบแต่ละ Feature (Checklist)

- [ ] `npm run lint` และ `npm run build` ใน `frontend/` ผ่านโดยไม่มี error
- [ ] เชื่อมต่อ API ตรงตามสัญญาใน `docs/postman/` และจัดการ error รูปแบบ ADR-0004 ครบทุกสถานะ (`401`, `403`, `404`, `409`, `422`)
- [ ] ทดสอบเปิดใช้งานได้จริงครบทุก Role ที่เกี่ยวข้อง (และยืนยันว่า Role ไม่มีสิทธิ์ถูกกันที่ Backend)
- [ ] หน้าจอใช้งานได้บนมือถือ (375px+) และนำทางด้วยคีย์บอร์ดได้
- [ ] อัปเดต `docs/feature-summary.md` ให้ตรงกับที่ทำจริงก่อนเปิด Pull Request
