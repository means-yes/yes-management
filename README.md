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
├── backend/          Laravel 13 REST API (routes/api.php ใต้ /api/v1)
├── frontend/         React 19 + Vite 8 (src/api, src/components/common, src/pages)
├── docs/
│   ├── adr/          บันทึกการตัดสินใจทางสถาปัตยกรรม
│   ├── postman/      Postman collection (สัญญา API)
│   ├── feature-summary.md   สรุป Feature และสิทธิ์ (ฉบับหลัก)
│   ├── er-diagram.md        ตารางและ field ทั้งหมด (ER)
│   └── test-plan.md         แผนทดสอบและกรณีทดสอบขั้นต่ำ
├── scripts/dev.ps1   สคริปต์เปิด MySQL, Backend, Frontend และ Queue worker (เรียกผ่าน dev.bat)
├── .github/          เทมเพลต pull request
├── .vscode/          extension ที่ทีมแนะนำให้ติดตั้ง
├── .env.example      ตัวอย่างตัวแปรของ Backend และ Frontend (ต้นฉบับมีที่เดียว)
├── dev.bat           เปิดระบบสำหรับพัฒนาในคำสั่งเดียว
├── CLAUDE.md         กติกาของโครงการสำหรับ AI และทีม
└── README.md
```

`backend/vendor`, `frontend/node_modules` และไฟล์ `.env` ไม่อยู่ใน repo เครื่องใหม่ต้องติดตั้งตามหัวข้อ "การติดตั้ง"

## การติดตั้ง (ทำครั้งเดียวต่อเครื่อง)

ทั้ง 2 คนควรใช้เวอร์ชันหลักเดียวกัน เพื่อไม่ให้ผลการรันต่างกันระหว่างเครื่อง ขั้นตอนนี้เขียนสำหรับ Windows ซึ่งเป็นเครื่องพัฒนาของทีม

### 1. ติดตั้งเครื่องมือ

| เครื่องมือ | เวอร์ชันขั้นต่ำ | เวอร์ชันที่ใช้จริง (3 ธ.ค. 2569) | ดาวน์โหลด | ใช้ทำอะไร |
|---|---|---|---|---|
| PHP | 8.3 (Laravel 13 กำหนด) | 8.4.28 NTS x64 | https://windows.php.net/download (ไฟล์ ZIP แบบ Non Thread Safe x64) | รัน Laravel |
| Composer | 2.x | 2.11.3 | https://getcomposer.org/download | ติดตั้งแพ็กเกจ PHP |
| Node.js และ npm | 20.19 หรือ 22.12 (Vite 8 กำหนด) | 22.23.5 LTS | https://nodejs.org (รุ่น LTS) | สร้างและ build React เท่านั้น ไม่ได้ใช้เป็น Backend |
| MySQL | 8.4 LTS | 8.4.13 | https://dev.mysql.com/downloads/mysql (เลือก 8.4 LTS) | ฐานข้อมูล |
| Git | 2.x | 2.47 | https://git-scm.com | เก็บเวอร์ชัน |
| Postman | ล่าสุด | | https://www.postman.com/downloads | ทดสอบ API |

- เพิ่มโฟลเดอร์ของ PHP, Composer และ `bin` ของ MySQL ลง PATH แล้ว**เปิด Terminal ใหม่** ก่อนพิมพ์คำสั่ง เพราะ Terminal ที่เปิดอยู่จะไม่เห็น PATH ใหม่
- ไม่ใช้ PHP และ MariaDB ที่มากับ XAMPP เพราะ PHP ของ XAMPP เป็น 8.2 (ต่ำกว่าที่ Laravel 13 กำหนด) และ MariaDB ทำงานต่างจาก MySQL 8.4 ที่ใช้บนเซิร์ฟเวอร์จริงในบางจุด
- ตรวจว่าติดตั้งครบด้วยคำสั่ง `php -v`, `composer -V`, `node -v`, `mysql --version`

### 2. ตั้งค่า PHP

คัดลอก `php.ini-development` เป็น `php.ini` ในโฟลเดอร์ PHP แล้วแก้ 3 จุด

```ini
extension_dir = "ext"
date.timezone = Asia/Bangkok
memory_limit = 512M
```

และลบ `;` หน้า extension เหล่านี้: `curl`, `fileinfo`, `gd`, `intl`, `mbstring`, `openssl`, `pdo_mysql`, `sodium`, `zip` ตรวจด้วย `php -m` ว่ามีครบ

### 3. ตั้งค่า MySQL

ตั้งค่าใน `my.ini` ให้ใช้ภาษาไทยและเวลาไทยได้ถูกต้อง

```ini
[mysqld]
port=3306
bind-address=127.0.0.1
character-set-server=utf8mb4
collation-server=utf8mb4_0900_ai_ci
default-time-zone=+07:00
```

เข้า MySQL ด้วยผู้ใช้ root แล้วสร้างฐานข้อมูล 2 ชุดและผู้ใช้ของแอป (เปลี่ยน `<รหัสผ่าน>` เป็นรหัสของเครื่องตนเอง)

```sql
CREATE DATABASE yes_management CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE yes_management_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'yes_dev'@'localhost' IDENTIFIED BY '<รหัสผ่าน>';
GRANT ALL PRIVILEGES ON yes_management.* TO 'yes_dev'@'localhost';
GRANT ALL PRIVILEGES ON yes_management_test.* TO 'yes_dev'@'localhost';
```

`yes_management` ใช้ตอนพัฒนา ส่วน `yes_management_test` ใช้ตอนรันเทสต์ ซึ่งจะถูกล้างข้อมูลทุกครั้ง จึงต้องแยกกัน

### 4. ตั้งค่าตัวแปรสภาพแวดล้อม

ไฟล์ตัวอย่างมีที่เดียวคือ `.env.example` ที่ root แบ่งเป็นส่วน Backend และ Frontend (ห้าม commit ไฟล์ `.env`)

1. คัดลอกส่วน Backend ไปเป็น `backend/.env` แล้วแก้
   - `DB_USERNAME=yes_dev` และ `DB_PASSWORD` เป็นรหัสที่ตั้งในข้อ 3
   - `MAIL_USERNAME`, `MAIL_PASSWORD` และ `MAIL_FROM_ADDRESS` ตามหัวข้อ "ตั้งค่าอีเมล Gmail" ด้านล่าง (ค่า `MAIL_MAILER`, `MAIL_HOST`, `MAIL_PORT` ตั้งไว้ให้แล้ว) ถ้ายังไม่ต้องการส่งอีเมลจริง ให้ตั้ง `MAIL_MAILER=log` อีเมลจะถูกเขียนลง `backend/storage/logs/laravel.log` แทน
   - `SEED_DEFAULT_PASSWORD` ตั้งรหัสผ่านของบัญชีสมมติ (มีตัวอักษรและตัวเลขอย่างน้อย 8 ตัว) ถ้าเว้นว่าง seed จะไม่สร้างบัญชีสมมติ
2. คัดลอกส่วน Frontend ไปเป็น `frontend/.env` ใช้ค่าตามตัวอย่างได้เลย

#### ตั้งค่าอีเมล Gmail

ตอนพัฒนาระบบส่งอีเมล (ลิงก์ตั้งรหัสผ่าน ลืมรหัสผ่าน แจ้งเตือน) ผ่าน Gmail SMTP รหัสของบัญชีที่ใช้ส่งห้ามอยู่ใน repo (ดู `CLAUDE.md`)

- **ทีมมีบัญชีที่ใช้ส่งอยู่แล้ว:** ขอ `MAIL_USERNAME` และ `MAIL_PASSWORD` จากเพื่อนในทีมผ่าน password manager (ไม่ส่งทางแชตหรืออีเมล) แล้ววางใน `backend/.env` ตั้ง `MAIL_FROM_ADDRESS` เป็นอีเมลเดียวกับ `MAIL_USERNAME`
- **สร้างเอง:**
  1. เปิด 2-Step Verification ของบัญชี Gmail ที่ myaccount.google.com → Security (ไม่เปิดจะสร้าง App Password ไม่ได้)
  2. สร้าง App Password ที่ myaccount.google.com/apppasswords โดยต้อง login บัญชีเดียวกับที่จะใส่ใน `MAIL_USERNAME`
  3. คัดลอกรหัส 16 ตัวไปใส่ `MAIL_PASSWORD` โดยลบช่องว่างออก

ตรวจว่าส่งได้ (ใน `backend/` ส่งอีเมลทดสอบเข้าบัญชีที่ใช้ส่งเอง):

```powershell
php artisan config:clear
php artisan tinker --execute="Mail::raw('ทดสอบ', fn (`$m) => `$m->to(config('mail.mailers.smtp.username'))->subject('ทดสอบ Gmail SMTP'));"
```

ถ้าได้ `535 Username and Password not accepted` ดู "ปัญหาที่พบบ่อย" · แนะนำให้ใช้บัญชี Gmail ที่สร้างไว้สำหรับโปรเจกต์ ไม่ใช่บัญชีส่วนตัว เพราะ App Password อ่านอีเมลทั้งกล่องได้ด้วย และยกเลิกได้ที่หน้าเดียวกันหากรหัสหลุด

### 5. ติดตั้ง Backend และ Frontend

```bash
cd backend
composer install
php artisan key:generate
php artisan migrate --seed

cd ../frontend
npm install
```

`--seed` สร้าง role ทั้ง 5 แบบ และบัญชีสมมติสำหรับทดลองเข้าสู่ระบบ (ดูหัวข้อ "บัญชีสำหรับทดลองใช้")

`php artisan key:generate` สร้างคีย์ที่ใช้เข้ารหัสเลขบัตรประชาชน รันครั้งเดียวตอนติดตั้ง ห้ามรันซ้ำหลังมีข้อมูลจริง เพราะข้อมูลที่เข้ารหัสด้วยคีย์เดิมจะอ่านไม่ได้

### 6. ตรวจว่าติดตั้งสำเร็จ

1. ใน `backend/` รัน `php artisan test` ต้องผ่านทุกข้อ
2. รันทั้ง 2 ฝั่งตามหัวข้อ "การใช้งานประจำวัน" แล้วเปิด http://localhost:5173 ต้องขึ้นข้อความ "เชื่อมต่อกับระบบหลังบ้านสำเร็จ" พร้อมเวลาเขต Asia/Bangkok

## การใช้งานประจำวัน

### เปิดระบบ

**วิธีเร็ว:** ดับเบิลคลิก `dev.bat` ที่ root ของ repo หรือพิมพ์ `.\dev.bat` ใน Terminal สคริปต์จะทำตามลำดับนี้

1. อ่าน PATH ล่าสุดจาก Windows แล้วตรวจว่ามี `php`, `npm`, `backend/.env` และ `frontend/.env` ถ้าขาดจะบอกว่าต้องทำอะไร
2. เปิด MySQL ถ้ายังไม่เปิด (หา `mysqld` จาก PATH และใช้ `my.ini` ในโฟลเดอร์ MySQL)
3. รัน `php artisan migrate` และ `php artisan db:seed` ทุกครั้ง หลัง merge งานของเพื่อนจึงได้ตารางใหม่และข้อมูลสมมติใหม่ทันทีโดยไม่ต้องจำคำสั่ง seed สร้างเฉพาะข้อมูลที่ยังไม่มี ไม่เขียนทับค่าที่แก้ไว้ระหว่างทดสอบ (เช่น role รหัสผ่าน ประเภทพนักงาน) ถ้าต้องการกลับไปเป็นข้อมูลตั้งต้นให้รัน `php artisan migrate:fresh --seed`
4. เปิด Backend และ Frontend คนละหน้าต่าง ถ้า `frontend/node_modules` ยังไม่มีจะรัน `npm install` ให้ก่อน
5. เปิด Queue worker อีกหน้าต่าง เพราะอีเมลของระบบ เช่น ลิงก์ตั้งรหัสผ่าน ส่งผ่าน queue ถ้าไม่มีตัวนี้อีเมลจะค้างอยู่ หน้าต่างนี้วนรัน `php artisan queue:work --stop-when-empty` ทุก 3 วินาที แต่ละรอบเป็น php ตัวใหม่ จึงอ่าน `.env` และโค้ดล่าสุดเสมอ แก้ `.env` (เช่น ค่า `MAIL_*`) แล้วมีผลทันทีโดยไม่ต้องเปิดใหม่ (ไม่ใช้ `queue:listen` เพราะอ่าน `.env` ครั้งเดียวตอนเริ่ม แล้วใช้ค่าเดิมไปตลอด)
6. ตรวจว่าเรียก `/api/v1/health` ผ่าน Vite ได้ แล้วเปิดเบราว์เซอร์ที่ http://localhost:5173

ตัวที่เปิดอยู่แล้วจะถูกข้าม จึงรันซ้ำได้โดยไม่เปิดซ้อน ยกเว้น Queue worker แบบเดิม (`queue:listen` หรือ `queue:work` ที่เปิดค้างไว้เอง) ซึ่งสคริปต์จะปิดแล้วเปิดแบบใหม่แทน เพื่อไม่ให้ใช้ค่า `.env` เก่าและไม่ให้สองตัวแย่งงานกัน ปิดระบบด้วยการปิดหน้าต่าง Backend, Frontend และ Queue worker

> **เรื่อง PATH ของ Terminal ที่เปิดค้างไว้:** Windows ไม่ส่ง PATH ใหม่ให้หน้าต่างที่เปิดอยู่แล้ว Terminal (รวมถึง Terminal ใน VS Code) ที่เปิดไว้ก่อนติดตั้ง PHP, Composer หรือ MySQL จึงยังหาคำสั่งเหล่านี้ไม่เจอ
>
> - `dev.bat` อ่าน PATH ล่าสุดเองทุกครั้ง จึงใช้ได้ทันทีใน Terminal เดิม และหน้าต่าง Backend ที่สคริปต์เปิดก็ได้ PATH ใหม่ไปด้วย
> - ถ้าจะพิมพ์คำสั่งเอง เช่น `php artisan ...` หรือ `composer ...` ต้องปิด Terminal แล้วเปิดใหม่ 1 ครั้ง (ใน VS Code ให้ปิด Terminal ทุกอัน หรือเปิด VS Code ใหม่)

**วิธีเปิดเอง:** เปิด 3 อย่างตามลำดับ โดยใช้ Terminal แยกสำหรับ Backend และ Frontend

1. MySQL: ถ้าไม่ได้ติดตั้งเป็น Windows Service ต้องเปิดเองทุกครั้งหลังเปิดเครื่อง ด้วย `mysqld --defaults-file=<โฟลเดอร์ MySQL>\my.ini`
2. Backend: ใน `backend/` รัน `php artisan serve --port=8000`
3. Frontend: ใน `frontend/` รัน `npm run dev`

| ที่อยู่ | ใช้ทำอะไร |
|---|---|
| http://localhost:5173 | หน้าเว็บ React (ใช้ที่อยู่นี้ ไม่ใช้ `127.0.0.1` เพราะ cookie ของการเข้าสู่ระบบผูกกับ `localhost`) |
| http://localhost:8000/api/v1/health | ตรวจว่า API ทำงานและเวลาเป็น Asia/Bangkok |
| http://localhost:8000/up | ตรวจว่า Laravel ทำงาน |

ตอนพัฒนา React เรียก `/api` และ `/sanctum` ผ่าน proxy ของ Vite ไปที่ Laravel (`frontend/vite.config.js`) เพื่อให้หน้าเว็บกับ API อยู่โดเมนเดียวกันเหมือนบน NGINX ตาม ADR-0003 จึงไม่ต้องตั้ง CORS

ปิดระบบด้วย `Ctrl + C` ใน Terminal ของ Backend และ Frontend ส่วน MySQL ปิดด้วย `mysqladmin -u root -p shutdown`

### บัญชีสำหรับทดลองใช้

`php artisan migrate --seed` (หรือ `migrate:fresh --seed` เพื่อล้างแล้วสร้างใหม่) สร้างบริษัทสมมติ 2 แห่งและบัญชีสมมติตามตารางนี้ รหัสผ่านทุกบัญชีคือค่า `SEED_DEFAULT_PASSWORD` ใน `backend/.env` ของเครื่องตนเอง จึงไม่มีรหัสผ่านอยู่ใน repo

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

พนักงานสมมติอื่น (เช่น YES921–YES929 ของทดลองงาน และ YES931–YES933 ของใบลา) ได้บัญชี Employee อีเมล `<รหัสพนักงานตัวเล็ก>@example.com` สถานะรอตั้งรหัสผ่าน จาก `EmployeeAccountSeeder` เพื่อให้จำนวนบัญชีเท่ากับจำนวนพนักงานเหมือนระบบจริง

ทดสอบ API ด้วย Postman: นำเข้า `docs/postman/yes-management.postman_collection.json` และ `docs/postman/local.postman_environment.json` ใส่รหัสผ่านในตัวแปร `password` ของ environment แล้วเรียก "0. ขอ CSRF cookie" ก่อนคำขออื่น

### คำสั่งที่ใช้บ่อย

| ทำอะไร | คำสั่ง | รันที่ |
|---|---|---|
| รันเทสต์ทั้งหมด | `php artisan test` | `backend/` |
| รันเทสต์บางไฟล์ | `php artisan test --filter=HealthCheckTest` | `backend/` |
| สร้าง migration | `php artisan make:migration create_<ชื่อตาราง>_table` | `backend/` |
| รัน migration | `php artisan migrate` | `backend/` |
| ล้างฐานข้อมูลพัฒนาแล้วสร้างใหม่พร้อมข้อมูลสมมติ | `php artisan migrate:fresh --seed` | `backend/` |
| ดูรายการ endpoint | `php artisan route:list --path=api` | `backend/` |
| ดูอีเมลที่ระบบส่ง (ตอน `MAIL_MAILER=log`) | เปิด `storage/logs/laravel.log` | `backend/` |
| ส่งลิงก์ยืนยันอีเมลและตั้งรหัสผ่านให้บัญชีที่ยังไม่ตั้งรหัส | `php artisan account:send-setup-link <อีเมล>` | `backend/` |
| ส่งอีเมลที่ค้างใน queue (ถ้าไม่ได้เปิดผ่าน dev.bat) · หลังแก้ `.env` ต้องปิดแล้วรันใหม่ | `php artisan queue:listen` | `backend/` |
| เปิดงานตามเวลา (ปฏิทินวันหยุด: สร้างร่างปีหน้าในเดือนธันวาคม และขึ้นปีใหม่ 1 ม.ค. โดยตรวจทุกชั่วโมงเพื่อตามเก็บรอบที่พลาด · ADR-0007 · ทดลองงาน: แจ้ง HR ทุกวัน 08:00 · ส่งอีเมลที่ค้างใน queue ทุกนาที) | `php artisan schedule:work` | `backend/` |
| สั่งงานปฏิทินวันหยุดทันทีโดยไม่รอเวลา | `php artisan holidays:prepare-next-year` / `php artisan holidays:rollover` | `backend/` |
| ส่งอีเมลแจ้ง HR ก่อนครบทดลองงานทันทีโดยไม่รอเวลา (Feature 8) | `php artisan probation:send-alerts` | `backend/` |
| จัดรูปแบบโค้ด PHP ก่อนเปิด pull request | `./vendor/bin/pint` | `backend/` |
| ล้าง cache ของ config หลังแก้ `.env` | `php artisan config:clear` | `backend/` |
| build หน้าเว็บสำหรับเซิร์ฟเวอร์ | `npm run build` (ผลอยู่ใน `dist/`) | `frontend/` |
| ตรวจโค้ด React | `npm run lint` | `frontend/` |

ข้อมูลใน seed ต้องเป็นข้อมูลสมมติเท่านั้น ห้ามใช้ข้อมูลพนักงานจริง (ดู `CLAUDE.md`)

### เริ่มงาน Feature ใหม่

1. แตก branch จาก `main` ตั้งชื่อตามเลข Feature เช่น `git checkout -b feature/f4-attendance`
2. ตกลงสัญญา API ใน [docs/postman/](docs/postman/) ก่อน แล้วแยกกันทำ Backend และ Frontend
3. Backend เขียนเทสต์ตามกรณีใน [docs/test-plan.md](docs/test-plan.md) และตรวจสิทธิ์ตาม ADR-0006 ทุก endpoint
4. Frontend วางหน้าที่ `frontend/src/pages/` ใช้คอมโพเนนต์กลางจาก `frontend/src/components/common/` และเรียก API ผ่าน `frontend/src/api/client.js` เท่านั้น
5. เปิด pull request ให้อีกคนตรวจตามเทมเพลตใน `.github/pull_request_template.md`

## ปัญหาที่พบบ่อย

| อาการ | สาเหตุ | วิธีแก้ |
|---|---|---|
| `php`, `composer` หรือ `mysql` is not recognized | Terminal เปิดก่อนเพิ่ม PATH | ปิดแล้วเปิด Terminal ใหม่ หรือเปิด VS Code ใหม่ ส่วน `dev.bat` อ่าน PATH ล่าสุดเองจึงใช้ได้ทันที |
| `could not find driver` ตอน migrate | ยังไม่เปิด `pdo_mysql` ใน `php.ini` | เปิด extension ตามข้อ 2 แล้วตรวจด้วย `php -m` |
| `SQLSTATE[HY000] [2002]` ต่อฐานข้อมูลไม่ได้ | MySQL ยังไม่เปิด | เปิด MySQL ตามหัวข้อ "เปิดระบบ" |
| MySQL เปิดไม่ขึ้นเพราะ port 3306 ถูกใช้ | MySQL หรือ MariaDB ของ XAMPP เปิดอยู่ | ปิด MySQL ใน XAMPP Control Panel |
| `npm run dev` แจ้งว่า Node version ไม่รองรับ | Node ต่ำกว่า 20.19 | ติดตั้ง Node 22 LTS |
| เรียก API แล้วได้ 419 | เปิดหน้าเว็บด้วย `127.0.0.1` หรือ cookie หมดอายุ | เปิดด้วย http://localhost:5173 แล้วโหลดหน้าใหม่ |
| หน้าเว็บขึ้น "ไม่สามารถเชื่อมต่อกับระบบหลังบ้านได้" และ Console แจ้ง `502 (Bad Gateway)` | Vite รันอยู่แต่ Backend ไม่ได้รัน หรือรันคนละ port จึงส่งคำขอต่อไม่ได้ | รัน `php artisan serve --port=8000` หรือแก้ `DEV_API_PROXY_TARGET` ใน `frontend/.env` |
| เวลาในระบบช้ากว่าจริง 7 ชั่วโมง | เขตเวลาไม่ใช่ Asia/Bangkok | ตรวจ `APP_TIMEZONE` ใน `backend/.env` และ `default-time-zone` ใน `my.ini` แล้วรัน `php artisan config:clear` |
| ไม่ได้รับอีเมลตั้งรหัสผ่านหรือลืมรหัสผ่าน (ไม่มีใน `laravel.log`) | Queue worker ไม่ได้เปิด อีเมลจึงค้างในตาราง `jobs` | เปิดผ่าน `dev.bat` หรือรัน `php artisan queue:listen` ใน `backend/` |
| แก้ `MAIL_*` ใน `.env` แล้ว แต่อีเมลยังลง `laravel.log` หรือยังใช้ผู้ส่งเดิม | Queue worker แบบ `queue:listen` เปิดไว้ก่อนแก้ `.env` จึงยังใช้ค่าเก่า | รัน `.\dev.bat` ใหม่ สคริปต์จะปิด worker เดิมและเปิดแบบใหม่ที่อ่าน `.env` ล่าสุดทุกรอบ หรือถ้ารัน `queue:listen` เอง ให้กด Ctrl + C แล้วรันใหม่ |
| Gmail ตอบ `535 5.7.8 Username and Password not accepted` | `MAIL_PASSWORD` ไม่ใช่ App Password ของบัญชีเดียวกับ `MAIL_USERNAME` | เปิด 2-Step Verification แล้วสร้าง App Password ที่ myaccount.google.com/apppasswords ในบัญชีเดียวกัน วางรหัส 16 ตัวโดยไม่มีช่องว่าง |
| กด "นำเข้าวันหยุดราชการไทย" แล้วขึ้น `HOLIDAY_FEED_UNAVAILABLE` และ `laravel.log` มี `cURL error 60: unable to get local issuer certificate` | PHP ไม่มีรายการใบรับรอง CA จึงตรวจ HTTPS ของ Google ไม่ผ่าน (พบบ่อยใน PHP แบบ zip บน Windows) | ดูหัวข้อ "ตั้งค่าใบรับรอง CA ให้ PHP" ด้านล่าง · ระหว่างนี้ใช้ส่วน "นำเข้าจากไฟล์ .ics" ในหน้าปฏิทินแทนได้ (กดลิงก์ดาวน์โหลดไฟล์แล้วอัปโหลด) · ห้ามแก้โดยปิดการตรวจ SSL ในโค้ด เพราะจะถูกปลอมข้อมูลวันหยุดได้ |
| ขึ้น `HOLIDAY_FEED_UNAVAILABLE` แต่ `laravel.log` ไม่มี cURL error 60 | เครื่องออกอินเทอร์เน็ตไม่ได้ หรือ feed ของ Google ไม่ตอบชั่วคราว | ลองใหม่ภายหลัง หรือใช้ "นำเข้าจากไฟล์ .ics" ในหน้าปฏิทิน (ดาวน์โหลดไฟล์ผ่านเบราว์เซอร์แล้วอัปโหลด) หรือเพิ่มวันหยุดเอง (ADR-0007) |
| ต่อ Wi-Fi ออฟฟิศแล้ว แต่ check in ขึ้น `OUTSIDE_NETWORK` | IP สาธารณะของออฟฟิศเปลี่ยน แต่ชื่อโดเมน (Dynamic DNS) ยังชี้ไป IP เดิม | ทำตาม [docs/office-wifi-ddns.md](docs/office-wifi-ddns.md) หัวข้อ "ถ้า check in ไม่ได้" |

### ตั้งค่าใบรับรอง CA ให้ PHP

ทำครั้งเดียวต่อเครื่อง เพื่อให้ Backend เรียก HTTPS ภายนอกได้ เช่น feed วันหยุดของ Google (ADR-0007)

1. ดูตำแหน่ง `php.ini` ที่ใช้อยู่: `php --ini` (บรรทัด "Loaded Configuration File")
2. ดาวน์โหลด `cacert.pem` จาก https://curl.se/docs/caextract.html ไปไว้โฟลเดอร์เดียวกับ `php.ini`
3. สำรอง `php.ini` แล้วแก้ 2 บรรทัด (ลบ `;` หน้าบรรทัด และใช้ `/` ในพาธ) เช่น
   ```ini
   curl.cainfo = "C:/path/to/php/cacert.pem"
   openssl.cafile = "C:/path/to/php/cacert.pem"
   ```
4. ตรวจว่าใช้ค่าใหม่แล้ว: `php -r "echo ini_get('curl.cainfo');"`
5. ปิดแล้วเปิด Backend ใหม่ (`php artisan serve` หรือ `dev.bat`) เพราะ PHP อ่าน `php.ini` ตอนเริ่มทำงานเท่านั้น

ควรดาวน์โหลด `cacert.pem` ใหม่ปีละครั้งเพราะรายการ CA มีการปรับปรุง เซิร์ฟเวอร์ Linux ส่วนใหญ่มี CA bundle ของระบบอยู่แล้วจึงไม่ต้องทำขั้นนี้
| login ได้ 419 ใน Postman | ยังไม่ได้ขอ CSRF cookie | เรียกคำขอ "0. ขอ CSRF cookie" ใน collection ก่อน |
| แก้ `.env` แล้วไม่มีผล | Laravel cache config ไว้ | รัน `php artisan config:clear` แล้วรัน Backend ใหม่ |

## วิธีทำงานร่วมกัน

- branch `main` ห้าม push ตรง ทุกงานผ่าน pull request ที่อีกคนตรวจ
  - ตั้ง Branch protection ของ `main` บน GitHub (Settings → Branches) ให้ต้องผ่าน pull request และมีผู้อนุมัติอย่างน้อย 1 คน เพราะกติกาในเอกสารอย่างเดียวบังคับไม่ได้
- ตั้งชื่อ branch ตามเลข Feature เช่น `feature/f4-attendance`
- กำหนดสัญญา API ใน [docs/postman/](docs/postman/) ก่อนเริ่มแต่ละ Feature
- Feature เสร็จเมื่อผ่านเกณฑ์ใน `.github/pull_request_template.md`
