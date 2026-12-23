<?php

namespace App\Support\Employees;

use App\Models\Employee;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

/**
 * อายุงานของพนักงานประจำ (ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan TN1, TN2)
 * นับจากวันเริ่มงานของรอบการจ้างปัจจุบัน (กลับมาร่วมงานนับใหม่ · ย้ายบริษัทนับต่อเนื่อง) ถึงวันนี้ · ลาออกแล้วหยุดที่วันสิ้นสุดการจ้าง
 */
class Tenure
{
    /** @return array{years: int, months: int, days: int}|null null = ไม่ใช่พนักงานประจำ ไม่มีวันเริ่มงาน หรือยังไม่ถึงวันเริ่มงาน */
    public static function of(Employee $employee): ?array
    {
        $start = $employee->org?->start_date;
        if ($employee->employment?->employee_type !== 'permanent' || $start === null) {
            return null;
        }
        $end = $employee->status === Employee::STATUS_ACTIVE ? null : $employee->periods->last()?->end_date;

        return self::between($start, $end ?? now());
    }

    /**
     * ปี เดือน วันเต็มระหว่าง 2 วัน (วันเริ่มงานวันแรก = 0 วัน ครบรอบวันเดียวกันของปีถัดไป = 1 ปี)
     *
     * @return array{years: int, months: int, days: int}|null
     */
    public static function between(CarbonInterface|string $start, CarbonInterface|string $until): ?array
    {
        $from = Carbon::parse($start)->startOfDay();
        $to = Carbon::parse($until)->startOfDay();
        if ($to->lt($from)) {
            return null;
        }

        $months = ($to->year - $from->year) * 12 + $to->month - $from->month;
        if ($from->copy()->addMonthsNoOverflow($months)->gt($to)) {
            $months--;
        }

        return [
            'years' => intdiv($months, 12),
            'months' => $months % 12,
            'days' => (int) $from->copy()->addMonthsNoOverflow($months)->diffInDays($to),
        ];
    }
}
