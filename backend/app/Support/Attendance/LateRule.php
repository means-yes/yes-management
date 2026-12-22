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
     * เทียบระดับวินาทีพร้อมช่วงผ่อนผัน g วินาที (SYSTEM_SETTING.late_grace_seconds · ผู้ใช้กำหนด 22 ธ.ค. 2569 · test-plan L21):
     * ไม่เกิน work_start + g = ตรงเวลา · เกิน late_threshold + g = ขาดครึ่งเช้า · ระหว่างนั้น = สาย
     * เช่น g = 59: 09:30:59 ตรงเวลา · 09:31:00 สาย · 09:40:59 สาย · 09:41:00 ขาดครึ่งเช้า
     * g = 0: 09:30:00 ตรงเวลา · 09:30:01 สาย · 09:40:00 สาย · 09:40:01 ขาดครึ่งเช้า
     *
     * @param  string  $workInTime  เวลาเข้างาน รูปแบบ H:i หรือ H:i:s
     * @param  string  $lateThreshold  SYSTEM_SETTING.late_threshold รูปแบบ H:i หรือ H:i:s
     */
    public static function classify(CarbonInterface $checkIn, string $workInTime, string $lateThreshold, int $graceSeconds = 0): string
    {
        $at = $checkIn->hour * 3600 + $checkIn->minute * 60 + $checkIn->second;
        $grace = max(0, $graceSeconds);

        return match (true) {
            $at <= self::seconds($workInTime) + $grace => Attendance::ON_TIME,
            $at > self::seconds($lateThreshold) + $grace => Attendance::ABSENT_HALF_MORNING,
            default => Attendance::LATE,
        };
    }

    /**
     * เวลาแรกที่นับขาดครึ่งเช้า = late_threshold + ช่วงผ่อนผัน + 1 วินาที สำหรับแสดงบนหน้าจอ
     * ลงตัวนาทีแสดง H:i (เช่น ผ่อนผัน 59 → 09:41) ไม่ลงตัวแสดง H:i:s (เช่น ผ่อนผัน 0 → 09:40:01)
     */
    public static function halfDayFrom(string $lateThreshold, ?int $graceSeconds): string
    {
        $total = self::seconds($lateThreshold) + max(0, (int) $graceSeconds) + 1;
        $time = sprintf('%02d:%02d', intdiv($total, 3600) % 24, intdiv($total % 3600, 60));

        return $total % 60 === 0 ? $time : $time.sprintf(':%02d', $total % 60);
    }

    /** วินาทีนับจากเที่ยงคืนของเวลารูปแบบ H:i หรือ H:i:s */
    public static function seconds(string $time): int
    {
        [$h, $m, $s] = array_map('intval', explode(':', self::normalize($time)));

        return $h * 3600 + $m * 60 + $s;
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
