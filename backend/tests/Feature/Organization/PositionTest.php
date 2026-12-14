<?php

namespace Tests\Feature\Organization;

use App\Models\AuditLog;
use App\Models\Position;

/** Feature 2 · ตำแหน่งงาน */
class PositionTest extends OrganizationTestCase
{
    public function test_super_admin_manages_positions(): void
    {
        $id = $this->as('sa')->postJson('/api/v1/positions', ['company_id' => $this->companyA->id, 'name' => 'Web Developer'])
            ->assertCreated()
            ->assertJsonPath('data.company_label', $this->companyA->label())
            ->json('data.id');

        $this->as('sa')->putJson("/api/v1/positions/{$id}", ['company_id' => $this->companyA->id, 'name' => 'Senior Web Developer'])
            ->assertOk()->assertJsonPath('data.name', 'Senior Web Developer');

        $this->as('sa')->deleteJson("/api/v1/positions/{$id}")->assertOk();
        $this->assertDatabaseMissing('positions', ['id' => $id]);
        $this->assertSame(3, AuditLog::where('target_table', 'POSITION')->count());
    }

    public function test_name_is_unique_within_a_company_only(): void
    {
        Position::factory()->create(['company_id' => $this->companyA->id, 'name' => 'QA']);

        $this->as('sa')->postJson('/api/v1/positions', ['company_id' => $this->companyA->id, 'name' => 'QA'])
            ->assertStatus(422)->assertJsonValidationErrors(['name']);
        $this->as('sa')->postJson('/api/v1/positions', ['company_id' => $this->companyB->id, 'name' => 'QA'])->assertCreated();
    }

    public function test_position_in_use_cannot_be_deleted_or_moved_to_another_company(): void
    {
        $position = Position::factory()->create(['company_id' => $this->companyA->id]);
        $this->assignOrg('emp', ['position_id' => $position->id]);

        $this->as('sa')->deleteJson("/api/v1/positions/{$position->id}")
            ->assertStatus(409)->assertJsonPath('code', 'POSITION_IN_USE');
        $this->as('sa')->putJson("/api/v1/positions/{$position->id}", ['company_id' => $this->companyB->id, 'name' => $position->name])
            ->assertStatus(422)->assertJsonValidationErrors(['company_id']);
        $this->as('sa')->getJson('/api/v1/positions')->assertJsonPath('data.0.employees_count', 1);
    }

    public function test_hr_sees_only_positions_of_their_company(): void
    {
        Position::factory()->create(['company_id' => $this->companyA->id, 'name' => 'A']);
        Position::factory()->create(['company_id' => $this->companyB->id, 'name' => 'B']);

        $this->as('hr')->getJson('/api/v1/positions')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.name', 'A');
        // ขอข้อมูลบริษัทอื่นผ่านตัวกรองก็ไม่เห็น
        $this->as('hr')->getJson("/api/v1/positions?company_id={$this->companyB->id}")->assertOk()->assertJsonCount(0, 'data');
        $this->as('sa')->getJson("/api/v1/positions?company_id={$this->companyB->id}")->assertJsonCount(1, 'data');
    }
}
