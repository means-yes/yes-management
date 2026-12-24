<?php

namespace Tests\Feature\Accounts;

use App\Support\AuditTrail;
use Tests\Feature\Organization\OrganizationTestCase;

/** Feature 14 · ค้นหาในประวัติระบบจากอีเมลผู้แก้ไข เหตุผล และค่าก่อน–หลัง */
class AuditLogSearchTest extends OrganizationTestCase
{
    public function test_search_matches_reason_values_and_actor_email(): void
    {
        AuditTrail::record($this->users['hr'], AuditTrail::UPDATE, 'EMPLOYEE', 1, ['name' => 'สมชาย'], ['name' => 'สมหญิง'], $this->companyA->id);
        AuditTrail::record($this->users['admin'], AuditTrail::UPDATE, 'TEAM', 2, null, ['name' => 'ทีม Dev'], $this->companyA->id, 'ย้ายหัวหน้าทีม');

        $search = fn (string $term) => $this->as('sa')->getJson('/api/v1/audit-logs?search='.urlencode($term))->assertOk()->json('data');

        $this->assertCount(1, $search('สมหญิง'));
        $this->assertCount(1, $search('ย้ายหัวหน้า'));
        $this->assertCount(1, $search('admin@example'));
        $this->assertCount(0, $search('ไม่มีคำนี้'));
    }

    public function test_search_matches_target_company_and_ignores_case(): void
    {
        AuditTrail::record($this->users['hr'], AuditTrail::UPDATE, 'EMPLOYEE', 98765, ['role' => 'EMP'], ['role' => 'Lead'], $this->companyA->id);
        AuditTrail::record($this->users['hr'], AuditTrail::UPDATE, 'TEAM', 987, null, ['name' => 'Dev 50%'], $this->companyB->id);

        $search = fn (string $term) => array_column(
            $this->as('sa')->getJson('/api/v1/audit-logs?search='.urlencode($term))->assertOk()->json('data'), 'target_id');

        // รหัสเป้าหมายต้องตรงทั้งเลข · ตารางและค่าใน json ไม่สนตัวพิมพ์ · % เป็นตัวอักษรธรรมดา
        $this->assertSame([987], $search('987'));
        $this->assertSame([98765], $search('employee'));
        $this->assertSame([98765], $search('LEAD'));
        $this->assertSame([987], $search('50%'));
        $this->assertSame([], $search('9%5'));
        $this->assertSame([987], $search($this->companyB->name));
    }
}
