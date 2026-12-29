<?php

namespace Tests\Unit;

use App\Support\Leave\LeaveDays;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\TestCase;

/** Feature 5 · นับจำนวนวันลา (test-plan Q6, Q7, Q14) · 2027-03-01 เป็นวันจันทร์ */
class LeaveDaysTest extends TestCase
{
    private static function d(string $date): Carbon
    {
        return Carbon::parse($date, 'Asia/Bangkok');
    }

    public function test_q6_half_day_counts_half(): void
    {
        $this->assertSame(0.5, LeaveDays::count(self::d('2027-03-01'), self::d('2027-03-01'), 'am', [], false));
        $this->assertSame(0.5, LeaveDays::count(self::d('2027-03-01'), self::d('2027-03-01'), 'pm', [], false));
    }

    /** ลาคร่อมเสาร์-อาทิตย์นับเสาร์-อาทิตย์ด้วย (ผู้ใช้กำหนด 28 ธ.ค. 2569 · test-plan Q23) */
    public function test_q23_spanned_weekends_are_charged(): void
    {
        $count = fn (string $start, string $end, array $holidays = []) => LeaveDays::count(self::d($start), self::d($end), 'full', $holidays, false);

        $this->assertSame(4.0, $count('2027-03-05', '2027-03-08'));
        $this->assertSame(['2027-03-05', '2027-03-06', '2027-03-07', '2027-03-08'],
            LeaveDays::chargeableDates(self::d('2027-03-05'), self::d('2027-03-08'), [], false));
        // ไม่คร่อม: เริ่มหรือจบที่เสาร์-อาทิตย์ หรือลาเฉพาะเสาร์-อาทิตย์
        $this->assertSame(1.0, $count('2027-03-05', '2027-03-07'));
        $this->assertSame(1.0, $count('2027-03-06', '2027-03-08'));
        $this->assertSame(0.0, $count('2027-03-06', '2027-03-07'));
        // วันหยุดบริษัทไม่นับ แต่เสาร์-อาทิตย์ที่คร่อมยังนับ (ศุกร์–อังคาร จันทร์หยุด = ศ. ส. อา. อ.)
        $this->assertSame(4.0, $count('2027-03-05', '2027-03-09', ['2027-03-08' => true]));
        // คร่อม 2 สุดสัปดาห์
        $this->assertSame(11.0, $count('2027-03-05', '2027-03-15'));
        // กติกาเดิมของใบที่ยื่นไว้ก่อน
        $this->assertCount(2, LeaveDays::chargeableDates(self::d('2027-03-05'), self::d('2027-03-08'), [], false, false));
    }

    public function test_q7_holidays_are_not_charged(): void
    {
        // ศุกร์ 5 ถึง จันทร์ 8 มี.ค. และจันทร์เป็นวันหยุด = นับเฉพาะวันศุกร์
        $this->assertSame(1.0, LeaveDays::count(self::d('2027-03-05'), self::d('2027-03-08'), 'full', ['2027-03-08' => true], false));
        // ครึ่งวันตรงวันหยุดไม่นับ
        $this->assertSame(0.0, LeaveDays::count(self::d('2027-03-08'), self::d('2027-03-08'), 'am', ['2027-03-08' => true], false));
    }

    public function test_q14_maternity_counts_every_day(): void
    {
        $this->assertSame(4.0, LeaveDays::count(self::d('2027-03-05'), self::d('2027-03-08'), 'full', ['2027-03-08' => true], true));
    }

    public function test_overlap_rules(): void
    {
        $mon = self::d('2027-03-01');
        $tue = self::d('2027-03-02');
        $this->assertTrue(LeaveDays::overlaps($mon, $tue, 'full', $tue, $tue, 'am'));
        $this->assertFalse(LeaveDays::overlaps($mon, $mon, 'am', $mon, $mon, 'pm'));
        $this->assertTrue(LeaveDays::overlaps($mon, $mon, 'am', $mon, $mon, 'am'));
        $this->assertFalse(LeaveDays::overlaps($mon, $mon, 'full', $tue, $tue, 'full'));
    }
}
