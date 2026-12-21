<?php

namespace App\Support\Employees;

use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

/**
 * คำนวณช่วงฝึกงานของนักศึกษาฝึกงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN3, IN4)
 * จำนวนเดือนขั้นต่ำและค่าเริ่มต้นส่งเข้ามาจาก SYSTEM_SETTING.internship_months (ห้าม hard-code)
 * นับรวมวันแรกและวันสุดท้าย: เริ่ม 2027-01-05 ครบ 4 เดือนคือสิ้นสุด 2027-05-04
 * วันเริ่มปลายเดือนใช้ addMonthsNoOverflow: เริ่ม 2027-10-31 ครบ 4 เดือนคือ 2028-02-28 (ไม่ล้นไปเดือนมีนาคม)
 */
class InternshipPeriod
{
    /** วันสิ้นสุดที่ครบจำนวนเดือนพอดี ใช้เป็นทั้งค่าเริ่มต้นและวันสิ้นสุดที่เร็วที่สุดที่บันทึกได้ */
    public static function endAfter(CarbonInterface|string $start, int $months): Carbon
    {
        return Carbon::parse($start)->startOfDay()->addMonthsNoOverflow($months)->subDay();
    }

    /**
     * ระยะเวลาฝึกงาน · total_days นับรวมวันแรกและวันสุดท้าย · months / days นับเดือนเต็มจากวันเริ่มด้วยกติกาเดียวกับ endAfter
     * จึงได้ "4 เดือน" พอดีเมื่อใช้วันสิ้นสุดค่าเริ่มต้น · วันสิ้นสุดก่อนวันเริ่ม = null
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

    private static function label(int $months, int $days): string
    {
        $parts = array_filter([
            $months > 0 ? "{$months} เดือน" : null,
            $days > 0 ? "{$days} วัน" : null,
        ]);

        return implode(' ', $parts);
    }
}
