<?php

namespace Tests\Feature\Organization;

use App\Models\AuditLog;
use App\Models\Company;
use App\Models\Position;

/** Feature 2 · บริษัท / branch */
class CompanyTest extends OrganizationTestCase
{
    private function payload(array $override = []): array
    {
        return array_merge([
            'name' => 'บริษัท ใหม่ จำกัด',
            'branch' => 'สาขารัชดา',
            'address' => '1 ถนนตัวอย่าง กรุงเทพฯ',
            'phone' => '02-000-0000',
        ], $override);
    }

    public function test_super_admin_can_add_a_company_and_it_is_audited(): void
    {
        $response = $this->as('sa')->postJson('/api/v1/companies', $this->payload())
            ->assertCreated()
            ->assertJsonPath('data.label', 'บริษัท ใหม่ จำกัด — สาขารัชดา')
            ->assertJsonPath('data.employees_count', 0)
            ->assertJsonStructure(['message', 'data' => ['id', 'name', 'branch', 'address', 'phone']]);

        $this->assertDatabaseHas('audit_logs', [
            'action' => 'create', 'target_table' => 'COMPANY', 'target_id' => $response->json('data.id'),
            'user_id' => $this->users['sa']->id,
        ]);
    }

    public function test_required_fields_and_duplicate_branch_are_rejected(): void
    {
        $this->as('sa')->postJson('/api/v1/companies', [])
            ->assertStatus(422)->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonValidationErrors(['name', 'branch', 'address', 'phone']);

        // ชื่อบริษัทเดิมกับ branch ใหม่เพิ่มได้ แต่ branch ซ้ำไม่ได้
        $this->as('sa')->postJson('/api/v1/companies', $this->payload(['name' => $this->companyA->name, 'branch' => 'สาขาใหม่']))->assertCreated();
        $this->as('sa')->postJson('/api/v1/companies', $this->payload(['name' => $this->companyA->name, 'branch' => $this->companyA->branch]))
            ->assertStatus(422)->assertJsonValidationErrors(['branch']);
    }

    public function test_update_records_only_changed_values(): void
    {
        $this->as('sa')->putJson("/api/v1/companies/{$this->companyB->id}", $this->payload(['name' => $this->companyB->name, 'branch' => $this->companyB->branch, 'phone' => '02-999-9999']))
            ->assertOk()->assertJsonPath('data.phone', '02-999-9999');

        $log = AuditLog::where('target_table', 'COMPANY')->where('action', 'update')->sole();
        $this->assertSame('02-999-9999', $log->new_values['phone']);
        $this->assertSame($this->companyB->id, $log->company_id);
    }

    public function test_company_with_employees_or_org_data_cannot_be_deleted(): void
    {
        $this->as('sa')->deleteJson("/api/v1/companies/{$this->companyA->id}")
            ->assertStatus(409)->assertJsonPath('code', 'COMPANY_IN_USE');

        $empty = Company::factory()->create();
        Position::factory()->create(['company_id' => $empty->id]);
        $this->as('sa')->deleteJson("/api/v1/companies/{$empty->id}")->assertStatus(409)->assertJsonPath('code', 'COMPANY_IN_USE');

        $unused = Company::factory()->create();
        $this->as('sa')->deleteJson("/api/v1/companies/{$unused->id}")->assertOk();
        $this->assertModelMissing($unused);
        $this->assertDatabaseHas('audit_logs', ['action' => 'delete', 'target_table' => 'COMPANY', 'target_id' => $unused->id]);
    }

    public function test_list_shows_employee_count(): void
    {
        $this->as('sa')->getJson('/api/v1/companies')
            ->assertOk()
            ->assertJsonPath('data.0.id', $this->companyA->id)
            ->assertJsonPath('data.0.employees_count', 5)
            ->assertJsonPath('data.1.employees_count', 2);
    }
}
