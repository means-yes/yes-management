<?php

namespace Tests\Unit;

use App\Support\LeaveQuota\QuotaRule;
use PHPUnit\Framework\TestCase;

/** Feature 6 · กฎคำนวณสิทธิ์วันลาต่อปี (test-plan Q1–Q3, E6) จำนวนวันส่งเข้ามาเหมือนอ่านจาก LEAVE_TYPE */
class QuotaRuleTest extends TestCase
{
    public function test_q1_probation_gives_zero_except_probation_exempt_types(): void
    {
        $this->assertSame(0.0, QuotaRule::entitled(3, false, true));
        $this->assertSame(0.0, QuotaRule::entitled(6, false, true));
        $this->assertSame(120.0, QuotaRule::entitled(120, true, true));
    }

    public function test_q2_q3_passed_probation_gets_full_vacation_and_personal_immediately(): void
    {
        // กติกา 18 ธ.ค. 2569: ผ่านทดลองงานแล้วได้พักร้อนเต็มจำนวนทันที ไม่ต้องรอครบ 1 ปี
        $this->assertSame(6.0, QuotaRule::entitled(6, false, false));
        $this->assertSame(3.0, QuotaRule::entitled(3, false, false));
    }

    public function test_entitlement_follows_leave_type_days(): void
    {
        // แก้จำนวนวันในหน้าตั้งค่าประเภทการลาแล้วสิทธิ์เปลี่ยนตาม
        $this->assertSame(10.0, QuotaRule::entitled(10, false, false));
        $this->assertSame(0.0, QuotaRule::entitled(0, false, false));
    }
}
