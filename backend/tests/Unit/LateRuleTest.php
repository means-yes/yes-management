<?php

namespace Tests\Unit;

use App\Models\Attendance;
use App\Support\Attendance\GeoDistance;
use App\Support\Attendance\LateRule;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/** Feature 4 · กฎคำนวณการสาย (test-plan L1–L6, L10–L12, L15, L16, L21) ค่ากติกาส่งเข้ามาเหมือนอ่านจาก SYSTEM_SETTING */
class LateRuleTest extends TestCase
{
    private const THRESHOLD = '09:40:00';

    private static function at(string $time): Carbon
    {
        return Carbon::parse("2027-03-01 {$time}", 'Asia/Bangkok');
    }

    /**
     * [เวลาเข้างาน, เวลา check in, ช่วงผ่อนผัน (วินาที), ผลที่คาด]
     * ช่วงผ่อนผัน 59 = ค่า seed ตามที่ผู้ใช้ยืนยัน 22 ธ.ค. 2569 (test-plan L21) · 0 = ไม่ผ่อนผัน
     *
     * @return array<string, array{string, string, int, string}>
     */
    public static function checkIns(): array
    {
        return [
            'L1 09:30:00 ตรงเวลา' => ['09:30:00', '09:30:00', 0, Attendance::ON_TIME],
            'L2 ไม่ผ่อนผัน 09:30:01 สาย' => ['09:30:00', '09:30:01', 0, Attendance::LATE],
            'L3 09:39:59 สาย' => ['09:30:00', '09:39:59', 0, Attendance::LATE],
            'L4 ไม่ผ่อนผัน 09:40:00 สาย' => ['09:30:00', '09:40:00', 0, Attendance::LATE],
            'L4 ไม่ผ่อนผัน 09:40:01 ขาดครึ่งเช้า' => ['09:30:00', '09:40:01', 0, Attendance::ABSENT_HALF_MORNING],
            'L6 เข้างาน 08:30 มา 08:45 สาย' => ['08:30:00', '08:45:00', 0, Attendance::LATE],
            'L15 เข้างาน 08:30 มา 09:41:00 ขาดครึ่งเช้า' => ['08:30:00', '09:41:00', 59, Attendance::ABSENT_HALF_MORNING],
            'เข้างาน 08:30 มาก่อนเวลา' => ['08:30:00', '08:30:00', 0, Attendance::ON_TIME],
            'รูปแบบ H:i ของ work_in_time' => ['09:30', '09:30:59', 0, Attendance::LATE],
            'L21 ผ่อนผัน 59 · 09:30:59 ตรงเวลา' => ['09:30', '09:30:59', 59, Attendance::ON_TIME],
            'L21 ผ่อนผัน 59 · 09:31:00 สาย' => ['09:30', '09:31:00', 59, Attendance::LATE],
            'L21 ผ่อนผัน 59 · 09:40:00 สาย' => ['09:30', '09:40:00', 59, Attendance::LATE],
            'L21 ผ่อนผัน 59 · 09:40:59 สาย' => ['09:30', '09:40:59', 59, Attendance::LATE],
            'L21 ผ่อนผัน 59 · 09:41:00 ขาดครึ่งเช้า' => ['09:30', '09:41:00', 59, Attendance::ABSENT_HALF_MORNING],
        ];
    }

    #[DataProvider('checkIns')]
    public function test_classify(string $workIn, string $checkIn, int $grace, string $expected): void
    {
        $this->assertSame($expected, LateRule::classify(self::at($checkIn), $workIn, self::THRESHOLD, $grace));
    }

    public function test_l5_every_third_late_converts_to_one_half_morning_absence(): void
    {
        // ยอดสายสะสมนับต่อเนื่องไม่จำกัด ไม่ถูกหักเมื่อแปลง · ทุก 3 ครั้ง = ขาดครึ่งเช้า 1 ครั้ง
        $this->assertSame(['late_count' => 2, 'converted_absences' => 0, 'remainder' => 2], LateRule::yearSummary(2, 3));
        $this->assertSame(['late_count' => 3, 'converted_absences' => 1, 'remainder' => 0], LateRule::yearSummary(3, 3));
        $this->assertSame(['late_count' => 4, 'converted_absences' => 1, 'remainder' => 1], LateRule::yearSummary(4, 3));
        $this->assertSame(['late_count' => 6, 'converted_absences' => 2, 'remainder' => 0], LateRule::yearSummary(6, 3));
        $this->assertSame(['late_count' => 7, 'converted_absences' => 2, 'remainder' => 1], LateRule::yearSummary(7, 3));
        $this->assertSame(['late_count' => 30, 'converted_absences' => 10, 'remainder' => 0], LateRule::yearSummary(30, 3));
    }

    public function test_late_count_limit_comes_from_settings(): void
    {
        // test-plan S1: Super admin แก้ late_count_limit จาก 3 เป็น 4
        $this->assertSame(0, LateRule::yearSummary(3, 4)['converted_absences']);
        $this->assertSame(1, LateRule::yearSummary(4, 4)['converted_absences']);
    }

    public function test_l12_reminder_is_reminder_minutes_before_individual_work_in_time(): void
    {
        $this->assertSame('08:20', LateRule::reminderTime('08:30:00', 10));
        $this->assertSame('09:20', LateRule::reminderTime('09:30', 10));
    }

    public function test_l16_checkin_before_open_time_is_rejected(): void
    {
        $this->assertTrue(LateRule::beforeOpen(self::at('08:29:59'), '08:30:00'));
        $this->assertFalse(LateRule::beforeOpen(self::at('08:30:00'), '08:30:00'));
    }

    public function test_geo_distance_in_meters(): void
    {
        $this->assertSame(0.0, GeoDistance::meters(13.7563, 100.5018, 13.7563, 100.5018));
        // 0.00072 องศาละติจูด ≈ 80 เมตร
        $this->assertEqualsWithDelta(80, GeoDistance::meters(13.7563, 100.5018, 13.75702, 100.5018), 1);
    }
}
