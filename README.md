# Yes Web Management

ระบบบริหารจัดการงานบุคคล (HRMS) ภายในบริษัท ครอบคลุมบัญชีผู้ใช้และสิทธิ์ ข้อมูลองค์กรและพนักงาน การลงเวลา การลา โควตาวันลา การอนุมัติ ทดลองงาน วันหยุด ทรัพย์สิน การแจ้งเตือน Dashboard และรายงานรายเดือน รองรับ 2 บริษัทในระบบเดียว

รายละเอียดทุก Feature ดูที่ [docs/feature-summary.md](docs/feature-summary.md) และโครงสร้างฐานข้อมูลดูที่ [docs/er-diagram.md](docs/er-diagram.md)

## ชุดเทคโนโลยี

| ส่วน | เทคโนโลยี |
|---|---|
| Frontend | React + JavaScript (สร้างด้วย Vite ตาม ADR-0002) |
| Backend | Laravel (PHP) แบบ REST API |
| ฐานข้อมูล | MySQL |
| Web server | NGINX |
| เครื่องมือทีม | VS Code, GitHub, Postman |

เหตุผลของแต่ละการตัดสินใจอยู่ใน [docs/adr/](docs/adr/)

## โครงสร้างโฟลเดอร์

```
yes-management/
├── backend/          Laravel (สร้างใน Phase 0)
├── frontend/         React + Vite (สร้างใน Phase 0)
├── docs/
│   ├── adr/          บันทึกการตัดสินใจทางสถาปัตยกรรม
│   ├── postman/      Postman collection (สัญญา API)
│   ├── feature-summary.md   สรุป Feature และสิทธิ์ (ฉบับหลัก)
│   ├── er-diagram.md        ตารางและ field ทั้งหมด (ER)
│   └── test-plan.md         แผนทดสอบและกรณีทดสอบขั้นต่ำ
├── .github/          เทมเพลต pull request
├── .vscode/          extension ที่ทีมแนะนำให้ติดตั้ง
├── .env.example      ตัวอย่างตัวแปรของ Backend และ Frontend (ต้นฉบับมีที่เดียว)
├── CLAUDE.md         กติกาของโครงการสำหรับ AI และทีม
└── README.md
```

`backend/` และ `frontend/` ยังไม่อยู่ใน commit แรก เพราะคำสั่งสร้างโปรเจกต์ต้องรันในโฟลเดอร์ว่าง

## สิ่งที่ต้องติดตั้งบนเครื่อง

ทั้ง 2 คนควรใช้เวอร์ชันหลักเดียวกัน เพื่อไม่ให้ผลการรันต่างกันระหว่างเครื่อง ตรวจเวอร์ชันที่ Laravel และ Vite รุ่นล่าสุดกำหนดอีกครั้งก่อนติดตั้ง แล้วบันทึกเวอร์ชันที่ใช้จริงในตารางนี้

| เครื่องมือ | เวอร์ชันขั้นต่ำ | ใช้ทำอะไร |
|---|---|---|
| PHP | 8.3 | รัน Laravel |
| Composer | 2.x | ติดตั้งแพ็กเกจ PHP |
| Node.js และ npm | 22 LTS | สร้างและ build React เท่านั้น ไม่ได้ใช้เป็น Backend |
| MySQL | 8.4 LTS | ฐานข้อมูล |
| Git | 2.x | เก็บเวอร์ชัน |
| Postman | ล่าสุด | ทดสอบ API |

## เริ่มต้นบนเครื่อง

1. สร้างโปรเจกต์ (ทำครั้งเดียวตอน Phase 0 ที่ root ของ repo)
   - `composer create-project laravel/laravel backend`
   - `npm create vite@latest frontend -- --template react`
2. ตั้งค่าตัวแปรสภาพแวดล้อมจาก `.env.example` (ห้าม commit ไฟล์ `.env`)
   - คัดลอกส่วน Backend ไปเป็น `backend/.env` แล้วรัน `php artisan key:generate` ใน `backend/`
   - คัดลอกส่วน Frontend ไปเป็น `frontend/.env`
   - ลบ `backend/.env.example` ที่ Laravel สร้างมา เพื่อให้ไฟล์ตัวอย่างมีที่เดียว
3. ตั้งเขตเวลาเป็น `Asia/Bangkok` ทั้ง Laravel และ MySQL
4. คำสั่งรันและทดสอบจะบันทึกเพิ่มที่ `CLAUDE.md` เมื่อสร้างโปรเจกต์แล้ว

## วิธีทำงานร่วมกัน

- branch `main` ห้าม push ตรง ทุกงานผ่าน pull request ที่อีกคนตรวจ
  - ตั้ง Branch protection ของ `main` บน GitHub (Settings → Branches) ให้ต้องผ่าน pull request และมีผู้อนุมัติอย่างน้อย 1 คน เพราะกติกาในเอกสารอย่างเดียวบังคับไม่ได้
- ตั้งชื่อ branch ตามเลข Feature เช่น `feature/f4-attendance`
- กำหนดสัญญา API ใน [docs/postman/](docs/postman/) ก่อนเริ่มแต่ละ Feature
- Feature เสร็จเมื่อผ่านเกณฑ์ใน `.github/pull_request_template.md`
