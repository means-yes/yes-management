# Postman collection

โฟลเดอร์นี้เก็บสัญญา API ของทีม ตกลงใน collection ก่อนเริ่มแต่ละ Feature เพื่อให้ Frontend ทำหน้าจอจากข้อมูลจำลองได้พร้อมกับ Backend

- ไฟล์ collection: `yes-management.postman_collection.json` (Export จาก Postman แบบ Collection v2.1)
- ไฟล์ environment: `local.postman_environment.json` ใส่เฉพาะ `base_url` และค่าสมมติ ห้ามใส่รหัสผ่านหรือ token จริง
- จัดโฟลเดอร์ใน collection ตามเลข Feature เช่น `F04 ลงเวลาและแก้เวลา`
- ชื่อ endpoint และรูปแบบ error ตาม ADR-0003 และ ADR-0004
