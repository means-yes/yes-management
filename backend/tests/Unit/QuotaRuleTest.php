<?php

namespace Tests\Unit;

use App\Support\LeaveQuota\QuotaRule;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\TestCase;

/** Feature 6 · กฎคำนวณสิทธิ์วันลาต่อปี (test-plan Q1–Q3, E6) จำนวนวันส่งเข้ามาเหมือนอ่านจาก LEAVE_TYPE */
class QuotaRuleTest extends TestCase
{
    private static function d(string $date): Carbon
    {
        return Carbon::parse($date, 'Asia/Bangkok');
    }

    public function test_q1_probation_gives_zero_except_probation_exempt_types(): void
    {
        $start = self::d('2027-01-04');
        $this->assertSame(0.0, QuotaRule::entitled(3, false, false, true, $start, self::d('2027-03-01')));
        $this->assertSame(0.0, QuotaRule::entitled(30, false, false, true, $start, self::d('2027-03-01')));
        $this->assertSame(120.0, QuotaRule::entitled(120, true, false, true, $start, self::d('2027-03-01')));
    }

    public function test_q2_under_one_year_vacation_zero_personal_three(): void
    {
        $start = self::d('2027-01-04');
        $this->assertSame(0.0, QuotaRule::entitled(6, false, true, false, $start, self::d('2028-01-03')));
        $this->assertSame(3.0, QuotaRule::entitled(3, false, false, false, $start, self::d('2028-01-03')));
    }

    public function test_q3_one_full_year_gives_vacation(): void
    {
        $start = self::d('2027-01-04');
        $this->assertSame(6.0, QuotaRule::entitled(6, false, true, false, $start, self::d('2028-01-04')));
    }

    public function test_e6_rehire_counts_only_current_period(): void
    {
        // รอบก่อนทำงานหลายปี แต่รอบใหม่เริ่ม 2027-06-01 จึงยังไม่ครบ 1 ปี
        $this->assertSame(0.0, QuotaRule::entitled(6, false, true, false, self::d('2027-06-01'), self::d('2028-05-31')));
        $this->assertSame(6.0, QuotaRule::entitled(6, false, true, false, self::d('2027-06-01'), self::d('2028-06-01')));
    }

    public function test_unknown_period_start_never_completes_a_year(): void
    {
        $this->assertFalse(QuotaRule::completedOneYear(null, self::d('2030-01-01')));
    }
}
