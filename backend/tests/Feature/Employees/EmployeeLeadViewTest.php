<?php

namespace Tests\Feature\Employees;

use App\Models\Position;
use App\Models\Team;

/** Feature 3 · Lead ดูรายชื่อและข้อมูลงานของทีมตน (test-plan R6, R7) และตัวกรอง/สรุปของหน้ารายชื่อ */
class EmployeeLeadViewTest extends EmployeeTestCase
{
    public function test_r7_lead_sees_only_own_team_without_personal_data(): void
    {
        $teamId = $this->org[$this->companyA->id]['team'];
        Team::whereKey($teamId)->update(['lead_employee_id' => $this->employeeId('lead')]);
        $member = $this->createEmployee();
        $outsider = $this->createEmployee('hr', null, ['employment' => ['team_id' => null]]);

        $list = $this->as('lead')->getJson('/api/v1/employees?per_page=100')->assertOk();
        $this->assertSame([$member->employee_code], array_column($list->json('data'), 'employee_code'));
        $this->assertNotContains($outsider->employee_code, array_column($list->json('data'), 'employee_code'));
        $this->assertNull($list->json('data.0.masked_document_no'));

        $this->as('lead')->getJson("/api/v1/employees/{$member->id}")->assertOk()
            ->assertJsonPath('data.limited', true)
            ->assertJsonPath('data.profile.national_id_masked', null)
            ->assertJsonPath('data.contact.personal_phone', null)
            ->assertJsonPath('data.addresses.current', null)
            ->assertJsonPath('data.emergency_contacts', [])
            ->assertJsonPath('data.employment.team_id', $teamId);
    }

    public function test_r6_lead_cannot_open_other_team_or_manage(): void
    {
        $outsider = $this->createEmployee('hr', null, ['employment' => ['team_id' => null]]);

        $this->as('lead')->getJson("/api/v1/employees/{$outsider->id}")->assertNotFound();
        $this->as('lead')->putJson("/api/v1/employees/{$outsider->id}", ['profile' => $this->payload()['profile']])->assertForbidden();
        $this->as('lead')->postJson("/api/v1/employees/{$outsider->id}/resign", ['end_date' => '2027-02-01', 'end_reason' => 'resigned'])->assertForbidden();
    }

    public function test_list_filters_and_summary_for_kpi_cards(): void
    {
        $this->createEmployee('hr', null, ['employment' => ['employee_type' => 'permanent', 'team_id' => null]]);
        $this->createEmployee('hr', null, ['profile' => ['nationality_type' => 'foreign', 'title_prefix' => 'Mr.', 'passport_no' => 'AB123456']]);

        $response = $this->as('hr')->getJson('/api/v1/employees?employee_type=permanent')->assertOk()
            ->assertJsonPath('meta.total', 1)
            ->assertJsonPath('meta.summary.probation_count', 1)
            ->assertJsonPath('meta.summary.foreign_count', 1)
            ->assertJsonPath('meta.summary.pending_verification_count', 2)
            ->assertJsonPath('data.0.role_code', 'EMP');
        $this->assertSame(2 + 5, $response->json('meta.summary.active_count'));
        $this->assertMatchesRegularExpression('/^•+\d{4}$/u', $response->json('data.0.masked_document_no'));

        $this->as('hr')->getJson('/api/v1/employees?team_id='.$this->org[$this->companyA->id]['team'])->assertJsonPath('meta.total', 1);
        $this->as('hr')->getJson('/api/v1/employees?employee_type=unknown')->assertStatus(422);
    }

    public function test_ef1_list_filters_by_position(): void
    {
        $otherPosition = Position::factory()->create(['company_id' => $this->companyA->id])->id;
        $match = $this->createEmployee('hr', null, ['employment' => ['position_id' => $otherPosition]]);
        $this->createEmployee();

        $response = $this->as('hr')->getJson("/api/v1/employees?position_id={$otherPosition}")->assertOk()
            ->assertJsonPath('meta.total', 1);
        $this->assertSame([$match->employee_code], array_column($response->json('data'), 'employee_code'));
        // ตัวเลขสรุปบนการ์ดกรองตามตำแหน่งเหมือนตัวกรองทีม
        $this->assertSame(1, $response->json('meta.summary.active_count'));
        $this->as('hr')->getJson('/api/v1/employees?position_id=abc')->assertStatus(422);
    }
}
