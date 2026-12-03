# ADR-0002: เครื่องมือสร้างและ build โปรเจกต์ React

- สถานะ: ยอมรับ
- วันที่: 2026-12-03
- ผู้ตัดสินใจ: ทีมพัฒนา (Frontend 1, Backend 1)

## บริบท

ADR-0001 เลือก React + JavaScript แล้ว แต่ยังไม่ได้เลือกเครื่องมือสร้างโปรเจกต์ ซึ่งมีผลต่อคำสั่งรัน ตัวแปรสภาพแวดล้อม และ port ของเครื่องพัฒนา

## ทางเลือกที่พิจารณา

1. Vite (template `react`): ข้อดี เป็นเครื่องมือที่ React แนะนำสำหรับ SPA เริ่มเร็ว ตั้งค่าน้อย / ข้อเสีย ต้องตั้ง proxy หรือ CORS ไปที่ Laravel เอง
2. Next.js: ข้อดี มี routing และ server rendering ในตัว / ข้อเสีย ต้องรัน Node.js เป็นเซิร์ฟเวอร์ ซึ่งขัดกับ ADR-0001
3. Create React App: ข้อเสีย เลิกพัฒนาแล้ว

## การตัดสินใจ

เสนอให้ใช้ Vite (template `react` แบบ JavaScript) เพราะ build เป็นไฟล์ static ที่ NGINX ให้บริการได้โดยตรง และไม่ต้องรัน Node.js บนเซิร์ฟเวอร์

คำสั่งสร้าง (รันที่ root ของ repo):

```
npm create vite@latest frontend -- --template react
```

## ผลที่ตามมา

- เครื่องพัฒนาใช้ port 5173 (ตรงกับ `FRONTEND_URL` ใน `.env.example`)
- ตัวแปรฝั่ง Frontend ต้องขึ้นต้นด้วย `VITE_` และห้ามใส่ความลับ เพราะค่าจะฝังในไฟล์ที่ build
- ต้องตั้ง CORS ใน Laravel ให้รับ `FRONTEND_URL`
