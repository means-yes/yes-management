<?php

namespace App\Support\Employees;

use App\Support\Probation\ProbationSchedule;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

/**
 * คำนวณช่วงฝึกงานของนักศึกษาฝึกงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN3, IN4)
 * นับเป็นจำนวนวันด้วยสูตรเดียวกับทดลองงาน (ProbationSchedule) จึงนับวันเริ่มเป็นวันที่ 1:
 * วันสิ้นสุด = วันเริ่ม + (จำนวนวัน − 1) และวันแจ้งเตือน = วันสิ้นสุด − จำนวนวันแจ้งเตือน
 * เช่น เริ่ม 2027-01-05 ฝึกงาน 120 วัน สิ้นสุด 2027-05-04 แจ้งเตือนก่อนครบ 20 วัน = 2027-04-14
 * จำนวนวันส่งเข้ามาจาก SYSTEM_SETTING.internship_days / internship_alert_days (ห้าม hard-code)
 */
class InternshipPeriod
{
    /** เศษวันตั้งแต่จำนวนนี้แสดงเป็นอีก 1 เดือน ต่ำกว่านี้ไม่นับ (ใช้กับข้อความเท่านั้น วันที่และจำนวนวันจริงไม่เปลี่ยน) */
    private const ROUND_UP_FROM_DAYS = 10;

    /** @return array{end_date: string, alert_date: string} */
    public static function window(CarbonInterface|string $start, int $days, int $alertDays): array
    {
        $startDate = $start instanceof CarbonInterface ? $start->format('Y-m-d') : Carbon::parse($start)->format('Y-m-d');

        return ProbationSchedule::compute($startDate, $days, $alertDays);
    }

    /**
     * วันสิ้นสุดที่ใช้งานจริง (ผู้ใช้สั่ง 21 ธ.ค. 2569): ค่าที่เก็บไว้ · ไม่มี (นักศึกษาฝึกงานที่เพิ่มก่อนมีระบบคำนวณ)
     * ให้ระบบคำนวณจากวันเริ่ม + จำนวนวันฝึกงานของบริษัท · ไม่รู้วันเริ่มหรือบริษัทยังไม่ตั้งจำนวนวัน = null
     * $custom = HR กำหนดวันสิ้นสุดเอง (EMPLOYMENT.internship_end_mode = custom · 22 ธ.ค. 2569) วันสิ้นสุดว่าง = ยังไม่ทราบ ไม่คำนวณให้
     */
    public static function effectiveEnd(CarbonInterface|string|null $stored, CarbonInterface|string|null $start, ?int $days, bool $custom = false): ?Carbon
    {
        if ($stored !== null) {
            return Carbon::parse($stored)->startOfDay();
        }
        if ($custom || $start === null || $days === null) {
            return null;
        }

        return Carbon::parse(self::window($start, $days, 0)['end_date'])->startOfDay();
    }

    /**
     * ระยะเวลาฝึกงาน · total_days นับรวมวันแรกและวันสุดท้าย · months / days นับเดือนเต็มจากวันเริ่มตามจริง · label ปัดเศษแล้ว
     * วันสิ้นสุดก่อนวันเริ่ม = null
     *
     * @return array{total_days: int, months: int, days: int, label: string}|null
     */
    public static function duration(CarbonInterface|string|null $start, CarbonInterface|string|null $end): ?array
    {
        if ($start === null || $end === null) {
            return null;
        }
        $from = Carbon::parse($start)->startOfDay();
        $until = Carbon::parse($end)->startOfDay()->addDay(); // วันถัดจากวันสุดท้าย
        if ($until->lte($from)) {
            return null;
        }

        $months = 0;
        while ($from->copy()->addMonthsNoOverflow($months + 1)->lte($until)) {
            $months++;
        }
        $days = (int) $from->copy()->addMonthsNoOverflow($months)->diffInDays($until);

        return [
            'total_days' => (int) $from->diffInDays($until),
            'months' => $months,
            'days' => $days,
            'label' => self::label($months, $days),
        ];
    }

    /**
     * ข้อความที่แสดงเป็นเดือนเต็ม: เศษตั้งแต่ 10 วันปัดเป็นอีก 1 เดือน ต่ำกว่า 10 วันไม่นับ (ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan IN34)
     * เช่น 2 เดือน 10 วัน = "3 เดือน" · 2 เดือน 9 วัน = "2 เดือน" · ไม่ครบ 1 เดือนแสดงจำนวนวันจริง · หน้าจอใช้กติกาเดียวกันที่ roundInternship
     */
    private static function label(int $months, int $days): string
    {
        if ($months > 0) {
            $months += $days >= self::ROUND_UP_FROM_DAYS ? 1 : 0;
            $days = 0;
        }
        $parts = array_filter([
            $months > 0 ? "{$months} เดือน" : null,
            $days > 0 ? "{$days} วัน" : null,
        ]);

        return implode(' ', $parts);
    }
}
