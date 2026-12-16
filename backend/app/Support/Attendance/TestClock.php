<?php

namespace App\Support\Attendance;

use App\Models\User;

/**
 * สิทธิ์ใช้เครื่องมือทดสอบเวลาในหน้าลงเวลา (ผู้ดูแลโครงการตัดสิน 16 ธ.ค. 2569)
 * - กำหนดเวลาเองผ่าน header X-Dev-Now (middleware DevTimeTravel) และรีเซตการลงเวลาของวันที่ทดสอบ
 * - APP_ENV=local: ทุกคน (ใช้ตอนพัฒนาและเทสต์อัตโนมัติ)
 * - เซิร์ฟเวอร์อื่นรวม production: เฉพาะ Super admin เพื่อทดสอบหลัง deploy · role อื่นยังใช้เวลาเซิร์ฟเวอร์จริงเสมอตาม test-plan L9
 */
class TestClock
{
    public static function allowedFor(?User $user): bool
    {
        return app()->environment('local') || ($user?->isSuperAdmin() ?? false);
    }
}
