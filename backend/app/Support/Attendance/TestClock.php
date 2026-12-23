<?php

namespace App\Support\Attendance;

use App\Models\User;

/**
 * สิทธิ์ใช้เครื่องมือทดสอบเวลาในหน้าลงเวลา
 * - กำหนดเวลาเองผ่าน header X-Dev-Now (middleware DevTimeTravel) และรีเซตการลงเวลาของวันที่ทดสอบ
 * - เฉพาะ Super admin ทุก environment รวม APP_ENV=local (ผู้ดูแลโครงการตัดสิน 22 ธ.ค. 2569 · เดิม 16 ธ.ค. local ใช้ได้ทุกคน)
 * - role อื่นใช้เวลาเซิร์ฟเวอร์จริงเสมอตาม test-plan L9
 */
class TestClock
{
    public static function allowedFor(?User $user): bool
    {
        return $user?->isSuperAdmin() ?? false;
    }
}
