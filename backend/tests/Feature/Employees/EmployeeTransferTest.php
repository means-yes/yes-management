<?php

namespace Tests\Feature\Employees;

use App\Models\AuditLog;
use App\Models\Company;
use App\Models\Employee;
use App\Models\HolidayCalendar;
use App\Models\Probation;
use App\Models\Team;

/** Feature 3 · ย้ายพนักงานไปบริษัทอื่น นับอายุงานต่อเนื่อง (ตกลง 17 ธ.ค. 2569 · test-plan TR1–TR5) */
class EmployeeTransferTest extends EmployeeTestCase
{
    public function test_tr1_transfer_keeps_period_and_probation_and_clears_company_bound_data(): void
    {
        $calendar = HolidayCalendar::create(['company_id' => $this->companyA->id, 'name' => 'ปฏิทินสำนักงาน', 'year' => 2027, 'status' => 'active']);
        $mover = $this->createEmployee('hr', null, ['employment' => ['calendar_id' => $calendar->id]]);
        $subordinate = $this->createEmployee('hr', null, ['employment' => ['supervisor_id' => $mover->id]]);
        Team::whereKey($this->org[$this->companyA->id]['team'])->update(['lead_employee_id' => $mover->id]);
        $periodId = $mover->currentPeriod->id;
        $probation = Probation::where('employee_id', $mover->id)->sole();

        $this->as('hr')->postJson("/api/v1/employees/{$mover->id}/transfer", ['company_id' => $this->companyB->id, 'note' => 'ย้ายตามโครงการ'])
            ->assertOk()
            ->assertJsonPath('message', fn ($m) => str_contains($m, 'บริษัท บี จำกัด') && str_contains($m, 'นับต่อเนื่อง'));

        $mover = Employee::findOrFail($mover->id);
        $this->assertSame($this->companyB->id, $mover->org->company_id);
        $this->assertNull($mover->org->team_id);
        $this->assertNull($mover->org->position_id);
        $this->assertNull($mover->employment->calendar_id);
        $this->assertSame('09:30:00', $mover->employment->work_in_time);
        // รอบการจ้างเดิมยังเปิดอยู่และย้ายไปบริษัทใหม่ ทดลองงานไม่เริ่มใหม่
        $this->assertSame($periodId, $mover->currentPeriod->id);
        $this->assertSame($this->companyB->id, $mover->currentPeriod->company_id);
        $this->assertSame(1, $mover->periods()->count());
        $this->assertSame([$probation->id], Probation::where('employee_id', $mover->id)->pluck('id')->all());
        $this->assertSame($probation->start_date->format('Y-m-d'), $probation->fresh()->start_date->format('Y-m-d'));
        // ปลดจากหัวหน้าทีมและผู้บังคับบัญชาในบริษัทเดิม
        $this->assertNull(Team::find($this->org[$this->companyA->id]['team'])->lead_employee_id);
        $this->assertNull($subordinate->fresh()->employment->supervisor_id);

        $log = AuditLog::where('target_table', 'EMPLOYEE')->where('target_id', $mover->id)->where('action', 'update')->latest('id')->firstOrFail();
        $this->assertSame($this->companyA->id, $log->old_values['company_id']);
        $this->assertSame($this->companyB->id, $log->new_values['company_id']);
        $this->assertStringContainsString('ย้ายตามโครงการ', (string) $log->reason);

        // HR บริษัทเดิมไม่เห็นคนนี้แล้ว HR บริษัทใหม่เห็นและแก้ไขได้
        $this->as('hr')->getJson("/api/v1/employees/{$mover->id}")->assertNotFound();
        $this->as('hrB')->getJson("/api/v1/employees/{$mover->id}")->assertOk()->assertJsonPath('data.employment.company_id', $this->companyB->id);
    }

    public function test_tr2_work_time_outside_new_company_range_uses_new_company_hours(): void
    {
        $this->configure($this->companyB, ['checkin_open_time' => '09:00:00', 'work_start' => '10:00:00', 'work_end' => '19:00:00']);
        $mover = $this->createEmployee('hr', null, ['employment' => ['work_in_time' => '08:30', 'work_out_time' => '17:30']]);

        $this->as('sa')->postJson("/api/v1/employees/{$mover->id}/transfer", ['company_id' => $this->companyB->id])
            ->assertOk()
            ->assertJsonPath('message', fn ($m) => str_contains($m, 'เวลางานของบริษัทใหม่'));

        $employment = $mover->fresh()->employment;
        $this->assertSame('10:00:00', $employment->work_in_time);
        $this->assertSame('19:00:00', $employment->work_out_time);
    }

    public function test_tr3_target_company_must_be_another_configured_company(): void
    {
        $mover = $this->createEmployee('hr');
        $unconfigured = Company::factory()->create(['name' => 'บริษัท ซี จำกัด']);

        foreach ([$this->companyA->id, 999999, null, $unconfigured->id] as $companyId) {
            $this->as('hr')->postJson("/api/v1/employees/{$mover->id}/transfer", ['company_id' => $companyId])
                ->assertStatus(422)->assertJsonValidationErrors(['company_id']);
        }
        $this->assertSame($this->companyA->id, $mover->fresh()->org->company_id);
    }

    public function test_tr4_permissions_follow_employee_management_rules(): void
    {
        $mover = $this->createEmployee('hr');
        $body = ['company_id' => $this->companyB->id];

        $this->as('lead')->postJson("/api/v1/employees/{$mover->id}/transfer", $body)->assertForbidden();
        $this->as('emp')->postJson("/api/v1/employees/{$mover->id}/transfer", $body)->assertForbidden();
        // HR บริษัทอื่นมองไม่เห็นพนักงานคนนี้ (ADR-0006 ชั้นที่ 2)
        $this->as('hrB')->postJson("/api/v1/employees/{$mover->id}/transfer", $body)->assertNotFound();
        // HR ย้ายพนักงานระดับ Admin ไม่ได้ และ Super admin ย้ายตนเองไม่ได้
        $this->as('hr')->postJson("/api/v1/employees/{$this->employeeId('admin')}/transfer", $body)->assertForbidden();
        $this->as('sa')->postJson("/api/v1/employees/{$this->employeeId('sa')}/transfer", $body)
            ->assertForbidden()->assertJsonPath('code', 'CANNOT_TRANSFER_SELF');

        $this->as('hr')->postJson("/api/v1/employees/{$mover->id}/resign", ['end_date' => '2027-02-01', 'end_reason' => 'resigned'])->assertOk();
        $this->as('hr')->postJson("/api/v1/employees/{$mover->id}/transfer", $body)
            ->assertStatus(409)->assertJsonPath('code', 'EMPLOYEE_RESIGNED');

        $this->assertSame($this->companyA->id, $mover->fresh()->org->company_id);
    }

    public function test_tr5_transfer_company_list_shows_every_company_with_name_only(): void
    {
        $this->as('hr')->getJson('/api/v1/employees/transfer-companies')
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.1.name', 'บริษัท บี จำกัด')
            ->assertJsonStructure(['data' => [['id', 'name', 'branch']]])
            ->assertJsonMissingPath('data.0.address')
            ->assertJsonMissingPath('data.0.phone');

        $this->as('emp')->getJson('/api/v1/employees/transfer-companies')->assertForbidden();
    }
}
