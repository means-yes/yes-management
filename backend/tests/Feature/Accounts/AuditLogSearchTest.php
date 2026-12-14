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
}
