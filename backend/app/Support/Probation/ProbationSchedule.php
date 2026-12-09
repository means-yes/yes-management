<?php

namespace App\Support\Probation;

use Carbon\CarbonImmutable;

/**
 * กฎคำนวณวันทดลองงาน (Feature 8) ไม่ใช้ฐานข้อมูล จึงทดสอบเป็น Unit ได้ (test-plan P1–P4)
 * นับทุกวันรวมวันหยุด และนับวันเริ่มเป็นวันที่ 1: ครบกำหนด = วันเริ่ม + (จำนวนวัน − 1)
 */
final class ProbationSchedule
{
    /** @return array{end_date: string, alert_date: string} */
    public static function compute(string $startDate, int $days, int $alertDays): array
    {
        $start = CarbonImmutable::createFromFormat('!Y-m-d', $startDate);
        $end = $start->addDays($days - 1);

        return [
            'end_date' => $end->format('Y-m-d'),
            'alert_date' => $end->subDays($alertDays)->format('Y-m-d'),
        ];
    }

    /** รอบ 119 วันของคนต่างชาติเริ่มวันถัดจากครบช่วงทดลอง 15 วัน (er-diagram.md PROBATION.start_date) */
    public static function nextStageStart(string $preEndDate): string
    {
        return CarbonImmutable::createFromFormat('!Y-m-d', $preEndDate)->addDay()->format('Y-m-d');
    }
}
