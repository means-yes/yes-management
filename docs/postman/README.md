# Postman collection

โฟลเดอร์นี้เก็บสัญญา API ของทีม ตกลงใน collection ก่อนเริ่มแต่ละ Feature เพื่อให้ Frontend ทำหน้าจอจากข้อมูลจำลองได้พร้อมกับ Backend

- ไฟล์ collection: `yes-management.postman_collection.json` (Export จาก Postman แบบ Collection v2.1)
- ไฟล์ environment: `local.postman_environment.json` ใส่เฉพาะ `base_url` และค่าสมมติ ห้ามใส่รหัสผ่านหรือ token จริง
- จัดโฟลเดอร์ใน collection ตามเลข Feature เช่น `F04 ลงเวลาและแก้เวลา`
- ชื่อ endpoint และรูปแบบ error ตาม ADR-0003 และ ADR-0004
- ทุกคำขอบันทึกตัวอย่าง response ของแต่ละกรณี (สำเร็จ, 401, 403, 422, 429) ไว้ ใช้เทียบผลตอนทดสอบ และให้ Frontend ใช้เป็นข้อมูลจำลอง

## ทดสอบ API ด้วยตนเองโดยยังไม่มีหน้าจอ

### กติกาที่ต้องรู้ก่อน

ระบบใช้ Laravel Sanctum แบบ SPA (ADR-0003) ซึ่งใช้ session เฉพาะคำขอที่มาจากหน้าเว็บ React จึงต้องทำ 2 อย่างนี้ทุกครั้ง ไม่เช่นนั้นจะทดสอบไม่ผ่าน

1. **ส่งคำขอผ่าน `http://localhost:5173`** (Vite ส่งต่อให้ Laravel) ห้ามเรียก `http://localhost:8000` ตรง ถ้าเรียกตรง login จะตอบสำเร็จ แต่จะไม่มี session เกิดขึ้น `/me` จึงได้ 401
2. **ขอ CSRF cookie ก่อนคำขอ POST / PUT / DELETE** ไม่เช่นนั้นจะได้ 419

ค่า `base_url` ตั้งเป็น `http://localhost:5173` ไว้ทั้งในตัวแปรของ collection และใน environment แล้ว (ถ้าเลือก environment ระบบใช้ค่าใน environment ก่อน) และ collection ใส่ header `Origin`, `Referer`, `X-XSRF-TOKEN` และ cookie ให้อัตโนมัติ

### เตรียมครั้งแรก

1. เปิดระบบด้วย `.\dev.bat` ที่ root ของ repo ต้องเปิดครบทั้ง 4 อย่าง (MySQL, Backend, Frontend, Queue worker)
2. ใช้ **Postman แบบแอปบนเครื่อง** ([ดาวน์โหลด](https://www.postman.com/downloads)) เพราะ Postman บนเว็บเรียก `localhost` ไม่ได้ถ้าไม่ติดตั้ง Postman Agent
3. กด **Import** แล้วเลือกไฟล์ทั้ง 2 ไฟล์ในโฟลเดอร์นี้
4. เลือก environment **"Yes Web Management - local"** ที่มุมขวาบน
5. ในหน้า environment ใส่ค่า `password` เป็นค่า `SEED_DEFAULT_PASSWORD` ใน `backend/.env` ของเครื่องตนเอง แล้วกด Save (ค่านี้เก็บในเครื่อง ห้าม Export environment ที่มีรหัสผ่านกลับเข้า repo)
   - ถ้าเลือก environment ไม่ได้ (เช่น ใน VS Code) ให้เปิด collection "Yes Web Management API" ไปที่แท็บ **Variables** แล้วใส่ค่า `password` ที่นั่นแทน

### ทดสอบใน VS Code แทนแอป Postman

ใช้ extension **Postman** (`postman.postman-for-vscode`) ซึ่งอยู่ในรายการที่ทีมแนะนำใน `.vscode/extensions.json` แล้ว ไฟล์ collection และ environment ใช้ชุดเดียวกับแอป

1. ติดตั้ง extension: VS Code จะเสนอให้ติดตั้งเมื่อเปิดโฟลเดอร์โปรเจกต์ หรือกด `Ctrl + Shift + X` ค้นหา "Postman" (ผู้พัฒนาคือ Postman)
2. กดไอคอน Postman ที่แถบด้านซ้าย แล้วเข้าสู่ระบบด้วยบัญชี Postman (สมัครฟรีได้) เพราะ extension ต้องเข้าสู่ระบบก่อนใช้งาน
3. กด **Import** แล้วเลือกไฟล์ทั้ง 2 ไฟล์ในโฟลเดอร์นี้
4. เลือก environment **"Yes Web Management - local"** และใส่ค่า `password` ตามข้อ 5 ของหัวข้อ "เตรียมครั้งแรก"
5. ทำตามหัวข้อ "ทดสอบเข้าสู่ระบบ" ด้านล่างได้เหมือนแอป

extension ใน VS Code อาจไม่เก็บ cookie ให้เหมือนแอป Postman collection จึงเก็บ cookie ที่ Laravel ส่งกลับมาไว้ในตัวแปร `cookie_store` แล้วส่งกลับไปพร้อม header `X-XSRF-TOKEN` ในคำขอถัดไปเอง ไม่ต้องตั้งค่าเพิ่ม ถ้า Import collection ไว้ก่อนวันที่ 3 ธ.ค. 2569 ช่วงเย็น ให้ลบแล้ว Import ใหม่ เพราะฉบับเก่ายังไม่มีส่วนนี้

ดูอีเมลที่ระบบส่งได้ใน VS Code เช่นกัน: เปิด `backend/storage/logs/laravel.log` กด `Ctrl + End` ไปท้ายไฟล์ (อีเมลล่าสุดอยู่ท้ายสุด) แล้วกด `Ctrl + F` ค้นหาลิงก์ตามหัวข้อ "ทดสอบกรณีที่ใช้ลิงก์ในอีเมล"

### ทดสอบเข้าสู่ระบบ

1. เรียก **"0. ขอ CSRF cookie"** ต้องได้ 204
2. เรียก **"เข้าสู่ระบบ (Login)"** ต้องได้ 200 และข้อมูลผู้ใช้
3. เรียก **"ข้อมูลผู้ใช้ปัจจุบัน (Me)"** ต้องได้ข้อมูลผู้ใช้คนเดิม
4. เรียก **"ออกจากระบบ (Logout)"** แล้วเรียก Me อีกครั้ง ต้องได้ 401

ทดสอบด้วย role อื่นได้ด้วยการเปลี่ยนตัวแปร `email` เป็นบัญชีใดบัญชีหนึ่งในตารางนี้ ทุกบัญชีใช้รหัสผ่านเดียวกันคือ `SEED_DEFAULT_PASSWORD`

| อีเมล | Role | บริษัท | หมายเหตุ |
| --- | --- | --- | --- |
| `sa@example.com` | Super admin (CEO) | บริษัท ตัวอย่าง หนึ่ง | เห็นทั้ง 2 บริษัท |
| `admin@example.com` | Admin (Director) | บริษัท ตัวอย่าง หนึ่ง | |
| `hr@example.com` | HR (Manager) | บริษัท ตัวอย่าง หนึ่ง | |
| `lead@example.com` | Lead (Team Lead) | บริษัท ตัวอย่าง หนึ่ง | Lead ของ "ทีม Dev" (seed Feature 2) |
| `employee@example.com` | Employee | บริษัท ตัวอย่าง หนึ่ง | สมาชิก "ทีม Dev" |
| `pending@example.com` | Employee | บริษัท ตัวอย่าง หนึ่ง | ยังไม่ตั้งรหัสผ่าน ใช้ทดสอบการส่งลิงก์ตั้งรหัสผ่าน |
| `foreign@example.com` | Employee | บริษัท ตัวอย่าง หนึ่ง | พนักงานต่างชาติระหว่างทดลองงาน (YES907) ยังไม่ตั้งรหัสผ่าน |
| `hr2@example.com` | HR (Manager) | บริษัท ตัวอย่าง สอง | ใช้ทดสอบการแยกข้อมูลตามบริษัท |
| `employee2@example.com` | Employee | บริษัท ตัวอย่าง สอง | |

### ทดสอบกรณีที่ใช้ลิงก์ในอีเมล

ถ้า `backend/.env` ตั้ง `MAIL_MAILER=smtp` (Gmail ตาม README หัวข้อ "ตั้งค่าอีเมล Gmail") อีเมลจะส่งจริงไปที่อีเมลของบัญชีที่ทดสอบ ให้ใช้บัญชีที่มีอีเมลที่เปิดอ่านได้ เพราะบัญชีสมมติใน seed ใช้ `@example.com` ซึ่งรับอีเมลไม่ได้ ถ้าตั้ง `MAIL_MAILER=log` อีเมลทุกฉบับถูกเขียนต่อท้ายไฟล์ `backend/storage/logs/laravel.log` ให้เปิดไฟล์นี้ใน VS Code แล้วค้นหาลิงก์ (ฉบับล่าสุดอยู่ท้ายไฟล์) อีเมลใน log เป็น HTML จึงเห็น `&amp;` คั่นระหว่างค่า ให้อ่าน `&amp;` เป็น `&` แล้วคัดลอกเฉพาะค่า ถ้าไม่พบอีเมลในไฟล์ ให้ตรวจว่าหน้าต่าง Queue worker เปิดอยู่

#### ลืมรหัสผ่าน

1. เรียก "ลืมรหัสผ่าน (Forgot Password)"
2. ใน `laravel.log` ค้นหา `forgot-password?token=` แล้วคัดลอกค่าหลัง `token=` จนถึงก่อน `&amp;email=`
3. วางค่าใน `token` ของ "ตั้งรหัสผ่านใหม่จากลิงก์ (Reset Password)" แล้วเรียก ต้องได้ 200
4. เรียกซ้ำด้วย token เดิม ต้องได้ 422 `RESET_LINK_INVALID` เพราะลิงก์ใช้ได้ครั้งเดียว

#### ตั้งรหัสผ่านครั้งแรก (พนักงานใหม่)

บัญชีสมมติตั้งรหัสไว้แล้ว จึงต้องสร้างบัญชีที่ยังไม่ตั้งรหัสก่อน รันใน `backend/`

```bash
php artisan tinker --execute="App\Models\User::factory()->pendingSetup()->create(['email' => 'new@example.com']);"
php artisan account:send-setup-link new@example.com
```

1. ใน `laravel.log` ค้นหา `verify-email?token=` ลิงก์มีหน้าตาแบบ `.../verify-email?token=6.1796964169.b58ad9...c3618.cb89b9...&amp;email=new%40example.com`
2. ค่า `token` คือ 4 ค่าคั่นด้วยจุด เรียงเป็น `user.expires.hash.signature` ให้แยกไปใส่ใน body ของ "ยืนยันอีเมลและตั้งรหัสผ่านครั้งแรก (Setup Password)" แล้วเรียก ต้องได้ 200 (หน้าเว็บแยกค่าให้เองที่ `frontend/src/api/auth.js`)
3. เปลี่ยน `email` เป็น `new@example.com` และ `password` เป็นรหัสที่เพิ่งตั้ง แล้วลอง Login

#### เปลี่ยนรหัสผ่าน

Login ก่อน แล้วเรียก "เปลี่ยนรหัสผ่าน (Change Password)" ต้องได้ 200 หลังจากนั้นรหัสเดิมจะใช้ไม่ได้ ให้แก้ตัวแปร `password` เป็นรหัสใหม่ หรือรีเซ็ตฐานข้อมูลตามหัวข้อด้านล่าง

### ทดสอบหน้าบัญชีผู้ใช้และ Role

ใช้คำขอที่ขึ้นต้นด้วย "บัญชีผู้ใช้:" ใน collection เปลี่ยนเลขบัญชีใน URL (เช่น `/accounts/5`) เป็น `id` ที่ได้จากคำขอ "บัญชีผู้ใช้: รายการ"

| ทดสอบ | เข้าสู่ระบบด้วย | ผลที่ต้องได้ |
| --- | --- | --- |
| HR เห็นเฉพาะบริษัทตน | `hr@example.com` | รายการไม่มี `hr2@` และ `employee2@` |
| Super admin เห็นทั้ง 2 บริษัท | `sa@example.com` | รายการมีบัญชีของทั้ง 2 บริษัท |
| HR เปลี่ยน Employee เป็น Lead | `hr@example.com` | 200 |
| HR ตั้งใครเป็น Admin | `hr@example.com` | 403 `FORBIDDEN` |
| HR แก้บัญชีของบริษัทอื่น (ใช้ `id` ของ `employee2@` ที่ดูจากบัญชี SA) | `hr@example.com` | 404 `NOT_FOUND` |
| Employee เรียกรายการบัญชี | `employee@example.com` | 403 `FORBIDDEN` |
| ปิดบัญชี แล้วให้บัญชีนั้นลอง Login | HR แล้วสลับเป็นบัญชีที่ถูกปิด | 403 `ACCOUNT_DISABLED` |
| ส่งลิงก์ตั้งรหัสผ่านอีกครั้งให้ `pending@example.com` | `hr@example.com` | 200 และมีลิงก์ใหม่ใน `laravel.log` |

สลับบัญชีใน collection: เรียก Logout แล้วเปลี่ยนตัวแปร `email` แล้ว Login ใหม่

### ทดสอบกรณีที่ต้องถูกปฏิเสธ

| กรณี | วิธีทดสอบ | ผลที่ต้องได้ |
| --- | --- | --- |
| รหัสผ่านผิด | Login ด้วยรหัสผิด | 422 `INVALID_CREDENTIALS` |
| อีเมลที่ไม่มีในระบบ | Login ด้วยอีเมลอื่น | 422 ข้อความเดียวกับรหัสผิด |
| ล็อกเมื่อผิดหลายครั้ง | Login ด้วยรหัสผิด 5 ครั้ง แล้วลองด้วยรหัสถูก | ครั้งที่ 6 ได้ 429 `TOO_MANY_LOGIN_ATTEMPTS` |
| บัญชีถูกปิด | ปิดบัญชีด้วยคำสั่งด้านล่าง แล้ว Login | 403 `ACCOUNT_DISABLED` |
| บัญชีถูกปิดระหว่างใช้งาน | Login ไว้ก่อน แล้วปิดบัญชี แล้วเรียก Me | 401 `ACCOUNT_DISABLED` |
| รหัสผ่านไม่ผ่านกติกา | Reset หรือเปลี่ยนรหัสเป็น `abcdefgh` หรือ `12345678` | 422 พร้อม `errors.password` |
| ไม่มี CSRF | ปิดคำขอ "0. ขอ CSRF cookie" แล้วล้าง cookie ใน Postman (ปุ่ม Cookies) แล้ว Login | 419 |

### คำสั่งช่วยทดสอบ (รันใน `backend/`)

| ทำอะไร | คำสั่ง |
| --- | --- |
| ปิดบัญชี | `php artisan tinker --execute="App\Models\User::where('email','employee@example.com')->update(['is_active' => false]);"` |
| เปิดบัญชีคืน | `php artisan tinker --execute="App\Models\User::where('email','employee@example.com')->update(['is_active' => true]);"` |
| ปลดล็อก login ผิดหลายครั้งทันที | `php artisan cache:clear` |
| ดู endpoint ทั้งหมด | `php artisan route:list --path=api` |
| ล้างฐานข้อมูลกลับเป็นบัญชีสมมติเริ่มต้น (เช่น เปลี่ยนรหัสจนจำไม่ได้) | `php artisan migrate:fresh --seed` |

### ปัญหาที่พบบ่อยตอนทดสอบ

| อาการ | สาเหตุ | วิธีแก้ |
| --- | --- | --- |
| `getaddrinfo ENOTFOUND {{base_url}}` | Postman ไม่รู้ค่าตัวแปร `base_url` เพราะ Import collection ฉบับเก่าที่ยังไม่มีค่าตั้งต้น หรือไม่ได้เลือก environment | ลบ collection เดิมใน Postman แล้ว Import `yes-management.postman_collection.json` ใหม่ (ฉบับปัจจุบันมีค่าตั้งต้นในตัว) หรือเลือก environment "Yes Web Management - local" |
| ได้ 419 `CSRF_TOKEN_MISMATCH` | ยังไม่ได้ขอ CSRF cookie, cookie หมดอายุ หรือใช้ collection ฉบับเก่า | เรียก "0. ขอ CSRF cookie" ใหม่ ถ้ายังไม่หาย ให้ลบค่า `cookie_store` ในแท็บ Variables ของ collection หรือลบ collection แล้ว Import ใหม่ |
| Login ได้ 200 แต่ Me ได้ 401 | `base_url` ไม่ใช่ `http://localhost:5173` หรือไม่ได้เลือก environment | ตรวจ environment ที่มุมขวาบนและค่า `base_url` |
| ได้ 502 หรือ Could not get response | Backend หรือ Frontend ไม่ได้เปิด | รัน `.\dev.bat` |
| Login ได้ 422 ทั้งที่รหัสถูก | ยังไม่ได้ใส่ค่า `password` ใน environment หรือเปลี่ยนรหัสไปแล้ว | ใส่ค่าให้ตรงกับ `SEED_DEFAULT_PASSWORD` หรือรัน `migrate:fresh --seed` |
| ไม่พบอีเมลใน `laravel.log` | Queue worker ไม่ได้เปิด | รัน `.\dev.bat` หรือ `php artisan queue:listen` |
