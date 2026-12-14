<?php

namespace App\Support\Attendance;

use App\Models\Attendance;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

/**
 * กฎคำนวณการสาย (Feature 4 · test-plan L1–L6, L10–L12, L15)
 * ไม่มีค่ากติกาในคลาสนี้ ทุกค่าส่งเข้ามาจาก SYSTEM_SETTING และ EMPLOYMENT.work_in_time ที่อ่านตอนใช้งาน
 */
class LateRule
{
    /**
     * เทียบระดับวินาที: ไม่เกิน work_in_time = ตรงเวลา · ตั้งแต่ late_threshold (เท่ากันทุกคน) = ขาดครึ่งเช้า · ระหว่างนั้น = สาย
     *
     * @param  string  $workInTime  เวลาเข้างานรายคน รูปแบบ H:i หรือ H:i:s
     * @param  string  $lateThreshold  SYSTEM_SETTING.late_threshold รูปแบบ H:i หรือ H:i:s
     */
    public static function classify(CarbonInterface $checkIn, string $workInTime, string $lateThreshold): string
    {
        $at = $checkIn->format('H:i:s');

        return match (true) {
            $at <= self::normalize($workInTime) => Attendance::ON_TIME,
            $at >= self::normalize($lateThreshold) => Attendance::ABSENT_HALF_MORNING,
            default => Attendance::LATE,
        };
    }

    /**
     * สรุปรายปีปฏิทิน: ยอดสายสะสม (late_count) นับต่อเนื่องไม่จำกัด ไม่ถูกหักเมื่อแปลง
     * ทุก ๆ late_count_limit ครั้งคิดเป็นขาดครึ่งเช้า 1 ครั้ง (เช่น เกณฑ์ 3: สาย 7 ครั้ง = ขาดครึ่งเช้า 2 ครั้ง เศษ 1) เศษที่ไม่ครบเริ่มนับใหม่ทุกปี
     * ผู้เรียกต้องส่งเฉพาะจำนวนสายที่ไม่ได้รับการยกเว้นของปีเดียวกัน
     *
     * @return array{late_count: int, converted_absences: int, remainder: int}
     */
    public static function yearSummary(int $lateCount, int $lateCountLimit): array
    {
        $converted = $lateCountLimit > 0 ? intdiv($lateCount, $lateCountLimit) : 0;

        return [
            'late_count' => $lateCount,
            'converted_absences' => $converted,
            'remainder' => $lateCount - $converted * $lateCountLimit,
        ];
    }

    /** เวลาแจ้งเตือน check in = work_in_time ลบ reminder_minutes (รูปแบบ H:i) */
    public static function reminderTime(string $workInTime, int $reminderMinutes): string
    {
        return Carbon::createFromFormat('H:i:s', self::normalize($workInTime))->subMinutes($reminderMinutes)->format('H:i');
    }

    /** ยังไม่ถึงเวลาเปิดรับ check in (test-plan L16) */
    public static function beforeOpen(CarbonInterface $now, string $checkinOpenTime): bool
    {
        return $now->format('H:i:s') < self::normalize($checkinOpenTime);
    }

    public static function normalize(string $time): string
    {
        return strlen($time) === 5 ? $time.':00' : $time;
    }
}
