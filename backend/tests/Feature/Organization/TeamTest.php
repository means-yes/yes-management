<?php

namespace Tests\Feature\Organization;

use App\Models\AuditLog;
use App\Models\Employee;
use App\Models\Team;

/** Feature 2 · สังกัด (ทีม) และ Lead */
class TeamTest extends OrganizationTestCase
{
    public function test_super_admin_creates_team_with_lead_from_same_company(): void
    {
        $this->as('sa')->postJson('/api/v1/teams', [
            'company_id' => $this->companyA->id, 'name' => 'ทีม Dev', 'lead_employee_id' => $this->employeeId('lead'),
        ])
            ->assertCreated()
            ->assertJsonPath('data.lead_employee_id', $this->employeeId('lead'))
            ->assertJsonPath('data.lead_name', $this->users['lead']->employee->employee_code.' lead@example.com')
            ->assertJsonPath('data.members_count', 0);
    }

    /** Lead ข้ามบริษัทจะเห็นข้อมูลทีมของบริษัทอื่น จึงต้องปฏิเสธ */
    public function test_lead_must_belong_to_the_same_company_and_be_active(): void
    {
        $this->as('sa')->postJson('/api/v1/teams', [
            'company_id' => $this->companyA->id, 'name' => 'ทีม X', 'lead_employee_id' => $this->employeeId('empB'),
        ])->assertStatus(422)->assertJsonValidationErrors(['lead_employee_id']);

        Employee::whereKey($this->employeeId('emp'))->update(['status' => Employee::STATUS_RESIGNED]);
        $this->as('sa')->postJson('/api/v1/teams', [
            'company_id' => $this->companyA->id, 'name' => 'ทีม Y', 'lead_employee_id' => $this->employeeId('emp'),
        ])->assertStatus(422)->assertJsonValidationErrors(['lead_employee_id']);

        $this->users['admin']->forceFill(['is_active' => false])->save();
        $this->as('sa')->postJson('/api/v1/teams', [
            'company_id' => $this->companyA->id, 'name' => 'ทีม Z', 'lead_employee_id' => $this->employeeId('admin'),
        ])->assertStatus(422)->assertJsonValidationErrors(['lead_employee_id']);
    }

    /** หน้าองค์กรเปลี่ยน Lead จากตารางโดยส่งเฉพาะ lead_employee_id */
    public function test_lead_can_be_changed_or_removed_with_partial_update(): void
    {
        $team = Team::factory()->create(['company_id' => $this->companyA->id, 'name' => 'ทีม Dev']);

        $this->as('sa')->putJson("/api/v1/teams/{$team->id}", ['lead_employee_id' => $this->employeeId('lead')])
            ->assertOk()->assertJsonPath('data.name', 'ทีม Dev')->assertJsonPath('data.lead_employee_id', $this->employeeId('lead'));
        $this->as('sa')->putJson("/api/v1/teams/{$team->id}", ['lead_employee_id' => null])
            ->assertOk()->assertJsonPath('data.lead_employee_id', null)->assertJsonPath('data.lead_name', null);

        $this->assertSame(2, AuditLog::where('target_table', 'TEAM')->where('action', 'update')->count());
    }

    public function test_team_name_is_unique_within_company_on_partial_update(): void
    {
        Team::factory()->create(['company_id' => $this->companyA->id, 'name' => 'ทีม A']);
        $team = Team::factory()->create(['company_id' => $this->companyA->id, 'name' => 'ทีม B']);

        $this->as('sa')->putJson("/api/v1/teams/{$team->id}", ['name' => 'ทีม A'])
            ->assertStatus(422)->assertJsonValidationErrors(['name']);
    }

    public function test_team_with_members_cannot_be_deleted_or_moved(): void
    {
        $team = Team::factory()->create(['company_id' => $this->companyA->id]);
        $this->assignOrg('emp', ['team_id' => $team->id]);

        $this->as('sa')->deleteJson("/api/v1/teams/{$team->id}")->assertStatus(409)->assertJsonPath('code', 'TEAM_IN_USE');
        $this->as('sa')->putJson("/api/v1/teams/{$team->id}", ['company_id' => $this->companyB->id])
            ->assertStatus(422)->assertJsonValidationErrors(['company_id']);
        $this->as('sa')->getJson('/api/v1/teams')->assertJsonPath('data.0.members_count', 1);

        $this->assignOrg('emp', ['team_id' => null]);
        $this->as('sa')->deleteJson("/api/v1/teams/{$team->id}")->assertOk();
    }

    public function test_lead_candidates_are_active_employees_of_the_selected_company(): void
    {
        $this->users['hr']->forceFill(['is_active' => false])->save();

        $ids = collect($this->as('sa')->getJson("/api/v1/organization/lead-candidates?company_id={$this->companyA->id}")
            ->assertOk()->json('data'))->pluck('id');

        $this->assertTrue($ids->contains($this->employeeId('lead')));
        $this->assertFalse($ids->contains($this->employeeId('hr')), 'บัญชีที่ปิดแล้วต้องไม่อยู่ในรายชื่อ');
        $this->assertFalse($ids->contains($this->employeeId('empB')), 'พนักงานบริษัทอื่นต้องไม่อยู่ในรายชื่อ');
    }

    /** TL7 รายชื่อระบุทีมที่สังกัด ให้หน้าองค์กรแสดงเฉพาะสมาชิกของทีมนั้น */
    public function test_tl7_lead_candidates_include_their_team(): void
    {
        $team = Team::factory()->create(['company_id' => $this->companyA->id]);
        $this->assignOrg('emp', ['team_id' => $team->id]);
        $this->assignOrg('lead', ['team_id' => null]);

        $rows = collect($this->as('hr')->getJson('/api/v1/organization/lead-candidates')->assertOk()->json('data'))->keyBy('id');

        $this->assertSame($team->id, $rows[$this->employeeId('emp')]['team_id']);
        $this->assertNull($rows[$this->employeeId('lead')]['team_id']);
    }
}
