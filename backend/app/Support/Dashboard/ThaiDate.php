<?php

namespace App\Support\Dashboard;

use Carbon\CarbonInterface;

/**
 * ข้อความวันที่ภาษาไทยแบบ พ.ศ. ที่หน้า Dashboard (Feature 12) แสดงตรง ๆ
 * เป็นชื่อวันและเดือนตามปฏิทิน ไม่ใช่ค่ากติกา จึงเก็บในโค้ดได้
 */
class ThaiDate
{
    private const DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

    private const DAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

    private const MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

    /** เช่น "10 ธ.ค. 2569" */
    public static function short(CarbonInterface $date): string
    {
        return $date->day.' '.self::month($date->month).' '.($date->year + 543);
    }

    /** เช่น "พฤหัสบดี 10 ธ.ค. 2569" */
    public static function full(CarbonInterface $date): string
    {
        return self::DAYS[$date->dayOfWeek].' '.self::short($date);
    }

    /** เช่น "พ. 2 ธ.ค. 2569" */
    public static function withShortDay(CarbonInterface $date): string
    {
        return self::DAYS_SHORT[$date->dayOfWeek].' '.self::short($date);
    }

    /** เช่น "ธ.ค." */
    public static function month(int $month): string
    {
        return self::MONTHS_SHORT[$month - 1];
    }
}
