# Yes Web Management — Feature & ER Diagram

- ฉบับ: ต้นฉบับ 30 พ.ย. 2569 นำเข้าและปรับให้ตรงกับ feature-summary.md (2 ธ.ค. 2569) เมื่อ 3 ธ.ค. 2569 และเทียบกับเอกสารต้นฉบับที่อัปเดตแล้ว (3 ธ.ค. 2569 มี 32 ตาราง) เมื่อต้นฉบับกับไฟล์นี้ต่างกัน ให้ยึดไฟล์นี้ เพราะรวมคำตอบของผู้ดูแลโครงการไว้ครบกว่า
- เอกสารต้นฉบับ (Claude Doc เปิดได้เฉพาะผู้ที่ได้รับแชร์): https://claude.ai/artifact/6JkZkTe7b7ubScXzJuarvq
- ภาพ ER diagram และ Site map ไม่ได้นำเข้ามา เพราะเป็นภาพฝังในเอกสาร ส่วนตารางและ field นำเข้าครบ ในต้นฉบับ ภาพรายหมวด A–E อัปเดตเป็น 32 ตารางแล้ว แต่ภาพรวมทั้งระบบยังเป็นฉบับ 29 ตาราง
- **ลำดับความสำคัญของเอกสาร:** เมื่อขัดกับ [feature-summary.md](feature-summary.md) (ฉบับ 2 ธ.ค. 2569) ให้ยึด feature-summary.md เพราะเป็นข้อมูลที่ใหม่กว่า สิ่งที่ปรับแล้วและข้อที่ยังรอคำตอบสรุปไว้ในหัวข้อ "[ส่วนที่ต้องปรับให้ตรงกับเอกสารสรุป Feature](#ส่วนที่ต้องปรับให้ตรงกับเอกสารสรุป-feature)" ท้ายไฟล์
- ชื่อตารางในไฟล์นี้เป็นชื่อเชิงตรรกะ (ตัวพิมพ์ใหญ่ เอกพจน์) ชื่อตารางจริงใน migration ใช้ตาม ADR-0003

## สรุป Feature

14 feature แต่ละตัวมีชื่อแบบ "ไทย (English)" ตรงกับ feature-summary.md และรหัสสั้นใช้อ้างอิงภายในทีม (Site map, Postman) ชื่อตารางตรงกับ ER diagram ด้านล่าง หัวข้อนี้สรุปเฉพาะส่วนที่เกี่ยวกับตาราง รายละเอียด Sub-feature และสิทธิ์ดูที่ feature-summary.md

### Feature 1 · บัญชีผู้ใช้และ role (User Accounts & Roles) · AUTH

- **ความหมาย:** ประตูเข้าระบบของทุกคน ใช้อีเมล yesweb เป็นชื่อผู้ใช้ พนักงานใหม่ได้อีเมลยืนยัน ยืนยันอีเมลแล้วตั้งรหัสผ่านด้วยตนเอง และเข้าระบบได้ตั้งแต่ก่อนวันเริ่มงาน แต่ละบัญชีมี role เดียวจาก 5 แบบ (Super admin, Admin, HR, Lead, Employee) แต่ละ role เทียบกับตำแหน่งในบริษัทตามตารางด้านล่าง ซึ่งเป็นตัวตัดสินว่าเห็นเมนูใด ดูข้อมูลของผู้ใดได้ และอนุมัติรายการใดได้ บัญชีปิดได้เมื่อพนักงานลาออก โดยไม่จำเป็นต้องลบข้อมูลเก่า
- **ผู้ใช้งาน:** ทุกคนใช้เข้าระบบ · HR, Admin และ Super admin (CEO) กำหนด role Employee / Lead และเปิด/ปิดบัญชี · role Admin และ Super admin กำหนดได้เฉพาะ Super admin จากหน้าต่างพิเศษ · การสร้างบัญชีย้ายไปทำพร้อมการเพิ่มพนักงานใน Feature 3
- **ตารางใน ER:** USER\_ACCOUNT, ROLE (หมวด B)

| Role | code | เทียบตำแหน่ง | สิทธิ์หลัก |
| --- | --- | --- | --- |
| Super admin | SA | ผู้บังคับบัญชา / CEO | ครอบคลุมทุกอย่างบนแอป รวมสิทธิ์ของ Admin และ HR · อนุมัติคำขอลาและแก้เวลา (เพียงผู้เดียว) · จัดการบัญชีและ role · ตั้งค่าระบบ · ดูได้ทั้งหมดรวมถึงส่วนลึกข้อมูลของทุกคน |
| Admin | ADMIN | ผู้อำนวยการ / Director | สิทธิ์สูงกว่า HR ทำได้ทุกอย่างที่ HR ทำได้ (จัดการพนักงาน บัญชีและ role Employee / Lead อนุมัติคำขอทรัพย์สิน) · ดู Dashboard และรายงานทั้งบริษัทของตน · ดูข้อมูลส่วนลึกของพนักงาน · ไม่มีสิทธิ์หน้า "องค์กร" และ "ตั้งค่าระบบองค์กร" |
| HR | HR | ผู้จัดการ / Manager | จัดการพนักงาน โควตา ทดลองงาน วันหยุด ทรัพย์สิน และการแจ้งเตือน · สร้างบัญชี เปลี่ยน role และเปิด/ปิดบัญชี เฉพาะ role Employee และ Lead (เพราะเป็นฝ่ายจัดหาบุคคล) · เห็นเฉพาะบริษัทของตน · ดูรายงานและ Dashboard · อนุมัติคำขอทรัพย์สิน |
| Lead | LEAD | หัวหน้าทีม / Team Lead | ทุกอย่างของ Employee + ดูการลงเวลา การลา และ Dashboard ของทีมตัวเอง · อนุมัติคำขอใด ๆ ไม่ได้ |
| Employee | EMP | พนักงาน | ลงเวลา ยื่นลา ยื่นคำขอแก้เวลาและทรัพย์สิน ดูข้อมูลของตัวเอง |

### Feature 2 · องค์กร (Organization) · ORG

- **ความหมาย:** ข้อมูลพื้นฐานของบริษัทที่ต้องตั้งก่อนเพิ่มพนักงาน ได้แก่ บริษัทแยกตาม branch ตำแหน่งงาน สังกัด (ทีม) พร้อม Lead และจุด check in ที่ตรวจด้วย IP สาธารณะของ Wi‑Fi บริษัท พิกัด GPS และรัศมี (ชื่อ Wi‑Fi ใช้เป็นป้ายกำกับเท่านั้น เพราะเบราว์เซอร์อ่านชื่อ Wi‑Fi ไม่ได้) บริษัทที่บันทึกไว้แล้วจะขึ้นเป็นตัวเลือกในหน้า 3 ของฟอร์มเพิ่มพนักงาน เมื่อเลือกแล้วระบบกรอกข้อมูลบริษัทและข้อมูลติดต่อที่ทำงานให้ทันที กรอกครั้งเดียวและใช้ซ้ำได้ โดยไม่จำเป็นต้องกรอกใหม่ ข้อมูลชุดนี้ถูกใช้ต่อในการตรวจสอบการลาซ้อนในทีมและการตรวจตอน check in
- **ผู้ใช้งาน:** Super admin (CEO) เท่านั้น จัดการได้ทั้ง 2 บริษัท และเพิ่มบริษัทใหม่ได้
- **ตารางใน ER:** COMPANY, POSITION, TEAM, OFFICE\_LOCATION (หมวด A)

### Feature 3 · ข้อมูลพนักงาน (Employee Information) · EMP

- **ความหมาย:** ทะเบียนพนักงานทุกคน เป็นตารางกลางที่ทุก feature อ้างถึง HR เพิ่มพนักงานผ่านฟอร์ม 3 หน้า กรอกหน้าหนึ่งให้ครบแล้วจึงไปหน้าถัดไป (ข้อมูลพนักงาน → ข้อมูลการติดต่อ → ข้อมูลการจ้างงาน) ในฐานข้อมูล EMPLOYEE เก็บเฉพาะข้อมูลแกนกลาง (id รหัสพนักงาน สถานะ) ส่วนข้อมูลแต่ละหัวข้อในฟอร์มแยกเป็นตารางของตัวเอง ระบบหลังบ้านจึงแก้ไขหรือดึงข้อมูลทีละส่วนได้ โดยไม่จำเป็นต้องเข้าถึงตารางใหญ่เพียงตารางเดียว
- **ผู้ใช้งาน:** HR, Admin และ Super admin (CEO) เพิ่มและแก้ข้อมูล และสร้างบัญชีผู้ใช้พร้อมส่งอีเมลยืนยันในขั้นตอนเพิ่มพนักงาน · HR และ Admin เห็นเฉพาะบริษัทของตน · พนักงานดูข้อมูลของตัวเองได้
- **ตารางใน ER:** EMPLOYEE (แกนกลาง), EMPLOYEE\_PROFILE, EMPLOYEE\_CONTACT, EMPLOYEE\_ADDRESS, EMERGENCY\_CONTACT, USER\_ACCOUNT (หมวด B) · EMPLOYEE\_ORG, EMPLOYMENT, EMPLOYMENT\_PERIOD (หมวด C)

### Feature 4 · ลงเวลาและแก้เวลา (Attendance & Time Correction) · ATT

- **ความหมาย:** การลงเวลาเข้าออกงานประจำวัน เวลางานคือ 9.30–18.30 ทุกเวลาในระบบยึดตามเวลาในแอปเท่านั้น ไม่ใช้เวลาจากเครื่องของพนักงาน เพื่อให้ทุกคนตรงกันและไม่เกิดปัญหาเวลาเครื่องไม่ตรงกัน พนักงานบันทึก check in ได้เมื่อต่อ Wi‑Fi บริษัทและอยู่ในรัศมี GPS ส่วน check out ไม่บังคับ ระบบคำนวณการสายให้อัตโนมัติ ถ้าเข้า 9.31–9.39 ครบ 3 ครั้งในปีปฏิทินเดียวกันนับเป็นขาดครึ่งเช้า 1 ครั้ง ถ้าเข้า 9.40 ขึ้นไปนับเป็นขาดครึ่งเช้าทันที หากลืมบันทึกหรือเวลาไม่ถูกต้อง พนักงานยื่นขอแก้เวลาได้ และ HR ยกเว้นการสายเป็นรายกรณีได้เมื่อมีเหตุจำเป็น ระบบคิดสายจาก "บันทึกเวลาเข้าออก" (work in / out) ของพนักงานคนนั้นในหน้า 3 ของฟอร์ม ซึ่งค่าเริ่มต้นคือ 9.30–18.30 เท่าเวลางานบริษัท และกำหนดเวลาเข้างานได้ 8.30–9.30 ช่วงสายเริ่มนับจากเวลาเข้างานของคนนั้นจนถึง 9.39 ส่วน 9.40 เป็นเกณฑ์ขาดครึ่งเช้าเท่ากันทุกคน ระบบรับ check in ตั้งแต่ 8.30 ไม่มีกะทำงานแยก **(แก้ 3 ธ.ค.)**
- **ผู้ใช้งาน:** ทุกคนลงเวลาของตัวเอง · HR และ Admin ดูข้อมูลของทุกคนและยกเว้นการสายได้
- **ตารางใน ER:** ATTENDANCE, TIME\_CORRECTION (หมวด D)

### Feature 5 · การลา (Leave) · LEV

- **ความหมาย:** การยื่นใบลาผ่านระบบ ประเภทลาได้แก่ พักร้อน ลากิจ ลาป่วย และลาคลอด (ไม่เกิน 120 วัน ไม่ต้องผ่านทดลองงาน) ลาได้เต็มวัน ครึ่งเช้า (9.30–12.30) หรือครึ่งบ่าย (12.30–18.30) ก่อนส่งระบบจะตรวจสอบว่ามีโควตาเพียงพอหรือไม่ และกันไม่ให้คนในทีมเดียวกันลาซ้อนกัน ยกเว้นลาป่วยและลาคลอด ถ้าป่วย 3 วันติดต้องแนบใบรับรองแพทย์ ถ้าผู้อนุมัติ (Super admin / CEO) ขอเหตุผลเพิ่ม พนักงานแก้เหตุผลได้ 1 ครั้ง และถ้าลาครึ่งวันแล้วกลับมาไม่ทัน ต้องยื่นใหม่เป็นเต็มวัน
- **ผู้ใช้งาน:** ทุกคนยื่นลาได้ · ใบลาทุกใบส่งต่อไปที่ Feature 7
- **ตารางใน ER:** LEAVE\_REQUEST, LEAVE\_TYPE, ATTACHMENT (หมวด D)

### Feature 6 · โควตาวันลา (Leave Quota) · QUO

- **ความหมาย:** ยอดวันลาที่แต่ละคนมีในแต่ละปี แยกตามประเภทลา ระหว่างทดลองงานทุกประเภทเป็น 0 ยกเว้นลาคลอด พอผ่านโปรระบบสร้างโควตาให้อัตโนมัติ ลากิจ 3 วันต่อปี ส่วนพักร้อน 6 วันได้เมื่อทำงานครบ 1 ปี ทุกยอดรีเซ็ตตอน 23:59:59 ของวันที่ 31 ธ.ค. และปีใหม่ใช้ค่าเดิมต่อ HR แก้ไขยอดหรือเพิ่มวันลาได้โดยตรง พักร้อนที่เหลือยกไปใช้ได้ถึงวันที่กำหนด แต่ไม่สะสมข้ามปี
- **ผู้ใช้งาน:** HR, Admin และ Super admin (CEO) จัดการยอด · ทุกคนดูยอดผ่านตารางโควตาวันลาใน Dashboard (Feature 12) และดูกติกาที่หน้า "กติกาวันลา" (เปลี่ยนชื่อจากหน้าโควตาวันลา 3 ธ.ค.)
- **ตารางใน ER:** LEAVE\_QUOTA, LEAVE\_TYPE (หมวด D)

### Feature 7 · การอนุมัติ (Approvals) · APR

- **ความหมาย:** กล่องรวมคำขอที่รออนุมัติ ทั้งใบลา คำขอแก้เวลา และคำขอทรัพย์สิน ผู้อนุมัติอนุมัติ ปฏิเสธ หรือขอเหตุผลเพิ่มได้ และระบบเก็บประวัติทุกขั้นว่าผู้ใดดำเนินการใดเมื่อใด คำขอลาและแก้เวลาต้องอนุมัติให้ครบก่อนสิ้นเดือน 3 วัน ระบบส่งอีเมลเตือนก่อนถึงกำหนด และถ้ายังมีคำขอค้างอยู่จะออกรายงานเดือนนั้นไม่ได้
- **ผู้ใช้งาน:** Super admin (CEO) อนุมัติคำขอลาและแก้เวลา · HR, Admin หรือ Super admin อนุมัติคำขอทรัพย์สิน · Lead และ Employee อนุมัติไม่ได้
- **ตารางใน ER:** APPROVAL\_LOG และช่อง approver\_id ใน LEAVE\_REQUEST, TIME\_CORRECTION, ASSET\_REQUEST (หมวด D และ E)

### Feature 8 · ทดลองงาน (Probation) · PRB

- **ความหมาย:** การติดตามพนักงานใหม่จนครบทดลองงาน คนไทยทดลองงาน 119 วัน คนต่างชาติทดลองช่วงแรก (Pre-probation) 15 วันก่อน ถ้าผ่านจึงเริ่มนับทดลองงาน 119 วันใหม่ (ดูจากประเภทคนไทย / คนต่างชาติในหน้า 1 ของฟอร์ม) นับจากวันเริ่มงาน พนักงานที่ประเภทพนักงานเป็น "พนักงานทดลองงาน" จะมีแถวใน PROBATION ไว้เก็บช่วงทดลองงาน นับทุกวันรวมวันหยุด ระบบแจ้งเตือนล่วงหน้า 20 วันก่อนครบรอบ 119 วัน และ 5 วันก่อนครบช่วง 15 วันของคนต่างชาติ เมื่อบันทึกผลว่าผ่านโปร ระบบจะส่งต่อให้ Feature 6 สร้างโควตาวันลาให้พนักงานคนนั้น
- **ผู้ใช้งาน:** HR, Admin และ Super admin (CEO) ดูและบันทึกผล
- **ตารางใน ER:** PROBATION (หมวด B) · EMPLOYMENT\_PERIOD (หมวด C)

### Feature 9 · วันหยุดและปฏิทิน (Holidays & Calendar) · CAL

- **ความหมาย:** ปฏิทินวันหยุดของบริษัทรายปี HR นำเข้าจากไฟล์ Excel template ที่จัดทำขึ้นสำหรับบริษัท เพื่อแก้ไขวันหยุดและตารางวันหยุดได้ด้วยตนเอง เพราะวันหยุดของบริษัทไม่เหมือนกันทุกปี วันหยุดใช้คำนวณจำนวนวันลาและวันทำงาน เช่น ลาคร่อมวันหยุดจะไม่ถูกหักวันลา และวันหยุดไม่จำเป็นต้อง check in ทุกคนเห็นปฏิทินนี้ได้ และ HR เลือกได้ว่าพนักงานแต่ละคนใช้ปฏิทินใดในหน้า 3 ของฟอร์มพนักงาน
- **ผู้ใช้งาน:** HR เตรียม template ปีหน้าก่อนสิ้นปี แล้วระบบขึ้นปฏิทินปีใหม่จาก template นั้นอัตโนมัติ · HR และ Admin นำเข้าและแก้ไข · ทุกคนดูได้
- **ตารางใน ER:** HOLIDAY\_CALENDAR, HOLIDAY (หมวด A)

### Feature 10 · ทรัพย์สิน (Assets) · AST

- **ความหมาย:** ทะเบียนทรัพย์สินของบริษัท ทุกชิ้นมีเลขประจำและ QR สแกนแล้วทราบว่าเป็นทรัพย์สินใด สภาพเป็นอย่างไร และขณะนี้อยู่กับผู้ใด พนักงานยื่นคำขอยืม คืน หรือเปลี่ยนได้ โดยการเปลี่ยนคือคืนชิ้นเดิมแล้วยืมชิ้นใหม่ ทุกคำขอต้องให้ HR, Admin หรือ Super admin อนุมัติก่อน แล้วระบบจะอัปเดตผู้ถือครองให้
- **ผู้ใช้งาน:** ทุกคนยื่นคำขอ · HR และ Admin เพิ่มทรัพย์สินและอนุมัติ · Super admin (CEO) อนุมัติได้
- **ตารางใน ER:** ASSET, ASSET\_REQUEST (หมวด E)

### Feature 11 · การแจ้งเตือน (Notifications) · NTF

- **ความหมาย:** ตัวส่งอีเมลแจ้งเตือนของทั้งระบบ ทำงานอัตโนมัติตามเวลาและเหตุการณ์ เช่น เตือน check in ก่อนเข้างาน 10 นาที (ไม่เตือน check out) แจ้งผู้อนุมัติเมื่อมีคำขอใหม่ เตือนใกล้ครบทดลองงาน และแจ้ง HR กับ Super admin (CEO) เรื่องวันเกิดพนักงานล่วงหน้า 2 วัน แต่ละเรื่องตั้งได้ว่าส่งให้ role ใด ล่วงหน้ากี่วันหรือกี่นาที และเปิดหรือปิดได้ ตอนนี้ส่งทางอีเมล ในอนาคตอาจเพิ่มช่องทางผ่าน API เช่น LINE และ Slack จึงเก็บช่องทางที่ส่งไว้ในช่อง channel ของตาราง NOTIFICATION เพิ่มช่องทางใหม่ได้โดยไม่จำเป็นต้องแก้โครงสร้างตาราง
- **ผู้ใช้งาน:** ระบบส่งให้ทุกคนตาม role · HR และ Admin ตั้งค่ากติกา · HR, Admin และ Super admin ดูประวัติการแจ้งเตือน (เมนูใหม่) · เพิ่มการเตือนผู้อนุมัติก่อนกำหนดสิ้นเดือน 3 วัน
- **ตารางใน ER:** NOTIFICATION, NOTIFICATION\_SETTING (หมวด E)

### Feature 12 · Dashboard · DSH

- **ความหมาย:** หน้าภาพรวมที่เปิดมาแล้วเห็นสถานะคนในบริษัททันที ว่าผู้ใดมา ผู้ใดลา ผู้ใดสาย ดูได้ทั้งรายคนและรายทีมย้อนหลัง 3 / 6 / 9 / 12 เดือน และมีภาพรวมบุคลากร ค่าเริ่มต้นไม่นับพนักงานที่ลาออกแล้ว หน้านี้ไม่มีตารางของตนเอง แต่อ่านข้อมูลจากตารางลงเวลา ใบลา และพนักงานมาแสดง
- **ผู้ใช้งาน:** HR, Admin และ Super admin (CEO) ดูทั้งบริษัท · Lead ดูภาพรวมได้เฉพาะทีมตัวเอง (ยืนยัน 3 ธ.ค. 2569) · มีตารางโควตาวันลาที่ย้ายมาจาก Feature 6
- **ตารางใน ER:** อ่านจาก ATTENDANCE, LEAVE\_REQUEST, EMPLOYEE, LEAVE\_QUOTA

### Feature 13 · รายงาน (Reports) · RPT

- **ความหมาย:** รายงานสรุปรายเดือน มี Sheet สรุปการลาและรายงานเวลาทำงาน บอกจำนวนครั้งที่สายและขาด และวันลาที่ใช้ไปของแต่ละคน export เป็น Excel ได้ โดยสร้าง template รายงานไว้ก่อน แล้วระบบกรอกข้อมูลรายเดือนลง template อัตโนมัติ (แทนแบบสรุปด้วย AI เดิม) และแสดงสถานะว่าเดือนใดออกรายงานได้หรือติดคำขอค้าง รายงานของเดือนใดจะออกได้ก็ต่อเมื่อคำขอทุกใบของเดือนนั้นอนุมัติครบแล้ว เพื่อไม่ให้ตัวเลขในรายงานผิด
- **ผู้ใช้งาน:** HR, Admin และ Super admin (CEO)
- **ตารางใน ER:** REPORT\_TEMPLATE, REPORT\_ISSUE (หมวด E) · อ่านจาก ATTENDANCE, LEAVE\_REQUEST, LEAVE\_QUOTA

### Feature 14 · ตั้งค่าระบบและประวัติระบบ (System Settings & System History) · SYS

- **ความหมาย:** ที่เก็บค่าตัวเลขและกติกาที่ feature อื่นใช้ เช่น เวลาเข้าออกงาน เกณฑ์สาย จำนวนครั้งสายที่นับเป็นขาด นาทีที่แจ้งเตือน กำหนดอนุมัติ และประเภทลา (รวมลาคลอด) แต่ละค่าเป็น field ที่กรอกเองหรือเลือกได้ เก็บไว้ที่เดียวและแก้ได้จากหน้าเว็บ ไม่จำเป็นต้องแก้โค้ด นอกจากนี้ยังเก็บประวัติว่าผู้ใดแก้ไขสิ่งใดในระบบเมื่อใด (ข้อเสนอ)
- **ผู้ใช้งาน:** Super admin (CEO)
- **ตารางใน ER:** SYSTEM\_SETTING (หมวด A), LEAVE\_TYPE (หมวด D), AUDIT\_LOG (หมวด E)

## ภาพรวม ER Diagram

ภาพนี้รวมตารางของระบบไว้ในภาพเดียว (ภาพต้นฉบับมี 29 ตาราง ยังไม่รวม 2 ตารางที่เพิ่มเมื่อ 3 ธ.ค. ปัจจุบันรวม 32 ตาราง) เพื่อให้เห็นว่าข้อมูลทุกส่วนต่อกันอย่างไรก่อนจะลงรายละเอียด แต่ละกรอบสีคือหมวด A–E เดียวกับในหัวข้อ ER diagram ด้านล่าง หากต้องการดูทีละหมวดให้ไปที่รูปของหมวดนั้น หากต้องการทราบว่าแต่ละ field กรอกข้อมูลใดได้บ้างให้ดูหัวข้อ "รายละเอียด field ทุกตาราง"

- **หมวด A · องค์กรและการตั้งค่า (7 ตาราง):** บริษัท ทีม ตำแหน่ง สถานที่ทำงาน ปฏิทินวันหยุด และค่าตั้งต้นของระบบ
- **หมวด B · พนักงานและบัญชี (8 ตาราง):** EMPLOYEE เป็นศูนย์กลาง (หัวตารางสีน้ำเงิน) ต่อกับข้อมูลส่วนตัว การติดต่อ ที่อยู่ ผู้ติดต่อฉุกเฉิน บัญชี login, role และการทดลองงาน มาจากฟอร์มหน้า 1–2
- **หมวด C · การจ้างงาน (3 ตาราง):** สังกัดและการจ้างงาน (รวมเวลาเข้า–ออกงาน) มาจากฟอร์มหน้า 3 และประวัติการจ้างแต่ละรอบ
- **หมวด D · ลงเวลาและการลา (7 ตาราง):** ลงเวลา คำขอแก้เวลา ประเภทลา โควตา ใบลา ไฟล์แนบ และประวัติการอนุมัติ
- **หมวด E · ทรัพย์สิน แจ้งเตือน ประวัติระบบ และรายงาน (7 ตาราง):** ทรัพย์สินบริษัท คำขอยืม/คืน/เปลี่ยน ประวัติการใช้งานระบบ กติกาแจ้งเตือน แจ้งเตือนที่ส่งออก (อีเมล อนาคต LINE / Slack) template รายงาน และประวัติการออกรายงาน

**วิธีอ่านภาพ:** เส้นที่มีขีดตั้งคือฝั่ง 1 ส่วนตีนกาคือฝั่งที่มีได้หลายแถวและเป็นตารางที่เก็บ FK สีของชื่อคอลัมน์บอกชนิด key คือ PK สีส้ม FK สีน้ำเงิน UK สีม่วง ส่วนเครื่องหมาย \* คือข้อมูลที่ต้องเข้ารหัส ภาพในเอกสารเป็น PNG ถ้าต้องการซูมดูให้คมทุกระดับให้เปิดไฟล์ YesWeb\_ER\_full.pdf หรือ .svg

> ภาพ: ภาพรวม ER diagram ทั้ง 29 ตาราง แบ่งหมวด A–E (ภาพไม่ได้นำเข้ามาในไฟล์นี้ ดูในเอกสารต้นฉบับ)

## ER diagram

แบ่งเป็น 5 หมวด (A–E) รวม 32 ตาราง (ภาพรายหมวดในต้นฉบับอัปเดตเป็น 32 ตารางแล้ว) (พนักงานแยกเป็นหมวด B และ C เพราะมีจำนวนตารางมาก) กล่อง 1 กล่องคือ 1 ตาราง ส่วนบนเป็นชื่อตารางและความหมาย ส่วนล่างเป็นคอลัมน์ทั้งหมดพร้อม type ตัวสีเข้มคือ key (PK = id ของตาราง · FK = id ที่ชี้ไปอีกตาราง · UK = ห้ามซ้ำ) เส้นเชื่อมสองตาราง ฝั่งที่เป็นตีนกาคือฝั่งที่มีได้หลายแถวและเก็บ FK กล่องเส้นประคือตารางจากหมวดอื่นที่ดึงมาให้เห็นว่าเชื่อมกันที่จุดใด

> ภาพ: หมวด A · องค์กรและการตั้งค่า · 7 ตาราง (ภาพไม่ได้นำเข้ามาในไฟล์นี้ ดูในเอกสารต้นฉบับ)

> ภาพ: หมวด B · พนักงานและบัญชี · 8 ตาราง (ภาพไม่ได้นำเข้ามาในไฟล์นี้ ดูในเอกสารต้นฉบับ)

> ภาพ: หมวด C · การจ้างงาน · 2 ตาราง (ภาพไม่ได้นำเข้ามาในไฟล์นี้ ดูในเอกสารต้นฉบับ)

> ภาพ: หมวด D · ลงเวลาและการลา · 7 ตาราง (ภาพไม่ได้นำเข้ามาในไฟล์นี้ ดูในเอกสารต้นฉบับ)

> ภาพ: หมวด E · ทรัพย์สิน แจ้งเตือน และประวัติระบบ · 5 ตาราง (ภาพไม่ได้นำเข้ามาในไฟล์นี้ ดูในเอกสารต้นฉบับ)

**Type ที่ใช้ในรูป**

| Type | ความหมาย | ใช้กับ |
| --- | --- | --- |
| int | เลขจำนวนเต็ม | id ทุกตัว (PK / FK) จำนวนครั้ง ปี จำนวนวันทดลองงาน |
| numeric | เลขทศนิยม | จำนวนวันลา (ลาครึ่งวัน = 0.5) พิกัด GPS |
| varchar | ข้อความสั้น | ชื่อ รหัส อีเมล สถานะ ประเภท |
| text | ข้อความยาว | เหตุผล หมายเหตุ ที่อยู่ |
| date | วันที่ | วันเริ่มงาน วันเกิด วันหยุด วันลา |
| time | เวลาในวัน | เวลาเข้า-เลิกงาน เกณฑ์สาย |
| timestamp | วันและเวลา | เวลา check in / out เวลาอนุมัติ เวลาส่งอีเมล |
| boolean | ใช่ / ไม่ใช่ | เปิด-ปิด ยืนยันอีเมลแล้วหรือไม่ ลาประเภทนั้นนับวันหยุดหรือไม่ |

## รายละเอียด field ทุกตาราง

แต่ละตารางระบุว่าแต่ละ field เก็บข้อมูลใด กรอกข้อมูลใดได้บ้าง มีเงื่อนไขใด พร้อมตัวอย่างข้อมูล ตัวอย่างเป็นข้อมูลปลอม ทุก PK สร้างอัตโนมัติ และทุก field บังคับกรอก (NOT NULL) เว้นที่เขียนว่า NULL ได้

### หมวด A · องค์กรและการตั้งค่า (7 ตาราง)

#### COMPANY · หมวด A

*บริษัทแต่ละ branch บันทึกครั้งเดียวแล้วเลือกใช้ซ้ำในหน้า 3 ของฟอร์มพนักงาน*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| company\_id | int | PRIMARY KEY | 1 |
| name | varchar | ชื่อบริษัท แสดงเป็นตัวเลือกในฟอร์ม | บริษัท เยสเว็บ จำกัด |
| branch | varchar | ชื่อสาขา บริษัทเดียวมีได้หลาย branch | สำนักงานใหญ่ |
| address | text | ที่อยู่บริษัท ใช้กรอกอัตโนมัติ | 99 ถ.สุขุมวิท กรุงเทพฯ 10110 |
| phone | varchar | เบอร์บริษัท ใช้กรอกข้อมูลติดต่อที่ทำงาน | 02-123-4567 |

#### SYSTEM\_SETTING · หมวด A

*ค่าตั้งต้นของแต่ละบริษัท แก้ได้จากหน้าตั้งค่า ไม่ hard-code*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| setting\_id | int | PRIMARY KEY | 1 |
| company\_id | int | FK → COMPANY · UNIQUE (1 บริษัทมี 1 ชุด) | 1 |
| work\_start | time | เวลาเข้างาน | 09:30 |
| work\_end | time | เวลาเลิกงาน | 18:30 |
| late\_threshold | time | เข้าตั้งแต่เวลานี้ = ขาดครึ่งเช้าทันที · เวลาตายตัวเท่ากันทุกคน ไม่เลื่อนตาม work\_in\_time · หลังเวลานี้ยกเว้นได้เฉพาะเหตุสุดวิสัย **(ยืนยัน 3 ธ.ค.)** | 09:40 |
| late\_count\_limit | int | สาย (หลัง work\_in\_time ถึง 09:39:59) ครบกี่ครั้งนับเป็นขาดครึ่งเช้า 1 ครั้ง · นับสะสมรายปีปฏิทิน **(ยืนยัน 3 ธ.ค.)** | 3 |
| reminder\_minutes | int | เตือน check in ก่อนเข้างานกี่นาที นับถอยจาก work\_in\_time ของแต่ละคน (ไม่เตือน check out) **(ยืนยัน 3 ธ.ค.)** | 10 |
| checkin\_open\_time | time | เวลาแรกที่ระบบรับ check in ก่อนหน้านี้ปฏิเสธ · เป็นขอบล่างของ work\_in\_time **(เพิ่ม 3 ธ.ค.)** | 08:30 |
| half\_day\_split | time | เวลาแบ่งครึ่งเช้า / ครึ่งบ่าย **(เพิ่ม 3 ธ.ค.)** | 12:30 |
| approval\_deadline\_days | int | ต้องอนุมัติคำขอลาและแก้เวลาก่อนสิ้นเดือนกี่วัน **(เพิ่ม 3 ธ.ค.)** | 3 |
| carry\_over\_until | varchar | วันสุดท้ายที่ใช้พักร้อนยกมาได้ รูปแบบ MM-DD **(เพิ่ม 3 ธ.ค.)** · ยังไม่ทราบค่าจริง | 03-31 |
| pre\_probation\_days | int | จำนวนวันทดลองช่วงแรกของคนต่างชาติ · 1–365 **(เพิ่ม 9 ธ.ค. ตาม จ.1 ข้อ A5)** | 15 |
| pre\_probation\_alert\_days | int | แจ้ง HR ก่อนครบช่วงแรกกี่วัน · ต้องน้อยกว่า pre\_probation\_days **(เพิ่ม 9 ธ.ค.)** | 5 |
| probation\_days | int | จำนวนวันทดลองงาน · 1–365 **(เพิ่ม 9 ธ.ค.)** | 119 |
| probation\_alert\_days | int | แจ้ง HR ก่อนครบทดลองงานกี่วัน · ต้องน้อยกว่า probation\_days **(เพิ่ม 9 ธ.ค.)** | 20 |

ค่าทดลองงานมีผลกับรอบที่เริ่มหลังบันทึก รอบที่เริ่มไปแล้วใช้จำนวนวันที่เก็บไว้ใน PROBATION.days

#### HOLIDAY\_CALENDAR · หมวด A

*ปฏิทินวันหยุดรายปี 1 บริษัทมีได้หลายปฏิทินต่อปี นำเข้าจาก Excel template ที่จัดทำขึ้นสำหรับบริษัท และเตรียมของปีหน้าไว้ก่อนสิ้นปี*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| calendar\_id | int | PRIMARY KEY | 1 |
| company\_id | int | FK → COMPANY | 1 |
| name | varchar | ชื่อปฏิทิน ให้เลือกในหน้า 3 ของฟอร์มพนักงาน **(เพิ่ม 3 ธ.ค.)** | ปฏิทินสำนักงาน |
| year | int | ปี ค.ศ. · UNIQUE คู่กับ company\_id + name **(เพิ่ม 3 ธ.ค.)** | 2027 |
| status | varchar | draft (template ปีหน้า) / active / archived · สิ้นปีระบบเปลี่ยน draft ของปีใหม่เป็น active **(เพิ่ม 3 ธ.ค.)** | draft |
| source\_file | varchar | ชื่อไฟล์ Excel template ที่ HR นำเข้า | holidays\_2027.xlsx |

#### HOLIDAY · หมวด A

*วันหยุดแต่ละวันในปฏิทิน*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| holiday\_id | int | PRIMARY KEY | 15 |
| calendar\_id | int | FK → HOLIDAY\_CALENDAR | 1 |
| holiday\_date | date | วันหยุด · ห้ามซ้ำในปฏิทินเดียวกัน | 2027-04-13 |
| name | varchar | ชื่อวันหยุด | วันสงกรานต์ |
| type | varchar | public (วันหยุดราชการ) / substitute (วันหยุดชดเชย) / company (วันหยุดของบริษัท) **(เพิ่ม 8 ธ.ค. ตาม ADR-0007)** | public |
| source | varchar | google (นำเข้าอัตโนมัติ) / manual (HR เพิ่มหรือแก้เอง) · การนำเข้าซ้ำแทนที่เฉพาะแถว google **(เพิ่ม 8 ธ.ค. ตาม ADR-0007)** | google |
| thai_holiday_id | int | FK → รายการวันสำคัญของไทย (`thai_holidays`) · NULL เมื่อ HR เพิ่มเอง **(เพิ่ม 8 ธ.ค. ตาม ADR-0007)** | 3 |

#### OFFICE\_LOCATION · หมวด A

*สถานที่ทำงานและจุดที่ check in ได้*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| location\_id | int | PRIMARY KEY | 1 |
| company\_id | int | FK → COMPANY | 1 |
| name | varchar | ชื่อจุด check in **(เพิ่ม 3 ธ.ค.)** | สำนักงานใหญ่ ชั้น 5 |
| wifi\_name | varchar | ชื่อ Wi‑Fi ใช้เป็นป้ายกำกับเท่านั้น ไม่ใช้ตรวจ · NULL ได้ **(เพิ่ม 3 ธ.ค.)** | YesWeb-Office |
| wifi\_ip | varchar | IP สาธารณะของ Wi‑Fi บริษัท ใช้ตรวจตอน check in · Super admin แก้ได้เมื่อ IP เปลี่ยน | 203.0.113.10 |
| latitude | numeric | ละติจูดจุดกลาง | 13.7563 |
| longitude | numeric | ลองจิจูดจุดกลาง | 100.5018 |
| radius\_m | int | รัศมีที่ check in ได้ (เมตร) · DEFAULT 100 · ระบบคำนวณระยะจากพิกัดผู้ใช้ถึงจุดกลางแล้วเทียบกับค่านี้ · Super admin แก้ได้ และต้องอ่านค่าจากฐานข้อมูลทุกครั้งที่ check in **(แก้ 3 ธ.ค.)** | 100 |

#### POSITION · หมวด A

*ตำแหน่งงานที่บริษัทมี บันทึกครั้งเดียวแล้วเลือกใช้ในหน้า 3 ของฟอร์มพนักงาน*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| position\_id | int | PRIMARY KEY | 7 |
| company\_id | int | FK → COMPANY | 1 |
| name | varchar | ชื่อตำแหน่ง | Web Developer |

#### TEAM · หมวด A

*สังกัด / ทีม ใช้ตรวจสอบการลาซ้อนและกำหนด Lead*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| team\_id | int | PRIMARY KEY | 3 |
| company\_id | int | FK → COMPANY | 1 |
| lead\_employee\_id | int | FK → EMPLOYEE · Lead ของทีม · NULL ได้ | 12 |
| name | varchar | ชื่อสังกัด / ทีม | ทีม Dev |

### หมวด B · พนักงานและบัญชี (8 ตาราง)

#### EMPLOYEE · หมวด B

*แกนกลางของพนักงาน ตารางอื่นทุกตารางชี้มาที่ employee\_id*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| employee\_id | int | PRIMARY KEY | 23 |
| employee\_code | varchar | UNIQUE ทั้งระบบ (ใช้ร่วมกันทั้ง 2 บริษัท) · ระบบสร้างให้อัตโนมัติ: YES + เลขสุ่ม 3 หลัก สุ่มใหม่ถ้าซ้ำกับรหัสใดก็ตามรวมของผู้ลาออก (รองรับได้ 1,000 รหัส) · ไม่นำรหัสของผู้ลาออกไปให้คนอื่น ผู้ที่กลับมาร่วมงานใช้แถวและรหัสเดิม **(แก้ 3 ธ.ค.)** | YES482 |
| status | varchar | active / resigned · ลาออกแล้วซ่อนจากรายชื่อ แต่ไม่ลบแถว · กลับมาร่วมงานให้เปลี่ยนกลับเป็น active และเพิ่มแถวใหม่ใน EMPLOYMENT\_PERIOD | active |

#### EMPLOYEE\_PROFILE · หมวด B

*หน้า 1 ของฟอร์ม ข้อมูลพนักงาน · 1 ต่อ 1 กับ EMPLOYEE*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| profile\_id | int | PRIMARY KEY | 23 |
| employee\_id | int | FK → EMPLOYEE · UNIQUE | 23 |
| nationality\_type | varchar | thai / foreign · กำหนดทดลองงาน 119 / 15 วัน | thai |
| title\_prefix | varchar | นาย / นาง / นางสาว / Mr. / Ms. / Mrs. | นาย |
| first\_name\_th | varchar | ชื่อภาษาไทย | สมชาย |
| last\_name\_th | varchar | นามสกุลภาษาไทย | ใจดี |
| first\_name\_en | varchar | ชื่อภาษาอังกฤษ | Somchai |
| last\_name\_en | varchar | นามสกุลภาษาอังกฤษ | Jaidee |
| nickname\_th | varchar | ชื่อเล่นภาษาไทย · NULL ได้ | ชาย |
| nickname\_en | varchar | ชื่อเล่นภาษาอังกฤษ · NULL ได้ | Chai |
| birth\_date | date | ใช้แจ้งเตือนวันเกิดล่วงหน้า 2 วัน | 1998-05-12 |
| gender | varchar | male / female / other | male |
| national\_id | varchar | เลขบัตรประชาชน 13 หลัก · เข้ารหัส · บังคับเมื่อ nationality\_type = thai | 1-1234-56789-01-2 |
| national\_id\_hash | varchar | HMAC ของเลขบัตรสำหรับตรวจซ้ำ · UNIQUE · NULL เมื่อเป็นคนต่างชาติ **(เพิ่ม 3 ธ.ค.)** | (ค่า hash) |
| passport\_no | varchar | เลขหนังสือเดินทาง · เข้ารหัส · บังคับเมื่อ nationality\_type = foreign | AA1234567 |

เหตุผลที่แยก `national_id_hash`: การเข้ารหัสของ Laravel ให้ค่าไม่ซ้ำกันทุกครั้งแม้ข้อความเดิม จึงตั้ง UNIQUE หรือค้นหาบนคอลัมน์ที่เข้ารหัสไม่ได้ ต้องตรวจซ้ำผ่าน hash ที่ใช้คีย์แยกแทน

#### USER\_ACCOUNT · หมวด B

*บัญชี login · อีเมลบริษัทจากหน้า 2 ของฟอร์ม เป็นชื่อผู้ใช้*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| user\_id | int | PRIMARY KEY | 23 |
| employee\_id | int | FK → EMPLOYEE · UNIQUE | 23 |
| role\_id | int | FK → ROLE | 5 |
| email | varchar | UNIQUE · อีเมลโดเมนบริษัทเท่านั้น · ใช้ login | somchai@yesweb.com |
| password\_hash | varchar | เก็บแบบ hash เท่านั้น ห้ามเก็บรหัสจริง · NULL จนกว่าจะตั้งรหัส · ใน migration ใช้ชื่อคอลัมน์ `password` ของ Laravel **(แก้ 3 ธ.ค.)** | $2b$12$… |
| email\_verified | boolean | true เมื่อยืนยันอีเมลแล้ว · ใน migration ใช้ `email_verified_at` (timestamp, NULL = ยังไม่ยืนยัน) ของ Laravel เพื่อรู้วันที่ยืนยันด้วย **(แก้ 3 ธ.ค.)** | true |
| is\_active | boolean | false = ปิดบัญชี login ไม่ได้ · DEFAULT true | true |

#### ROLE · หมวด B

*สิทธิ์ 5 แบบ ค่าคงที่ตั้งไว้ตอนติดตั้งระบบ*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| role\_id | int | PRIMARY KEY | 3 |
| code | varchar | UNIQUE · SA / ADMIN / HR / LEAD / EMP | HR |
| name | varchar | ชื่อที่แสดง | HR (Manager) |

#### EMPLOYEE\_CONTACT · หมวด B

*หน้า 2 ข้อมูลสำนักงานและข้อมูลติดต่อส่วนตัว · 1 ต่อ 1 กับ EMPLOYEE*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| emp\_contact\_id | int | PRIMARY KEY | 23 |
| employee\_id | int | FK → EMPLOYEE · UNIQUE | 23 |
| work\_phone | varchar | เบอร์ที่ทำงาน · NULL ได้ | 02-123-4567 ต่อ 105 |
| personal\_email | varchar | อีเมลส่วนตัว | somchai@gmail.com |
| personal\_phone | varchar | เบอร์มือถือ | 081-234-5678 |
| line\_id | varchar | LINE ID · NULL ได้ | somchai.j |

#### EMPLOYEE\_ADDRESS · หมวด B

*หน้า 2 ที่อยู่ · 1 คนมี 2 แถว: ทะเบียนบ้าน และปัจจุบัน*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| address\_id | int | PRIMARY KEY | 45 |
| employee\_id | int | FK → EMPLOYEE | 23 |
| address\_type | varchar | registered (ทะเบียนบ้าน) / current (ปัจจุบัน) · UNIQUE คู่กับ employee\_id | registered |
| country | varchar | ประเทศ · ฟอร์มให้กรอกเฉพาะที่อยู่ปัจจุบัน ทะเบียนบ้านใช้ Thailand | Thailand |
| address\_line | text | บ้านเลขที่ หมู่ ซอย ถนน | 12/3 ซ.สุขุมวิท 21 |
| subdistrict | varchar | แขวง / ตำบล | คลองเตยเหนือ |
| district | varchar | เขต / อำเภอ | วัฒนา |
| province | varchar | จังหวัด | กรุงเทพมหานคร |
| postal\_code | varchar | รหัสไปรษณีย์ (เก็บเป็นข้อความ เผื่อต่างประเทศ) | 10110 |

#### EMERGENCY\_CONTACT · หมวด B

*หน้า 2 ผู้ติดต่อกรณีฉุกเฉิน*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| contact\_id | int | PRIMARY KEY | 31 |
| employee\_id | int | FK → EMPLOYEE | 23 |
| first\_name | varchar | ชื่อ | สมหญิง |
| last\_name | varchar | นามสกุล | ใจดี |
| relationship | varchar | ความสัมพันธ์ เช่น บิดา มารดา คู่สมรส | มารดา |
| phone | varchar | เบอร์โทร | 089-876-5432 |

#### PROBATION · หมวด B

*ทดลองงาน · สถานะกรอกในหน้า 3 ของฟอร์ม ใช้คู่กับประเภทพนักงาน "พนักงานทดลองงาน" ระบบคำนวณวันที่และแจ้งเตือนก่อนครบกำหนดโดยอัตโนมัติ · คนไทยมี 1 แถว คนต่างชาติมีได้ 2 แถว (15 วัน แล้ว 119 วัน)*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| probation\_id | int | PRIMARY KEY | 23 |
| employee\_id | int | FK → EMPLOYEE | 23 |
| period\_id | int | FK → EMPLOYMENT\_PERIOD · รอบการจ้างที่ทดลองงานนี้สังกัด **(เพิ่ม 3 ธ.ค.)** | 30 |
| stage | varchar | pre\_probation (คนต่างชาติ 15 วัน) / probation (119 วัน) · UNIQUE คู่กับ period\_id (เดิมคู่กับ employee\_id ซึ่งรองรับการกลับมาร่วมงานไม่ได้) **(แก้ 3 ธ.ค.)** | probation |
| status | varchar | in\_probation (ทดลองงาน) / passed (ผ่าน) / failed (ไม่ผ่าน) · ไม่มีการขยายเวลาทดลองงาน | in\_probation |
| days | int | 15 (stage = pre\_probation) / 119 (stage = probation) · นับทุกวันรวมวันหยุด · คัดลอกจาก SYSTEM\_SETTING ตอนเริ่มรอบ **(แก้ 9 ธ.ค.)** | 119 |
| start\_date | date | = start\_date ของรอบการจ้างใน EMPLOYMENT\_PERIOD · รอบ 119 วันของคนต่างชาติเริ่มวันถัดจากผ่านช่วง 15 วัน **(แก้ 3 ธ.ค.)** | 2027-01-04 |
| end\_date | date | วันครบทดลองงาน (นับวันเริ่มเป็นวันที่ 1) | 2027-05-02 |
| alert\_date | date | end\_date − 20 วัน (stage = probation) / − 5 วัน (stage = pre\_probation) · วันที่ส่งแจ้งเตือน **(แก้ตัวอย่าง 9 ธ.ค. จาก 2027-04-13 ซึ่งเป็น − 19 วัน)** | 2027-04-12 |
| result | varchar | ผลประเมินหรือหมายเหตุ · NULL จนกว่าจะประเมิน | ผ่าน |
| alerted\_at | datetime | เวลาที่ส่งอีเมลแจ้ง HR แล้ว · NULL = ยังไม่ส่ง ใช้กันส่งซ้ำ **(เพิ่ม 9 ธ.ค.)** | 2027-04-12 08:00 |

### หมวด C · การจ้างงาน (3 ตาราง)

#### EMPLOYEE\_ORG · หมวด C

*หน้า 3 ข้อมูลองค์กร · 1 ต่อ 1 กับ EMPLOYEE*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| org\_id | int | PRIMARY KEY | 23 |
| employee\_id | int | FK → EMPLOYEE · UNIQUE | 23 |
| company\_id | int | FK → COMPANY · เลือกบริษัทที่บันทึกไว้ ระบบกรอกข้อมูลติดต่อที่ทำงานให้ · พนักงาน 1 คนสังกัดได้ 1 บริษัท (employee\_id เป็น UNIQUE) **(ยืนยัน 3 ธ.ค.)** | 1 |
| team\_id | int | FK → TEAM · สังกัด | 3 |
| position\_id | int | FK → POSITION · ตำแหน่ง | 7 |
| location\_id | int | FK → OFFICE\_LOCATION · สถานที่ทำงาน | 1 |
| job\_level | varchar | ระดับตำแหน่ง เลือก 1 ใน 5 ระดับเดียวกับตาราง Role ใน Feature 1: ผู้บังคับบัญชา / CEO · ผู้อำนวยการ / Director · ผู้จัดการ / Manager · หัวหน้าทีม / Team Lead · พนักงาน | หัวหน้าทีม / Team Lead |
| start\_date | date | วันเริ่มงาน · ใช้นับทดลองงานและอายุงาน | 2027-01-04 |

#### EMPLOYMENT · หมวด C

*หน้า 3 ข้อมูลการจ้างงาน · 1 ต่อ 1 กับ EMPLOYEE*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| employment\_id | int | PRIMARY KEY | 23 |
| employee\_id | int | FK → EMPLOYEE · UNIQUE | 23 |
| supervisor\_id | int | FK → EMPLOYEE · ผู้บังคับบัญชา / CEO | 2 |
| calendar\_id | int | FK → HOLIDAY\_CALENDAR · ปฏิทินวันหยุดที่ใช้ | 1 |
| employee\_type | varchar | ประเภทพนักงาน (พนักงานประจำ/พนักงานพาร์ตไทม์/พนักงานทดลองงาน/นักศึกษาฝึกงาน/พนักงานสัญญาจ้าง) · พนักงานทดลองงานใช้คู่กับตาราง PROBATION เพื่อเก็บช่วงทดลองงานและแจ้งเตือน | พนักงานประจำ |
| employment\_type | varchar | ประเภทการจ้าง (รายชั่วโมง/รายวัน/รายเดือน) | รายเดือน |
| manpower\_type | varchar | ประเภทกำลังคน (ใหม่/ทดแทน) | ใหม่ |
| contract\_end\_date | date | วันสิ้นสุดสัญญาจ้าง · NULL = ไม่มีกำหนด | 2027-12-31 |
| license\_no | varchar | เลขที่ใบขับขี่ · เข้ารหัส · NULL ได้ | 12345678 |
| work\_in\_time | time | บันทึกเวลาเข้างานของพนักงานคนนี้ ใช้คิดสาย (สายเริ่มที่ work\_in\_time + 1 วินาที) · DEFAULT 09:30 เท่าเวลางานบริษัท · กำหนดได้ระหว่าง SYSTEM\_SETTING.checkin\_open\_time (08:30) ถึง work\_start (09:30) · เป็นที่เดียวที่เก็บเวลางานรายคน (ตัด shift\_start / shift\_end ออกจาก EMPLOYEE\_ORG แล้ว) **(แก้ 3 ธ.ค.)** | 09:30 |
| work\_out\_time | time | บันทึกเวลาออกงานของพนักงานคนนี้ · DEFAULT 18:30 เท่าเวลางานบริษัท | 18:30 |

#### EMPLOYMENT\_PERIOD · หมวด C **(เพิ่ม 3 ธ.ค.)**

*ประวัติการจ้างแต่ละรอบ · 1 คนมีได้หลายแถว ใช้เมื่อผู้ลาออกกลับมาร่วมงาน เพื่อไม่ให้ข้อมูลรอบเดิมถูกเขียนทับ*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| period\_id | int | PRIMARY KEY | 30 |
| employee\_id | int | FK → EMPLOYEE | 23 |
| company\_id | int | FK → COMPANY · บริษัทในรอบนั้น | 1 |
| start\_date | date | วันเริ่มงานของรอบนั้น | 2027-01-04 |
| end\_date | date | วันสิ้นสุดการจ้าง · NULL = รอบปัจจุบัน · มีแถวที่ end\_date เป็น NULL ได้เพียง 1 แถวต่อคน | NULL |
| end\_reason | varchar | resigned / contract\_end / probation\_failed / terminated · NULL ระหว่างจ้าง | NULL |

การกลับมาร่วมงานนับเป็นรอบใหม่ไม่รวมกับรอบก่อน (ยืนยัน 3 ธ.ค. 2569): สร้าง PROBATION ใหม่ผูกกับ `period_id` ของรอบใหม่ และนับอายุงานสำหรับพักร้อน 6 วันจาก `start_date` ของรอบปัจจุบัน

EMPLOYEE\_ORG และ EMPLOYMENT ยังเก็บเฉพาะข้อมูลรอบปัจจุบัน ส่วน `EMPLOYEE_ORG.start_date` ต้องตรงกับ `start_date` ของรอบที่ `end_date` เป็น NULL

### หมวด D · ลงเวลาและการลา (7 ตาราง)

#### ATTENDANCE · หมวด D

*ลงเวลา 1 แถวต่อคนต่อวัน*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| attendance\_id | int | PRIMARY KEY | 812 |
| employee\_id | int | FK → EMPLOYEE | 23 |
| location\_id | int | FK → OFFICE\_LOCATION · จุดที่ check in · NULL ได้ | 1 |
| work\_date | date | UNIQUE คู่กับ employee\_id | 2027-03-01 |
| check\_in | timestamp | ต้องต่อ Wi‑Fi บริษัทและอยู่ในรัศมี GPS · รับตั้งแต่ checkin\_open\_time (08:30) **(เพิ่ม 3 ธ.ค.)** · NULL = ยังไม่ check in · บันทึกตามเวลาในแอป | 2027-03-01 09:34 |
| check\_out | timestamp | ไม่บังคับ · NULL ได้ | 2027-03-01 18:35 |
| ip\_address | varchar | IP ตอน check in | 203.0.113.10 |
| status | varchar | on\_time (≤ work\_in\_time) / late (work\_in\_time + 1 วินาที ถึง 09:39:59) / absent\_half\_morning (≥ 09:40:00 เท่ากันทุกคน) · เทียบระดับวินาที · ตัวอย่างเข้างาน 09:30: สาย 09:30:01–09:39:59 **(เพิ่ม 3 ธ.ค.)** | late |
| exception\_note | text | HR ยกเว้นการสายรายกรณี · หากเข้าหลัง 09:40 ยกเว้นได้เฉพาะเหตุสุดวิสัย และต้องกรอกเหตุผล **(แก้ 3 ธ.ค.)** · NULL ได้ | พาลูกไปโรงพยาบาล |

#### TIME\_CORRECTION · หมวด D

*คำขอแก้เวลา ส่งไปหน้ารออนุมัติ*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| correction\_id | int | PRIMARY KEY | 57 |
| attendance\_id | int | FK → ATTENDANCE | 812 |
| approver\_id | int | FK → USER\_ACCOUNT · NULL ระหว่างรออนุมัติ | 2 |
| new\_check\_in | timestamp | เวลาเข้าที่ขอแก้ · NULL ได้ | 2027-03-01 09:25 |
| new\_check\_out | timestamp | เวลาออกที่ขอแก้ · NULL ได้ | NULL |
| reason | text | เหตุผล | ลืมบันทึก check in |
| status | varchar | pending / approved / rejected | pending |

#### LEAVE\_TYPE · หมวด D

*ประเภทลาและกติกาของแต่ละประเภท*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| leave\_type\_id | int | PRIMARY KEY | 2 |
| name | varchar | UNIQUE · ลาป่วย / ลากิจ / พักร้อน ฯลฯ | ลาป่วย |
| team\_overlap\_ok | boolean | true = ลาซ้อนกับคนในทีมได้ (ลาป่วย) | true |
| cert\_required\_days | int | ลาติดกันกี่วันต้องแนบใบรับรองแพทย์ · NULL = ไม่ต้องแนบ | 3 |
| default\_days | numeric | โควตาตั้งต้นต่อปี | 3 (ลากิจ) |
| probation\_exempt | boolean | true = ใช้ได้ระหว่างทดลองงานโดยไม่ต้องรอผ่านโปร · DEFAULT false **(เพิ่ม 3 ธ.ค.)** | true (ลาคลอด) |
| counts\_holidays | boolean | true = วันหยุดในช่วงลานับเป็นวันลาด้วย (ลาคลอดตามกฎหมายแรงงาน) · DEFAULT false **(เพิ่ม 3 ธ.ค.)** | true (ลาคลอด) |

ข้อมูลตั้งต้น (seed): พักร้อน, ลากิจ, ลาป่วย และลาคลอด **(เพิ่ม 3 ธ.ค.)** · ลาคลอด `default_days` = 120, `probation_exempt` = true, `counts_holidays` = true และ `team_overlap_ok` = true (ยืนยัน 3 ธ.ค. 2569) · ตัด `is_paid` ออกแล้ว เพราะระบบไม่มีการเงินเกี่ยวข้อง

#### LEAVE\_QUOTA · หมวด D

*ยอดวันลาของแต่ละคน แยกตามประเภทและปี*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| quota\_id | int | PRIMARY KEY | 140 |
| employee\_id | int | FK → EMPLOYEE | 23 |
| leave\_type\_id | int | FK → LEAVE\_TYPE · UNIQUE คู่กับ employee\_id + year | 3 |
| year | int | ปีของโควตา · รีเซ็ต 31 ธ.ค. 23:59:59 | 2027 |
| entitled\_days | numeric | สิทธิ์ทั้งปี · 0 ระหว่างทดลองงาน ยกเว้นประเภทที่ probation\_exempt = true | 6 |
| used\_days | numeric | ใช้ไปแล้ว · ลาครึ่งวัน = 0.5 · DEFAULT 0 | 1.5 |
| carried\_days | numeric | ยกมาจากปีก่อน (พักร้อน) · ใช้ได้ถึง SYSTEM\_SETTING.carry\_over\_until แล้วหมดสิทธิ์ ไม่สะสมข้ามปี · DEFAULT 0 | 0 |
| source | varchar | auto (ระบบสร้าง) / manual (HR เพิ่มด้วยตนเอง) | auto |

#### LEAVE\_REQUEST · หมวด D

*ใบลา ส่งไปหน้ารออนุมัติ*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| leave\_request\_id | int | PRIMARY KEY | 152 |
| employee\_id | int | FK → EMPLOYEE | 23 |
| leave\_type\_id | int | FK → LEAVE\_TYPE | 2 |
| approver\_id | int | FK → USER\_ACCOUNT · NULL ระหว่างรออนุมัติ | 2 |
| start\_date | date | วันเริ่มลา | 2027-03-10 |
| end\_date | date | วันสิ้นสุด · ต้องไม่ก่อน start\_date | 2027-03-10 |
| period | varchar | full / am (9.30–12.30) / pm (12.30–18.30) | am |
| reason | text | เหตุผลการลา | ไปธุระส่วนตัว |
| reason\_edit\_count | int | แก้เหตุผลได้สูงสุด 1 ครั้ง · DEFAULT 0 | 0 |
| status | varchar | pending / need\_reason / approved / rejected / cancelled · cancelled = พนักงานยกเลิกก่อนพิจารณา หรือระบบยกเลิกเมื่อยื่นเต็มวันแทน **(เพิ่ม 10 ธ.ค. จาก A3)** | pending |
| days | numeric | จำนวนวันที่หักตอนยื่น (ไม่นับเสาร์-อาทิตย์และวันหยุด ยกเว้น counts\_holidays) · NULL = ใบที่ยื่นก่อนมีคอลัมน์นี้ ระบบคำนวณจากปฏิทินแทน **(เพิ่ม 10 ธ.ค. จาก A3)** | 1.5 |
| original\_period | varchar | ลาครึ่งวันกลับไม่ทัน: period ของใบครึ่งวันเดิมที่ใบเต็มวันนี้ยื่นแทน · NULL = ใบปกติ **(เพิ่ม 10 ธ.ค. จาก A3)** | am |
| period\_change\_reason | text | เหตุผลที่เปลี่ยนจากครึ่งวันเป็นเต็มวัน · บังคับเมื่อมี original\_period **(เพิ่ม 10 ธ.ค. จาก A3)** | ไข้ขึ้นช่วงบ่าย |

ยื่นลาได้ทั้งปีปัจจุบันและปีหน้า โดยใบหนึ่งต้องอยู่ในปีเดียว และใช้ LEAVE\_QUOTA ของปีนั้น ระบบสร้างโควตาของปีหน้าเมื่อมีการใช้ครั้งแรก **(ตกลง 10 ธ.ค. จาก A12)**

#### ATTACHMENT · หมวด D

*ไฟล์แนบของใบลา*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| attachment\_id | int | PRIMARY KEY | 9 |
| leave\_request\_id | int | FK → LEAVE\_REQUEST | 152 |
| file\_url | varchar | ที่เก็บไฟล์ · เข้ารหัสและจำกัดสิทธิ์ดู | …/medcert\_152.pdf |
| uploaded\_at | timestamp | เวลาอัปโหลด · DEFAULT now() | 2027-03-11 10:00 |

#### APPROVAL\_LOG · หมวด D

*ประวัติทุกขั้นของคำขอลา แก้เวลา และทรัพย์สิน*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| log\_id | int | PRIMARY KEY | 301 |
| actor\_id | int | FK → USER\_ACCOUNT · ผู้ดำเนินการ | 2 |
| request\_type | varchar | leave / time\_correction / asset | leave |
| request\_id | int | id ของคำขอในตารางตาม request\_type (ไม่มี FK constraint ตรง) | 152 |
| action | varchar | approve / reject / ask\_reason | approve |
| comment | text | ความเห็น · NULL ได้ | อนุมัติ |
| acted\_at | timestamp | DEFAULT now() | 2027-03-09 16:20 |

### หมวด E · ทรัพย์สิน แจ้งเตือน ประวัติระบบ และรายงาน (7 ตาราง)

#### ASSET · หมวด E

*ทรัพย์สินบริษัทพร้อม QR*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| asset\_id | int | PRIMARY KEY | 42 |
| asset\_code | varchar | UNIQUE · เลขประจำทรัพย์สิน ใช้สร้าง QR | AST-0042 |
| company\_id | int | FK → COMPANY | 1 |
| holder\_id | int | FK → EMPLOYEE · ผู้ถือครอง · NULL = อยู่คลัง | 23 |
| name | varchar | ชื่อทรัพย์สิน | MacBook Pro 14 |
| type | varchar | ประเภท | Notebook |
| status | varchar | available / in\_use / repair / retired | in\_use |
| condition | varchar | สภาพ | ดี |
| warranty\_end | date | วันหมดประกัน · NULL ได้ | 2028-06-30 |

#### ASSET\_REQUEST · หมวด E

*คำขอยืม คืน เปลี่ยน ให้ HR, Admin หรือ Super admin อนุมัติ*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| asset\_request\_id | int | PRIMARY KEY | 18 |
| asset\_id | int | FK → ASSET | 42 |
| employee\_id | int | FK → EMPLOYEE · ผู้ยื่น | 23 |
| approver\_id | int | FK → USER\_ACCOUNT · NULL ระหว่างรออนุมัติ | 3 |
| type | varchar | borrow / return / change (เปลี่ยน = คืนชิ้นเดิมแล้วยืมชิ้นใหม่) | change |
| reason | text | เหตุผล | จอเดิมเสีย |
| status | varchar | pending / approved / rejected | pending |

#### AUDIT\_LOG · หมวด E

*ประวัติว่าผู้ใดแก้ไขสิ่งใดในระบบ (ข้อเสนอ)*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| audit\_id | int | PRIMARY KEY | 5012 |
| user\_id | int | FK → USER\_ACCOUNT · ผู้กระทำ · NULL = ระบบ | 3 |
| company\_id | int | FK → COMPANY · บริษัทของข้อมูลที่ถูกแก้ ใช้กับคอลัมน์บริษัทในหน้าประวัติระบบ · NULL ได้ **(เพิ่ม 8 ธ.ค.)** | 1 |
| action | varchar | create / update / delete | update |
| target\_table | varchar | ชื่อตารางตาม ER เช่น USER\_ACCOUNT | EMPLOYEE\_ORG |
| target\_id | int | id ของแถวที่ถูกแก้ | 23 |
| old\_values | json | ค่าก่อนแก้ (เฉพาะฟิลด์ที่เปลี่ยน) ใช้กับปุ่ม "ดู Diff ก่อน–หลัง" · NULL ได้ **(เพิ่ม 8 ธ.ค.)** | {"role": "EMP"} |
| new\_values | json | ค่าหลังแก้ · NULL ได้ **(เพิ่ม 8 ธ.ค.)** | {"role": "LEAD"} |
| reason | text | เหตุผล เช่น การแต่งตั้ง Admin / Super admin (บังคับ) หรือการยกเว้นสาย · NULL ได้ **(เพิ่ม 8 ธ.ค.)** | เลื่อนตำแหน่ง |
| acted\_at | timestamp | DEFAULT now() · แถวที่บันทึกแล้วแก้หรือลบไม่ได้ | 2027-03-02 11:05 |

#### NOTIFICATION\_SETTING · หมวด E

*กติกาแจ้งเตือนแต่ละเรื่อง*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| setting\_id | int | PRIMARY KEY | 4 |
| event | varchar | UNIQUE · check\_in\_reminder / pending\_approval / approval\_deadline **(เพิ่ม 3 ธ.ค.)** / probation\_due / pre\_probation\_due **(เพิ่ม 3 ธ.ค.)** / birthday | birthday |
| recipient\_role | varchar | role ที่ได้รับ | HR, SA |
| lead\_time | int | ส่งล่วงหน้า (วัน หรือนาทีตาม event) | 2 |
| enabled | boolean | เปิด / ปิด · DEFAULT true | true |

#### NOTIFICATION · หมวด E

*แจ้งเตือนที่ส่งออกไปแล้ว ตอนนี้เป็นอีเมล อนาคตเพิ่ม LINE / Slack ได้*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| notification\_id | int | PRIMARY KEY | 9001 |
| user\_id | int | FK → USER\_ACCOUNT · ผู้รับ | 3 |
| setting\_id | int | FK → NOTIFICATION\_SETTING | 4 |
| subject | varchar | หัวข้อข้อความ | อีก 2 วันวันเกิดคุณสมชาย |
| ref\_type | varchar | ตารางที่เกี่ยวข้อง | EMPLOYEE |
| ref\_id | int | id ที่เกี่ยวข้อง | 23 |
| sent\_at | timestamp | เวลาส่ง | 2027-05-10 08:00 |
| channel | varchar | ช่องทางที่ส่ง · email (ตอนนี้) · อนาคตเพิ่ม line / slack · DEFAULT email | email |

#### REPORT\_TEMPLATE · หมวด E **(เพิ่ม 3 ธ.ค.)**

*template รายงานรายเดือนที่สร้างไว้ก่อน ระบบนำข้อมูลรายเดือนไปกรอกลง template (แทนการสรุปด้วย AI)*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| template\_id | int | PRIMARY KEY | 1 |
| company\_id | int | FK → COMPANY | 1 |
| name | varchar | ชื่อ template | รายงานเวลาทำงานรายเดือน |
| report\_type | varchar | leave\_summary / attendance | attendance |
| file\_path | varchar | ไฟล์ Excel template | templates/attendance\_v1.xlsx |
| is\_active | boolean | template ที่ใช้อยู่ · DEFAULT true | true |

#### REPORT\_ISSUE · หมวด E **(เพิ่ม 3 ธ.ค.)**

*ประวัติการออกรายงานแต่ละเดือน ใช้แสดงสถานะการออกรายงาน*

| Column / Field | Type | Constraint / Notes | Example |
| --- | --- | --- | --- |
| issue\_id | int | PRIMARY KEY | 12 |
| company\_id | int | FK → COMPANY | 1 |
| template\_id | int | FK → REPORT\_TEMPLATE | 1 |
| period | varchar | เดือนของรายงาน YYYY-MM · UNIQUE คู่กับ company\_id + template\_id | 2027-03 |
| issued\_by | int | FK → USER\_ACCOUNT · ผู้ออกรายงาน | 3 |
| file\_path | varchar | ไฟล์ที่สร้างแล้ว · จำกัดสิทธิ์ดู | reports/2027-03\_attendance.xlsx |
| issued\_at | timestamp | ออกได้เมื่อคำขอทั้งเดือนอนุมัติครบ · DEFAULT now() | 2027-04-01 10:00 |

## Site map

Site map มี 2 รูป รูปแรกเป็นโครงสร้างเมนูแบบ tree จำลองว่าถ้าสร้าง Web App จริง แต่ละเมนูจะมีหน้าใดอยู่ข้างใต้ สีบอกว่า role ใดเห็น กล่องที่เยื้องเข้าไปอีกชั้นเป็นส่วนย่อยในหน้า เช่น ขั้นตอนของฟอร์มพนักงาน รูปที่สองแสดง flow ว่าคำขอหรือข้อมูลวิ่งจากหน้าใดไปหน้าใด ตัวย่อในกล่องคือรหัส Feature ใช้คู่กับคอลัมน์ "ตารางใน ER" ของสรุป Feature เพื่อดูว่าหน้าใดอ่านหรือเขียนตารางใด

> ภาพ: Site map แบบโครงสร้างเมนู · 10 เมนู (ภาพไม่ได้นำเข้ามาในไฟล์นี้ ดูในเอกสารต้นฉบับ)

> ภาพ: Site map · 18 หน้า · 3 กลุ่มเมนู (ภาพไม่ได้นำเข้ามาในไฟล์นี้ ดูในเอกสารต้นฉบับ)

- **Lead** ใช้เมนู "งานของฉัน" ครบ และเข้าหน้า 12 รายชื่อพนักงาน กับ 18 Dashboard ได้เฉพาะข้อมูลทีมตัวเอง แต่เข้าหน้า 11 รออนุมัติไม่ได้ เพราะ Lead อนุมัติคำขอไม่ได้
- **Employee** เห็นเฉพาะกลุ่ม "งานของฉัน"
- **ตัวสลับมุมมอง (3 ธ.ค. 2569):** Lead, HR, Admin และ SA สลับระหว่างมุมมองส่วนตัว (กลุ่ม "งานของฉัน") กับมุมมองผู้ดูแล หน้าที่อยู่ในแต่ละมุมมองดูหัวข้อ "การจัดวาง Sub-feature ตามหน้า" ใน [feature-summary.md](feature-summary.md)
- **หน้า 13** เป็นฟอร์มทีละขั้น 3 หน้า: ข้อมูลพนักงาน → ข้อมูลการติดต่อ → ข้อมูลการจ้างงาน (field ทั้งหมดอยู่ในหัวข้อรายละเอียด field) หน้า 3 กำหนดทดลองงานด้วย จึงใช้ทั้ง EMP และ PRB
- **ปรับจากหน้า Demo (3 ธ.ค. 2569):** หน้า 12 รายชื่อพนักงานกับหน้า 13 เพิ่มพนักงานรวมเป็นหน้าเดียว, หน้าโควตาวันลาเปลี่ยนชื่อเป็น "กติกาวันลา" และย้ายตัวเลขโควตาไปเป็นตารางใน Dashboard, เพิ่มหน้า "ทรัพย์สินของฉัน" และภาพรวมทรัพย์สิน, รออนุมัติเพิ่มการดูรายละเอียดคำขอ รายการเต็มอยู่ในหัวข้อ "หน้าจอของแอป" ของ [feature-summary.md](feature-summary.md) ภาพ Site map ในต้นฉบับยังไม่ได้ปรับตาม
- **Check in / out** อยู่บนหน้าแรก (หน้า 3) เป็นปุ่มแรกที่เห็นหลังเข้าระบบ เพราะทุกคนใช้ทุกวัน ในรูปโครงสร้างเมนูจึงแสดงไว้ทั้งที่กล่องหน้าแรกและเป็นรายการแรกของเมนูลงเวลา ส่วนประวัติลงเวลาและขอแก้เวลาอยู่ถัดลงมา

## ส่วนที่ต้องปรับให้ตรงกับเอกสารสรุป Feature

เมื่อ 3 ธ.ค. 2569 ไฟล์นี้ได้ปรับตาม [feature-summary.md](feature-summary.md) (2 ธ.ค.) แล้ว จุดที่แก้มีเครื่องหมาย **(เพิ่ม 3 ธ.ค.)** ได้แก่

- ชื่อ Feature เป็นแบบ "ไทย (English)" และคำอธิบาย Feature 1, 2, 3, 5, 6, 8, 9, 11, 12, 13, 14 ตามสิทธิ์และกติกาใหม่
- PROBATION รองรับ 2 รอบ (`stage`), HOLIDAY_CALENDAR รองรับหลายปฏิทินต่อปีและ template ปีหน้า (`name`, `status`)
- OFFICE_LOCATION เพิ่ม `name` และ `wifi_name`, SYSTEM_SETTING เพิ่ม `half_day_split`, `approval_deadline_days`, `carry_over_until`
- EMPLOYEE_PROFILE เพิ่ม `national_id_hash` สำหรับตรวจเลขบัตรซ้ำ, LEAVE_TYPE เพิ่ม seed ลาคลอด, NOTIFICATION_SETTING เพิ่ม event ใหม่
- เพิ่มตาราง REPORT_TEMPLATE และ REPORT_ISSUE (รวมเป็น 31 ตาราง) และ EMPLOYMENT_PERIOD (รวมเป็น 32 ตาราง)
- ตามคำตอบของผู้ดูแลโครงการ (3 ธ.ค.): นับสายสะสมรายปี, ลาคลอด 120 วันไม่ต้องผ่านทดลองงาน (`probation_exempt`), ตัด `is_paid`, ตัด `shift_start` / `shift_end` เหลือ `work_in_time` / `work_out_time`, รหัสพนักงานใช้ร่วมกันและไม่นำรหัสผู้ลาออกไปใช้ซ้ำ, รัศมีค่าเริ่มต้น 100 เมตรที่ Super admin แก้ได้, พนักงาน 1 คนสังกัด 1 บริษัท
- คำตอบรอบถัดมา (3 ธ.ค.): เศษครั้งสายเริ่มนับใหม่ทุกปี, ลาคลอดนับรวมวันหยุด (`counts_holidays`) และลาซ้อนในทีมได้, แจ้งเตือน check in 10 นาทีก่อน `work_in_time` ของแต่ละคน, เพิ่ม EMPLOYMENT_PERIOD เก็บประวัติผู้กลับมาร่วมงาน และ PROBATION ผูกกับรอบการจ้าง (`period_id`)
- คำตอบรอบที่ 3 (3 ธ.ค.): ขาดครึ่งเช้าที่ 09:40 เท่ากันทุกคน หลังจากนั้นยกเว้นได้เฉพาะเหตุสุดวิสัย, ผู้กลับมาร่วมงานนับเป็นรอบใหม่ทั้งทดลองงานและอายุงาน
- คำตอบรอบที่ 4 (3 ธ.ค.): เวลางานบริษัทยังเป็น 9.30–18.30 ระบบรับ check in ตั้งแต่ 08:30 (`checkin_open_time`), `work_in_time` กำหนดได้ 08:30–09:30 และช่วงสายเริ่มนับจาก `work_in_time` ของแต่ละคน
- ปรับ (10 ธ.ค.): ผู้ดูแลโครงการตัดสินให้ทุกคนคิดสายจาก SYSTEM_SETTING.`work_start` ของบริษัท เพื่อให้ค่าที่ CEO แก้มีผลกับทุกคน · EMPLOYMENT.`work_in_time` / `work_out_time` ยังอยู่ใน schema แต่ไม่ถูกใช้คิดสาย (ไม่มี migration)

ภาพรายหมวด A–E ในเอกสารต้นฉบับอัปเดตเป็น 32 ตารางแล้ว (3 ธ.ค.) เหลือภาพรวมทั้งระบบที่ยังเป็นฉบับ 29 ตาราง

จุดที่เอกสารต้นฉบับ (ฉบับอัปเดต 3 ธ.ค.) ต่างจากไฟล์นี้ และไฟล์นี้ยึดค่าเดิม:

| เรื่อง | ต้นฉบับ | ไฟล์นี้ | เหตุผล |
|---|---|---|---|
| `checkin_open_time` | ตัวอย่าง 07:00 | 08:30 | ผู้ดูแลโครงการยืนยันว่าเปิดรับ check in ตั้งแต่ 08:30 |
| `PROBATION.stage` | ตัวอย่าง `initial` | `pre_probation` / `probation` | ต้องแยกช่วง 15 วันของคนต่างชาติออกจากรอบ 119 วัน |
| `REPORT_TEMPLATE.report_type` | มี `ai_summary` | `leave_summary` / `attendance` | feature-summary.md ระบุว่าเปลี่ยนจากสรุปด้วย AI เป็น template แล้ว |

ข้อด้านล่างยังแก้ไม่ได้ เพราะต้องรอการตัดสินใจ ห้ามนำไปเขียน migration จนกว่าจะได้คำตอบ เมื่อได้คำตอบแล้วให้แก้ตารางด้านบนและลบข้อนั้นออก

### ก. รอทีมตัดสินใจ

| # | เรื่อง | ข้อเสนอ |
|---|---|---|
| 1 | `carry_over_until` เก็บไว้ที่ SYSTEM_SETTING (วันเดียวกันทุกคน) | หากแต่ละคนมีวันหมดอายุต่างกัน ให้ย้ายไปเป็น `carried_expires_on` ใน LEAVE_QUOTA |

### ข. ข้อที่ต้องถามผู้ดูแลโครงการ

ไม่มีคำถามค้าง (3 ธ.ค. 2569) ขอบบนของ `work_in_time` ที่ 09:30 อนุมานจากเวลางานบริษัท เพราะเวลาเข้างานที่ช้ากว่านี้จะเหลือช่วงสายสั้นกว่าคนอื่นหรือไม่มีเลย หากต้องการให้ช้ากว่า 09:30 ได้ให้ถามผู้ดูแลโครงการก่อนเขียน validation

### ค. ตารางที่ Laravel สร้างให้เอง (ไม่อยู่ใน ER)

ตารางเพิ่มของ ADR-0007 ที่ไม่อยู่ใน ER: `thai_holidays` (รายการวันสำคัญของไทยตามชื่อวัน · `name` UNIQUE, `kind` = public / observance) และ `company_thai_holidays` (บริษัทหยุดวันนั้นหรือไม่ · UNIQUE `company_id` + `thai_holiday_id`, `observed` boolean)

migration ที่สร้างแล้ว (8 ธ.ค. 2569): `roles`, `employees` (เฉพาะ `employee_code` และ `status`), `users`, `companies`, `audit_logs`, `positions`, `teams`, `office_locations` (Feature 2), `system_settings` (ยังไม่มี `carry_over_until` ตามหัวข้อ ก.), `leave_types` (ยังไม่มี `is_active` ตาม จ.1 ข้อ A4) (Feature 14), `employee_profiles`, `employee_contacts`, `employee_addresses`, `emergency_contacts`, `employments` (ยังไม่มี `calendar_id` จนกว่าจะมี HOLIDAY_CALENDAR ใน Feature 9), `employment_periods` (Feature 3), `holiday_calendars`, `holidays` และ `employments.calendar_id` (Feature 9), `attendances` และ `time_corrections` (Feature 4 · 10 ธ.ค. ตาม ER โดยยังไม่มีคอลัมน์ของ จ.1 ข้อ A1, A2 · `attendances.status` เป็น NULL ได้เฉพาะแถวว่างที่สร้างให้คำขอแก้เวลาของวันที่ยังไม่ check in), `leave_quotas` (Feature 6 · 10 ธ.ค. ตาม ER · `carried_days` ยังไม่ใช้จนกว่าหัวข้อ ก. จะตัดสินใจ), `leave_requests` และ `attachments` (Feature 5 · 10 ธ.ค. ตาม ER และเพิ่ม `days`, `original_period`, `period_change_reason` กับสถานะ cancelled ตามข้อ A3 ที่ทีมตกลง 10 ธ.ค. · `attachments` เพิ่ม `original_name` สำหรับแสดงชื่อไฟล์ และ `file_url` เก็บที่อยู่ใน storage ส่วนตัวแบบเข้ารหัส), `approval_logs` (Feature 7 · 10 ธ.ค. ตาม ER · ตอนนี้ใช้ `request_type` = leave และ time_correction) และ `employee_orgs` (`employee_id`, `company_id`, `team_id`, `position_id`, `location_id`, `job_level`, `start_date` · คอลัมน์หลัง `company_id` เป็น NULL ได้ เพราะบัญชีที่สร้างก่อน Feature 3 ยังไม่มีข้อมูลเหล่านี้ ส่วนพนักงานที่เพิ่มผ่านฟอร์มต้องกรอกครบยกเว้น `team_id`)

ค่าที่เก็บในคอลัมน์ตัวเลือกของ Feature 3 ใช้รหัสภาษาอังกฤษแทนข้อความภาษาไทยในตัวอย่างของ ER เพื่อไม่ให้การแก้คำบนหน้าจอกระทบข้อมูลเดิม รายการเต็มอยู่ที่ `GET /api/v1/employees/options`: `job_level` = ceo / director / manager / team_lead / staff · `employee_type` = permanent / part_time / probationary / intern / contract · `employment_type` = hourly / daily / monthly · `manpower_type` = new / replacement

USER_ACCOUNT ใช้ตาราง `users` ของ Laravel โดยเพิ่มคอลัมน์ตาม ER (ดู ADR-0003) ส่วนตารางต่อไปนี้มาจาก Laravel และไม่ต้องออกแบบเพิ่ม: `password_reset_tokens`, `sessions`, `cache`, `jobs`, `failed_jobs` (ใช้กับ queue ของอีเมลแจ้งเตือน) และ `personal_access_tokens` (หากใช้ Sanctum แบบ token)

### ง. พักไว้ก่อน (ผู้ดูแลโครงการแจ้งว่ายังไม่ต้องถาม)

- **วันหมดอายุพักร้อนที่ยกมา:** "ยกไปใช้ได้ถึงวันที่กำหนด" ยังไม่กำหนดวันที่ `carry_over_until` ใน seed จึงเป็นค่าตัวอย่าง ห้ามเปิดใช้การหมดอายุพักร้อนยกมาจนกว่าจะได้ค่าจริง

### จ. เทียบกับหน้าออกแบบ UI/UX (mockup) · 8 ธ.ค. 2569

หน้าออกแบบ: https://bomzintern-yes.github.io/yes-mockup.github.io/dashboard.html (15 หน้า เลือก role และบริษัทได้ด้วย `?role=SA|ADMIN|HR|LEAD|EMP&company=C1|C2`) ทุกข้อด้านล่างยังเป็นข้อเสนอ ห้ามนำไปเขียน migration จนกว่าทีมจะตกลง เมื่อตกลงแล้วให้แก้ตารางด้านบนและลบข้อนั้นออก

#### จ.1 mockup ต้องใช้ข้อมูลที่ ER ยังไม่มี (ไม่ขัดกับที่ตกลงไว้)

| # | ตาราง | หน้า mockup | สิ่งที่หน้าจอต้องใช้ | ข้อเสนอ |
| --- | --- | --- | --- | --- |
| A1 | ATTENDANCE | attendance | สถานะ "ขาดงาน / ลืมลงเวลา" และ "ลา", ตัวกรอง "สาย (ยังไม่ยกเว้น)" กับ "ยกเว้นสายแล้ว", ระยะห่าง GPS ("ห่าง 38 ม.") | เพิ่มค่า `absent` และ `leave` ใน `status` · เพิ่ม `is_exempt` (boolean), `exempted_by` (FK → USER_ACCOUNT), `check_in_lat`, `check_in_lng`, `distance_m` เพื่อเก็บหลักฐานตอน check in ตามหัวข้อความเสี่ยง GPS ในอาคาร |
| A2 | TIME_CORRECTION | attendance (ฟอร์มขอแก้เวลา) | ขอแก้วันที่ไม่มีการลงเวลาเลย, เหตุผลหลักแบบตัวเลือก + รายละเอียด, แสดง "เวลาเดิม → เวลาที่ขอแก้" | `attendance_id` NULL ได้ แล้วเพิ่ม `employee_id` และ `work_date` · เพิ่ม `reason_category` (forgot_check_in / wrong_time / system_error / offsite / other) · เพิ่ม `old_check_in`, `old_check_out` เก็บเวลาเดิมตอนยื่น |
| A4 | LEAVE_TYPE | settings แท็บ 2 | คอลัมน์ "เปิดใช้งาน" | เพิ่ม `is_active` (boolean) · seed ลาป่วย `default_days` = 30 (mockup ยังเขียน TBD) |
| A5 | SYSTEM_SETTING | settings แท็บ 1 | จำนวนครั้งแก้เหตุผลใบลา | เพิ่ม `reason_edit_limit` (1) · ส่วนจำนวนวันทดลองงานและวันแจ้งเตือน ทีมตกลงแล้ว 9 ธ.ค. และย้ายไปตาราง SYSTEM_SETTING ด้านบน |
| A6 (ทำแล้ว 8 ธ.ค.) | HOLIDAY | holidays | คอลัมน์ "ประเภท" และ "แหล่งข้อมูล" | รับใน ADR-0007: `type` (public / substitute / company) และ `source` (google / manual แทน import เพราะแหล่งนำเข้าคือ feed ของ Google) |
| A7 | ASSET | my-assets, assets | "วันที่รับมอบ", ประเภทอุปกรณ์แบบตัวเลือก | เพิ่ม `assigned_at` (date) · กำหนดค่า `type` เป็น laptop / monitor / tablet / accessory |
| A8 | ASSET_REQUEST | approvals (ส่งมอบทรัพย์สิน) | ตอนอนุมัติคืนหรือเปลี่ยน ต้องบันทึกสถานะและสภาพของชิ้นเดิม และเลือกชิ้นใหม่ที่จ่ายแทน | เพิ่ม `replacement_asset_id` (FK → ASSET), `returned_status`, `returned_condition` · กันคำขอซ้ำที่ยังรออนุมัติบนทรัพย์สินชิ้นเดียวกัน |
| A9 (ทำแล้ว 8 ธ.ค.) | AUDIT_LOG | audit-log, accounts, attendance | ปุ่ม "ดู Diff ก่อน–หลัง", คอลัมน์บริษัท, เหตุผลการแต่งตั้ง role และเหตุผลยกเว้นสาย | เพิ่ม `old_values`, `new_values` (json), `company_id`, `reason` · ข้อนี้ตอบหัวข้อ ก. ข้อ 1 ว่าต้องเก็บค่าก่อนและหลังแก้ |
| A10 | REPORT_TEMPLATE | reports | ขอบเขต "ใช้ร่วมกันทั้ง 2 บริษัท" และคอลัมน์สถานะ | `company_id` NULL ได้ (NULL = ใช้ทั้ง 2 บริษัท) · ใช้ `is_active` เป็นสถานะ |
| A11 | USER_ACCOUNT | employees ขั้นที่ 2 | อีเมลบริษัทต้องเป็น `@yesweb.com` | ตรวจโดเมนอีเมลตอนสร้างบัญชี โดยอ่านโดเมนจากการตั้งค่า (ไม่ hard-code) ข้อนี้ตอบเรื่องโดเมนอีเมลที่ค้างอยู่ |
| A13 | LEAVE_TYPE | settings แท็บ 2 | Feature 6 ต้องรู้ว่าประเภทใดต้องทำงานครบ 1 ปีก่อนได้สิทธิ์ (พักร้อน) ตอนนี้โค้ดระบุด้วยชื่อ "พักร้อน" ซึ่งพังถ้าเปลี่ยนชื่อ | เพิ่ม `min_service_months` (int · DEFAULT 0 · seed พักร้อน = 12) แล้วให้ `QuotaRule` อ่านจากคอลัมน์นี้ |

#### จ.2 mockup ขัดกับที่ตกลงไว้

ผู้ใช้ตัดสินใจเมื่อ 8 ธ.ค. 2569 ให้ยึดกฎเดิมในเอกสารทุกข้อด้านล่าง ส่วน mockup ใช้เป็นแบบอ้างอิงว่า Backend ต้องมีข้อมูลครบพอแสดงผลทุกหน้า

| # | เรื่อง | mockup | ที่ตกลงไว้ | กระทบ |
| --- | --- | --- | --- | --- |
| B1 | รอบนับการสาย | สะสมรายเดือน รีเซ็ตทุกวันที่ 1 (หน้า attendance, dashboard, settings) | สะสมรายปีปฏิทิน (ผู้ดูแลโครงการยืนยัน 3 ธ.ค.) | กฎคำนวณ Feature 4 และเทสต์ L5, L10, L11 |
| B2 | ลาคลอด | 98 วัน (TBD) | 120 วัน ตามกฎหมายแรงงาน (ยืนยัน 3 ธ.ค.) | seed LEAVE_TYPE |
| B3 | การรับค่าจ้างของประเภทลา | มีตัวเลือก Paid / Unpaid | ตัด `is_paid` เพราะระบบไม่มีการเงิน (ยืนยัน 3 ธ.ค.) | LEAVE_TYPE |
| B4 | ตั้งค่า Permission | CEO เปิด/ปิดสิทธิ์รายโมดูลจากหน้าเว็บ (ตาราง ROLE_PERMISSION) | สิทธิ์อยู่ในโค้ด แก้จากหน้าเว็บไม่ได้ (ADR-0006) | ต้องเขียน ADR ใหม่และเพิ่มตาราง ถ้าเลือกตาม mockup |
| B5 | Dynamic Custom Fields | CEO เพิ่ม setting key ใหม่เองได้ | SYSTEM_SETTING เป็นคอลัมน์ตายตัว | key ที่เพิ่มเองไม่มีโค้ดใดอ่าน จึงไม่มีผลกับระบบจริง ถ้าต้องการต้องบอกว่าจะใช้ทำอะไร |
| B6 | ใครเข้าหน้าองค์กรได้ | HR, Admin, Super admin | Super admin เท่านั้น (feature-summary.md) | เมนูและสิทธิ์ Feature 2 |
| B7 | ขอบเขตบริษัทของ Admin / HR | เลือก "ขอบเขตบริษัทที่รับผิดชอบ" แยกจากบริษัทที่สังกัด | ขอบเขตคือบริษัทที่พนักงานสังกัด (EMPLOYEE_ORG) และ 1 คนสังกัด 1 บริษัท | Feature 1 ที่ทำแล้ว ถ้าเลือกตาม mockup ต้องเพิ่มคอลัมน์ขอบเขตใน USER_ACCOUNT |
| B8 | กติการหัสผ่าน | ต้องมีตัวพิมพ์ใหญ่และพิมพ์เล็ก และตัวเลข | ตัวอักษรและตัวเลข (ไม่บังคับพิมพ์ใหญ่/เล็ก) | Feature 1 ที่ทำแล้ว แก้ 1 บรรทัดใน `PasswordRules` |
| B9 | เวลาเข้างานรายคน | ฟอร์มพนักงานแสดง "กะทำงานบริษัท (กะเดียว)" | กำหนด `work_in_time` รายคนได้ 08:30–09:30 (ยืนยัน 3 ธ.ค.) | ฟอร์ม Feature 3 และกฎสาย Feature 4 |
| B10 | ระดับตำแหน่ง | ระดับ 1–4 (เริ่มต้น / ปฏิบัติการ / หัวหน้าทีม / ผู้จัดการ) | 5 ระดับเทียบกับ role (CEO, Director, Manager, Team Lead, พนักงาน) | `EMPLOYEE_ORG.job_level` |
| B11 | ตำแหน่งงานในฟอร์มพนักงาน | ช่องพิมพ์ข้อความ | เลือกจากตาราง POSITION (หน้าองค์กรของ mockup เองก็มีตารางตำแหน่ง) | เสนอให้ใช้ตัวเลือก เพื่อให้รายงานแยกตำแหน่งได้ |
| B12 | ใครจัดการวันหยุด | ปุ่มเพิ่ม/นำเข้าวันหยุดระบุ Super admin | HR และ Admin (feature-summary.md Feature 9) | สิทธิ์ Feature 9 |
