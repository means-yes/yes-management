<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Symfony\Component\HttpFoundation\Response;

/**
 * เครื่องมือทดสอบ Feature 4 ตอนพัฒนาเท่านั้น: ตั้งเวลาเซิร์ฟเวอร์ของคำขอนี้จาก header X-Dev-Now (เช่น 2027-03-01 09:35:00)
 * ทำงานเฉพาะ APP_ENV=local เพราะ test-plan L9 บังคับให้ใช้เวลาเซิร์ฟเวอร์จริง หากเปิดบนเซิร์ฟเวอร์จริงพนักงานจะกำหนดเวลาเข้างานเองได้
 */
class DevTimeTravel
{
    public const HEADER = 'X-Dev-Now';

    public function handle(Request $request, Closure $next): Response
    {
        $value = $request->header(self::HEADER);
        if ($value === null || ! app()->environment('local')) {
            return $next($request);
        }

        // คืนค่าเดิมหลังจบคำขอ (ไม่ล้างทิ้ง) เพื่อไม่กระทบเวลาที่เทสต์ตรึงไว้
        $previous = Carbon::getTestNow();
        try {
            Carbon::setTestNow(Carbon::parse($value, config('app.timezone')));

            return $next($request);
        } finally {
            Carbon::setTestNow($previous);
        }
    }
}
