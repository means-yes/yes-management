<?php

namespace Tests\Unit;

use App\Support\Probation\ProbationSchedule;
use PHPUnit\Framework\TestCase;

/** Feature 8 · กฎคำนวณวันทดลองงาน (test-plan P1–P4) ค่าวันส่งเข้ามาเหมือนอ่านจาก SYSTEM_SETTING */
class ProbationScheduleTest extends TestCase
{
    public function test_p1_thai_119_days_counts_start_day_as_day_one(): void
    {
        // ตัวอย่างใน er-diagram.md PROBATION: เริ่ม 2027-01-04 ครบ 2027-05-02 แจ้งเตือน 2027-04-12 (ก่อนครบ 20 วัน)
        $this->assertSame(
            ['end_date' => '2027-05-02', 'alert_date' => '2027-04-12'],
            ProbationSchedule::compute('2027-01-04', 119, 20),
        );
    }

    public function test_p2_foreign_pre_probation_15_days_alert_5_days_before(): void
    {
        $this->assertSame(
            ['end_date' => '2027-01-18', 'alert_date' => '2027-01-13'],
            ProbationSchedule::compute('2027-01-04', 15, 5),
        );
    }

    public function test_p3_foreign_main_stage_starts_day_after_pre_probation(): void
    {
        $start = ProbationSchedule::nextStageStart('2027-01-18');
        $this->assertSame('2027-01-19', $start);
        $this->assertSame('2027-05-17', ProbationSchedule::compute($start, 119, 20)['end_date']);
    }

    public function test_p4_holidays_and_year_end_are_counted(): void
    {
        // คร่อมวันหยุดปีใหม่และเสาร์อาทิตย์ นับทุกวันตามปฏิทิน ไม่ข้ามวันหยุด
        $this->assertSame('2027-01-14', ProbationSchedule::compute('2026-12-31', 15, 5)['end_date']);
    }

    public function test_leap_year_february_is_counted(): void
    {
        $this->assertSame('2028-03-01', ProbationSchedule::compute('2028-02-01', 30, 0)['end_date']);
    }
}
