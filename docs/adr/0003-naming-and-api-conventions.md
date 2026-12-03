# ADR-0003: การตั้งชื่อตาราง endpoint และการยืนยันตัวตนของ API

- สถานะ: ยอมรับ
- วันที่: 2026-12-03
- ผู้ตัดสินใจ: ทีมพัฒนา (Frontend 1, Backend 1)

## บริบท

ทีม 2 คนทำ Frontend และ Backend คู่ขนานกันโดยยึดสัญญา API ใน Postman หากไม่ตกลงรูปแบบชื่อก่อน จะต้องแก้ทั้งสองฝั่งภายหลัง

## ทางเลือกที่พิจารณา

1. ใช้ค่าเริ่มต้นของ Laravel ทั้งหมด: ข้อดี ใช้ Eloquent ได้โดยไม่ต้องตั้งค่าเพิ่ม / ข้อเสีย ต้องตกลงเพิ่มเรื่อง JSON key และ URL
2. ตั้งรูปแบบเองทั้งหมด: ข้อเสีย ต้องตั้งค่า Eloquent เพิ่ม และผิดพลาดง่าย

## การตัดสินใจ

เสนอให้ใช้ค่าเริ่มต้นของ Laravel และตกลงเพิ่มดังนี้

| สิ่งที่ตั้งชื่อ | รูปแบบ | ตัวอย่าง |
|---|---|---|
| ตาราง | snake_case พหูพจน์ ภาษาอังกฤษ แปลงจากชื่อใน ER | ER `LEAVE_REQUEST` → `leave_requests` |
| ตารางเชื่อม | ชื่อเอกพจน์ 2 ตาราง เรียงตามตัวอักษร | `employee_team` |
| primary key | `id` ทุกตาราง (ER ใช้ `<ชื่อตาราง>_id` เช่น `employee_id`) | ER `EMPLOYEE.employee_id` → `employees.id` |
| foreign key | ชื่อเดียวกับใน ER | `company_id`, `approver_id` |
| คอลัมน์อื่น | ชื่อเดียวกับใน ER | `work_date`, `reason_edit_count` |
| Model | PascalCase เอกพจน์ | `LeaveRequest` |
| endpoint | prefix `/api/v1` คำนามพหูพจน์ kebab-case | `GET /api/v1/leave-requests` |
| การกระทำที่ไม่ใช่ CRUD | คำกริยาต่อท้าย resource | `POST /api/v1/leave-requests/{id}/approve` |
| JSON key | snake_case ตรงกับคอลัมน์ | `{ "started_at": "..." }` |
| วันเวลาใน JSON | ISO 8601 พร้อม offset ของ `Asia/Bangkok` | `2026-12-03T09:31:00+07:00` |

เหตุผลที่ใช้ PK เป็น `id` แทนชื่อใน ER: Eloquent, route model binding และ `foreignId()->constrained()` ทำงานได้โดยไม่ต้องตั้งค่าเพิ่ม ส่วน foreign key และคอลัมน์อื่นคงชื่อเดิมจาก ER ไว้ เพื่อให้เทียบกับ [er-diagram.md](../er-diagram.md) ได้ทันที

ชื่อที่ต้องระวังเป็นพิเศษ

| ER | ตารางใน Laravel | เหตุผล |
|---|---|---|
| USER_ACCOUNT | `users` | ใช้ระบบ auth ของ Laravel โดยตรง (อีเมล รหัสผ่าน ยืนยันอีเมล) และเพิ่มคอลัมน์ `employee_id`, `role_id`, `is_active` |
| ASSET.condition | คอลัมน์ `condition` | `CONDITION` เป็น reserved word ของ MySQL ต้องใส่ backtick หรือเปลี่ยนชื่อเป็น `asset_condition` |

การยืนยันตัวตน: เสนอให้ใช้ Laravel Sanctum แบบ SPA (cookie และ CSRF) เพราะไม่ต้องเก็บ token ใน `localStorage` ซึ่งเสี่ยงต่อ XSS โดยต้องให้ Frontend และ Backend อยู่ภายใต้โดเมนเดียวกัน (NGINX ส่ง `/api` ไปที่ Laravel)

## ผลที่ตามมา

- Postman collection ใช้ชื่อตามตารางนี้ตั้งแต่ Feature แรก
- `docs/er-diagram.md` ยังใช้ชื่อเชิงตรรกะได้ ไม่ต้องแก้ชื่อในเอกสาร แต่ migration ต้องแปลงตามตารางนี้
- ตัวแปร `SESSION_*` และ `SANCTUM_STATEFUL_DOMAINS` ใน `.env.example` ใช้กับทางเลือกนี้ หากเปลี่ยนเป็น token ต้องแก้ไฟล์นั้นด้วย
