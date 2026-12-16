<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use App\Support\Attendance\TestClock;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Symfony\Component\HttpFoundation\Response;

/**
 * เครื่องมือทดสอบเวลา Feature 4: ตั้งเวลาเซิร์ฟเวอร์ของคำขอนี้จาก header X-Dev-Now (รูปแบบ Y-m-d H:i:s เช่น 2027-03-01 09:35:00)
 * ใช้ได้ตาม TestClock::allowedFor: APP_ENV=local ทุกคน · เซิร์ฟเวอร์อื่นเฉพาะ Super admin (แก้ 16 ธ.ค. 2569 เดิม local เท่านั้น)
 * role อื่นนอก local ไม่สนใจ header นี้ เพราะ test-plan L9 บังคับให้ใช้เวลาเซิร์ฟเวอร์จริง มิฉะนั้นพนักงานจะกำหนดเวลาเข้างานเองได้
 * ต้องวางหลัง auth:sanctum เพื่อให้อ่านผู้ใช้ได้
 */
class DevTimeTravel
{
    public const HEADER = 'X-Dev-Now';

    public function handle(Request $request, Closure $next): Response
    {
        $value = $request->header(self::HEADER);
        if ($value === null || ! TestClock::allowedFor($request->user())) {
            return $next($request);
        }

        // รับเฉพาะรูปแบบ Y-m-d H:i:s ที่เป็นวันเวลาจริง (เช่น 2027-02-30 ไม่ผ่าน) · ไม่ผ่านแจ้ง 422 แทน 500
        $value = trim($value);
        try {
            $time = Carbon::createFromFormat('Y-m-d H:i:s', $value, config('app.timezone'));
        } catch (\Throwable) {
            $time = null;
        }
        if (! $time instanceof Carbon || $time->format('Y-m-d H:i:s') !== $value) {
            throw new ApiException(422, 'INVALID_TEST_TIME', 'เวลาทดสอบไม่ถูกต้อง กรุณาระบุในรูปแบบ ปปปป-ดด-วว ชช:นน:วว');
        }

        // คืนค่าเดิมหลังจบคำขอ (ไม่ล้างทิ้ง) เพื่อไม่กระทบเวลาที่เทสต์ตรึงไว้
        $previous = Carbon::getTestNow();
        try {
            Carbon::setTestNow($time);

            return $next($request);
        } finally {
            Carbon::setTestNow($previous);
        }
    }
}
