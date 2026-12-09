<?php

namespace App\Support\Leave;

use Carbon\CarbonInterface;
use Carbon\CarbonPeriod;

/**
 * นับจำนวนวันลา (Feature 5 · test-plan Q6, Q7, Q14) ไม่ใช้ฐานข้อมูล
 * ไม่นับเสาร์-อาทิตย์และวันหยุดในปฏิทินของพนักงาน ยกเว้นประเภทที่ counts_holidays = true (ลาคลอด นับทุกวันตามกฎหมายแรงงาน)
 * ลาครึ่งวัน (am / pm) นับ 0.5 วัน · หน้าจอ (LeaveRequestForm) ใช้วิธีนับเดียวกัน
 */
class LeaveDays
{
    /**
     * @param  array<string, true>  $holidays  วันหยุด รูปแบบ Y-m-d เป็น key
     * @return list<string> วันที่ถูกนับเป็นวันลา
     */
    public static function chargeableDates(CarbonInterface $start, CarbonInterface $end, array $holidays, bool $countsHolidays): array
    {
        $dates = [];
        foreach (CarbonPeriod::create($start->copy()->startOfDay(), $end->copy()->startOfDay()) as $day) {
            $iso = $day->format('Y-m-d');
            if ($countsHolidays || (! $day->isWeekend() && ! isset($holidays[$iso]))) {
                $dates[] = $iso;
            }
        }

        return $dates;
    }

    /** @param  array<string, true>  $holidays */
    public static function count(CarbonInterface $start, CarbonInterface $end, string $period, array $holidays, bool $countsHolidays): float
    {
        $dates = self::chargeableDates($start, $end, $holidays, $countsHolidays);
        if ($period !== 'full') {
            return $dates === [] ? 0.0 : 0.5;
        }

        return (float) count($dates);
    }

    /** ช่วงลา 2 ช่วงซ้อนกันหรือไม่ · ครึ่งเช้ากับครึ่งบ่ายของวันเดียวกันไม่ซ้อนกัน */
    public static function overlaps(
        CarbonInterface $aStart, CarbonInterface $aEnd, string $aPeriod,
        CarbonInterface $bStart, CarbonInterface $bEnd, string $bPeriod,
    ): bool {
        if ($aStart->gt($bEnd) || $bStart->gt($aEnd)) {
            return false;
        }

        return ! ($aPeriod !== 'full' && $bPeriod !== 'full' && $aPeriod !== $bPeriod);
    }
}
