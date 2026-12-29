<?php

namespace App\Support\Leave;

use App\Models\SystemSetting;
use Carbon\CarbonInterface;
use Carbon\CarbonPeriod;

/**
 * นับจำนวนวันลา (Feature 5 · test-plan Q6, Q7, Q14) ไม่ใช้ฐานข้อมูล
 * เสาร์-อาทิตย์นับเมื่อใบลาคร่อม คืออยู่ระหว่างวันทำงานวันแรกและวันสุดท้ายที่ลา (ผู้ใช้กำหนด 28 ธ.ค. 2569 · ลาศุกร์ถึงจันทร์ = 4 วัน)
 * วันหยุดในปฏิทินของพนักงานไม่นับ ยกเว้นประเภทที่ counts_holidays = true (ลาคลอด นับทุกวันตามกฎหมายแรงงาน)
 * ลาครึ่งวัน (am / pm) นับ 0.5 วัน · ลารายชั่วโมงนับ ชั่วโมง ÷ ชั่วโมงทำงานต่อวัน (SYSTEM_SETTING.leave_hours_per_day)
 * หน้าจอ (LeaveRequestForm) ใช้วิธีนับเดียวกัน
 */
class LeaveDays
{
    /**
     * ต้องส่งช่วงเต็มของใบลา ห้ามตัดช่วงก่อน มิฉะนั้นจะไม่รู้ว่าใบลาคร่อมเสาร์-อาทิตย์
     * ใบลาที่บันทึกแล้วและต้องการเฉพาะบางช่วงให้ใช้ LeaveService::chargedDates
     *
     * @param  array<string, true>  $holidays  วันหยุด รูปแบบ Y-m-d เป็น key
     * @param  bool  $countsWeekends  false = กติกาเดิมก่อน 28 ธ.ค. 2569 ที่ไม่นับเสาร์-อาทิตย์เลย
     * @return list<string> วันที่ถูกนับเป็นวันลา
     */
    public static function chargeableDates(
        CarbonInterface $start, CarbonInterface $end, array $holidays, bool $countsHolidays, bool $countsWeekends = true,
    ): array {
        $dates = [];
        $weekends = []; // เสาร์-อาทิตย์หลังวันลาล่าสุด นับเมื่อพบวันลาวันถัดไป
        foreach (CarbonPeriod::create($start->copy()->startOfDay(), $end->copy()->startOfDay()) as $day) {
            $iso = $day->format('Y-m-d');
            if ($countsHolidays) {
                $dates[] = $iso;
            } elseif (isset($holidays[$iso])) {
                continue;
            } elseif (! $day->isWeekend()) {
                array_push($dates, ...$weekends, ...[$iso]);
                $weekends = [];
            } elseif ($countsWeekends && $dates !== []) {
                $weekends[] = $iso;
            }
        }

        return $dates;
    }

    /** @param  array<string, true>  $holidays */
    public static function count(
        CarbonInterface $start, CarbonInterface $end, string $period, array $holidays, bool $countsHolidays,
        ?float $hours = null, ?float $hoursPerDay = null, bool $countsWeekends = true,
    ): float {
        $dates = self::chargeableDates($start, $end, $holidays, $countsHolidays, $countsWeekends);
        if ($period === 'hourly') {
            return $dates === [] || ! $hours || ! $hoursPerDay ? 0.0 : self::hoursToDays($hours, $hoursPerDay);
        }
        if ($period !== 'full') {
            return $dates === [] ? 0.0 : 0.5;
        }

        return (float) count($dates);
    }

    /** แปลงชั่วโมงเป็นวัน ทศนิยม 3 ตำแหน่ง (เช่น 1 ชม. ÷ 8 = 0.125) */
    public static function hoursToDays(float $hours, float $hoursPerDay): float
    {
        return round($hours / $hoursPerDay, 3);
    }

    /** "HH:MM" หรือ "HH:MM:SS" เป็นนาทีนับจากเที่ยงคืน */
    public static function minutes(string $time): int
    {
        [$h, $m] = array_map('intval', explode(':', $time));

        return $h * 60 + $m;
    }

    /**
     * ช่วงเวลา (นาที) ของใบลาไม่ถึงวัน · full คืน null (ทั้งวัน)
     * am = เข้างาน–half_day_split · pm = half_day_split–เลิกงาน · hourly = start_time–end_time (อ่านจาก SYSTEM_SETTING ทุกครั้ง)
     *
     * @return array{0: int, 1: int}|null
     */
    public static function window(string $period, ?string $startTime, ?string $endTime, ?SystemSetting $setting): ?array
    {
        return match (true) {
            $period === 'hourly' && $startTime !== null && $endTime !== null => [self::minutes($startTime), self::minutes($endTime)],
            $period === 'am' && $setting !== null => [self::minutes($setting->work_start), self::minutes($setting->half_day_split)],
            $period === 'pm' && $setting !== null => [self::minutes($setting->half_day_split), self::minutes($setting->work_end)],
            default => null,
        };
    }

    /**
     * ช่วงลา 2 ช่วงซ้อนกันหรือไม่ · ใบไม่ถึงวัน (ครึ่งเช้า ครึ่งบ่าย รายชั่วโมง) ของวันเดียวกันซ้อนเมื่อช่วงเวลาทับกัน
     * ไม่ส่งช่วงเวลามา: ครึ่งเช้ากับครึ่งบ่ายไม่ซ้อนกัน ส่วนรายชั่วโมงถือว่าซ้อนกับใบไม่ถึงวันอื่นทุกใบ (ปลอดภัยไว้ก่อน)
     *
     * @param  array{0: int, 1: int}|null  $aWindow
     * @param  array{0: int, 1: int}|null  $bWindow
     */
    public static function overlaps(
        CarbonInterface $aStart, CarbonInterface $aEnd, string $aPeriod,
        CarbonInterface $bStart, CarbonInterface $bEnd, string $bPeriod,
        ?array $aWindow = null, ?array $bWindow = null,
    ): bool {
        if ($aStart->gt($bEnd) || $bStart->gt($aEnd)) {
            return false;
        }
        if ($aPeriod === 'full' || $bPeriod === 'full') {
            return true;
        }
        if ($aWindow !== null && $bWindow !== null) {
            return $aWindow[0] < $bWindow[1] && $bWindow[0] < $aWindow[1];
        }

        return $aPeriod === $bPeriod || $aPeriod === 'hourly' || $bPeriod === 'hourly';
    }
}
