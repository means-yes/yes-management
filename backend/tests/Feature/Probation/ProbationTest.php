<?php

namespace Tests\Feature\Probation;

use App\Events\ProbationPassed;
use App\Models\AuditLog;
use App\Models\Employee;
use App\Models\Probation;
use App\Models\SystemSetting;
use App\Notifications\ProbationDueNotification;
use App\Support\Probation\ProbationAlerts;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Notification;
use Tests\Feature\Employees\EmployeeTestCase;

/** Feature 8 · ทดลองงาน (test-plan P1–P5, E5) */
class ProbationTest extends EmployeeTestCase
{
    private function foreignPayload(): array
    {
        return ['profile' => ['nationality_type' => 'foreign', 'title_prefix' => 'Mr.', 'national_id' => null, 'passport_no' => 'XX1234567']];
    }

    /** การแก้ไขห้ามส่ง role_code (แก้ role ที่หน้าบัญชีผู้ใช้) */
    private function forUpdate(array $body): array
    {
        unset($body['employment']['role_code']);

        return $body['employment'];
    }

    private function probationOf(Employee $employee, string $stage = Probation::STAGE_MAIN): Probation
    {
        return Probation::where('employee_id', $employee->id)->where('stage', $stage)->sole();
    }

    public function test_p1_thai_probationary_employee_gets_119_day_probation(): void
    {
        $employee = $this->createEmployee();

        $probation = $this->probationOf($employee);
        $this->assertSame(119, $probation->days);
        $this->assertSame('2027-01-04', $probation->start_date->format('Y-m-d'));
        $this->assertSame('2027-05-02', $probation->end_date->format('Y-m-d'));
        $this->assertSame('2027-04-12', $probation->alert_date->format('Y-m-d'));
        $this->assertSame($employee->currentPeriod->id, $probation->period_id);
        $this->assertSame(1, Probation::where('employee_id', $employee->id)->count());
    }

    public function test_p2_foreign_employee_starts_with_15_day_pre_probation(): void
    {
        $employee = $this->createEmployee(overrides: $this->foreignPayload());

        $pre = $this->probationOf($employee, Probation::STAGE_PRE);
        $this->assertSame(15, $pre->days);
        $this->assertSame('2027-01-18', $pre->end_date->format('Y-m-d'));
        $this->assertSame('2027-01-13', $pre->alert_date->format('Y-m-d'));
        $this->assertSame(1, Probation::where('employee_id', $employee->id)->count());
    }

    public function test_p3_passing_pre_probation_starts_new_119_day_count(): void
    {
        $employee = $this->createEmployee(overrides: $this->foreignPayload());
        $pre = $this->probationOf($employee, Probation::STAGE_PRE);

        $this->as('hr')->postJson("/api/v1/probations/{$pre->id}/result", ['status' => 'passed'])->assertOk()
            ->assertJsonPath('data.status', 'passed');

        $main = $this->probationOf($employee);
        $this->assertSame('2027-01-19', $main->start_date->format('Y-m-d'));
        $this->assertSame('2027-05-17', $main->end_date->format('Y-m-d'));
        $this->assertSame('2027-04-27', $main->alert_date->format('Y-m-d'));
        $this->assertSame('probationary', $employee->employment->fresh()->employee_type);
    }

    public function test_p5_passing_main_probation_dispatches_event_and_makes_permanent(): void
    {
        Event::fake([ProbationPassed::class]);
        $employee = $this->createEmployee();
        $probation = $this->probationOf($employee);

        $this->as('hr')->postJson("/api/v1/probations/{$probation->id}/result", ['status' => 'passed', 'result' => 'ผลงานดี'])
            ->assertOk()->assertJsonPath('data.result', 'ผลงานดี');

        Event::assertDispatched(ProbationPassed::class, fn ($e) => $e->probation->id === $probation->id);
        // ทุกหน้าเห็นเป็นพนักงานประจำ: ข้อมูลพนักงาน ตัวกรองทดลองงานในรายชื่อ และหน้าทดลองงาน
        $this->assertSame('permanent', $employee->employment->fresh()->employee_type);
        $this->as('hr')->getJson("/api/v1/employees/{$employee->id}")->assertJsonPath('data.employment.employee_type', 'permanent');
        $this->as('hr')->getJson('/api/v1/employees?status=probation')->assertJsonPath('meta.total', 0);
        $this->as('hr')->getJson('/api/v1/probations')->assertJsonPath('meta.total', 0);
        $this->assertTrue(AuditLog::where('target_table', 'PROBATION')->where('target_id', $probation->id)->where('action', 'update')->exists());
    }

    public function test_failed_result_does_not_dispatch_event_or_resign(): void
    {
        Event::fake([ProbationPassed::class]);
        $employee = $this->createEmployee(overrides: $this->foreignPayload());
        $pre = $this->probationOf($employee, Probation::STAGE_PRE);

        $this->as('hr')->postJson("/api/v1/probations/{$pre->id}/result", ['status' => 'failed'])->assertOk();

        Event::assertNotDispatched(ProbationPassed::class);
        $this->assertSame(1, Probation::where('employee_id', $employee->id)->count());
        $this->assertSame(Employee::STATUS_ACTIVE, $employee->fresh()->status);
    }

    public function test_result_cannot_be_recorded_twice_or_with_invalid_status(): void
    {
        $probation = $this->probationOf($this->createEmployee());

        $this->as('hr')->postJson("/api/v1/probations/{$probation->id}/result", ['status' => 'extended'])
            ->assertStatus(422)->assertJsonValidationErrors(['status']);
        $this->as('hr')->postJson("/api/v1/probations/{$probation->id}/result", ['status' => 'failed'])->assertOk();
        $this->as('hr')->postJson("/api/v1/probations/{$probation->id}/result", ['status' => 'passed'])
            ->assertStatus(409)->assertJsonPath('code', 'PROBATION_ALREADY_DECIDED');
    }

    public function test_permanent_employee_has_no_probation(): void
    {
        $employee = $this->createEmployee(overrides: ['employment' => ['employee_type' => 'permanent']]);
        $this->assertSame(0, Probation::where('employee_id', $employee->id)->count());
    }

    public function test_probation_days_are_read_from_settings(): void
    {
        $this->configure($this->companyA, ['probation_days' => 90, 'probation_alert_days' => 10]);
        $probation = $this->probationOf($this->createEmployee());

        $this->assertSame(90, $probation->days);
        $this->assertSame('2027-04-03', $probation->end_date->format('Y-m-d'));
        $this->assertSame('2027-03-24', $probation->alert_date->format('Y-m-d'));
    }

    public function test_company_without_probation_rules_cannot_add_probationary_employee(): void
    {
        SystemSetting::where('company_id', $this->companyA->id)->update(['probation_days' => null]);

        $this->as('hr')->postJson('/api/v1/employees', $this->payload())
            ->assertStatus(409)->assertJsonPath('code', 'PROBATION_RULES_MISSING');
        $this->assertSame(0, Probation::count());
    }

    public function test_changing_start_date_reschedules_undecided_probation(): void
    {
        $employee = $this->createEmployee();
        $body = $this->payload(overrides: ['employment' => ['start_date' => '2027-02-01']]);

        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", ['employment' => $this->forUpdate($body)])->assertOk();

        $probation = $this->probationOf($employee);
        $this->assertSame('2027-02-01', $probation->start_date->format('Y-m-d'));
        $this->assertSame('2027-05-30', $probation->end_date->format('Y-m-d'));
        $this->assertSame('2027-05-10', $probation->alert_date->format('Y-m-d'));
    }

    public function test_changing_type_to_probationary_starts_probation(): void
    {
        $employee = $this->createEmployee(overrides: ['employment' => ['employee_type' => 'permanent']]);
        $body = $this->payload();

        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", ['employment' => $this->forUpdate($body)])->assertOk();

        $this->assertSame(1, Probation::where('employee_id', $employee->id)->count());
    }

    public function test_e5_rehired_employee_gets_new_probation_on_new_period(): void
    {
        $employee = $this->createEmployee();
        $first = $this->probationOf($employee);
        $this->as('hr')->postJson("/api/v1/employees/{$employee->id}/resign", ['end_date' => '2027-02-01', 'end_reason' => 'resigned'])->assertOk();

        $body = $this->payload(overrides: ['employment' => ['start_date' => '2027-06-01']]);
        $this->as('hr')->postJson("/api/v1/employees/{$employee->id}/rehire", ['employment' => $body['employment']])->assertOk();

        $probations = Probation::where('employee_id', $employee->id)->orderBy('id')->get();
        $this->assertCount(2, $probations);
        $this->assertSame($first->id, $probations[0]->id);
        $this->assertSame($employee->fresh()->currentPeriod->id, $probations[1]->period_id);
        $this->assertNotSame($first->period_id, $probations[1]->period_id);
        $this->assertSame('2027-06-01', $probations[1]->start_date->format('Y-m-d'));
        // รอบเดิมที่สิ้นสุดแล้วบันทึกผลไม่ได้
        $this->as('hr')->postJson("/api/v1/probations/{$first->id}/result", ['status' => 'passed'])
            ->assertStatus(409)->assertJsonPath('code', 'PROBATION_PERIOD_CLOSED');
    }

    public function test_list_is_scoped_by_role_and_company(): void
    {
        $this->createEmployee('hr');
        $this->createEmployee('hrB', $this->companyB);

        $this->as('hr')->getJson('/api/v1/probations')->assertOk()->assertJsonPath('meta.total', 1);
        $this->as('admin')->getJson('/api/v1/probations')->assertOk()->assertJsonPath('meta.total', 1);
        $this->as('sa')->getJson('/api/v1/probations')->assertOk()->assertJsonPath('meta.total', 2);
        foreach (['lead', 'emp'] as $key) {
            $this->as($key)->getJson('/api/v1/probations')->assertForbidden();
        }

        $other = Probation::whereHas('period', fn ($p) => $p->where('company_id', $this->companyB->id))->sole();
        $this->as('hr')->getJson("/api/v1/probations/{$other->id}")->assertNotFound();
        $this->as('hr')->postJson("/api/v1/probations/{$other->id}/result", ['status' => 'passed'])->assertNotFound();
    }

    public function test_list_filters_by_status(): void
    {
        $probation = $this->probationOf($this->createEmployee());
        $this->createEmployee();
        $this->as('hr')->postJson("/api/v1/probations/{$probation->id}/result", ['status' => 'passed'])->assertOk();

        $this->as('hr')->getJson('/api/v1/probations')->assertJsonPath('meta.total', 1);
        $this->as('hr')->getJson('/api/v1/probations?status=passed')->assertJsonPath('meta.total', 1)
            ->assertJsonPath('data.0.id', $probation->id);
        $this->as('hr')->getJson('/api/v1/probations?status=all')->assertJsonPath('meta.total', 2);
    }

    public function test_alerts_are_sent_to_company_hr_once(): void
    {
        $employee = $this->createEmployee();
        Notification::fake();

        $this->assertSame(['ไม่มีทดลองงานที่ถึงวันแจ้งเตือน'], ProbationAlerts::send(Carbon::parse('2027-04-11')));
        ProbationAlerts::send(Carbon::parse('2027-04-12'));
        ProbationAlerts::send(Carbon::parse('2027-04-13'));

        Notification::assertSentToTimes($this->users['hr'], ProbationDueNotification::class, 1);
        Notification::assertNotSentTo($this->users['hrB'], ProbationDueNotification::class);
        $this->assertNotNull($this->probationOf($employee)->alerted_at);
    }

    public function test_alerts_skip_decided_probation(): void
    {
        $probation = $this->probationOf($this->createEmployee());
        $this->as('hr')->postJson("/api/v1/probations/{$probation->id}/result", ['status' => 'passed'])->assertOk();
        Notification::fake();

        ProbationAlerts::send(Carbon::parse('2027-05-01'));

        Notification::assertNothingSent();
    }

    /** ขั้นตอนรับผ่านแบบ manual: เปลี่ยนเป็นพนักงานประจำที่หน้าพนักงานแล้วหน้าทดลองงานต้องอัปเดตตาม */
    public function test_changing_type_to_permanent_closes_open_probation_as_passed(): void
    {
        Event::fake([ProbationPassed::class]);
        $employee = $this->createEmployee();
        $body = $this->payload(overrides: ['employment' => ['employee_type' => 'permanent']]);

        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", ['employment' => $this->forUpdate($body)])->assertOk();

        $this->assertSame(Probation::STATUS_PASSED, $this->probationOf($employee)->status);
        Event::assertDispatchedTimes(ProbationPassed::class, 1);
        $this->as('hr')->getJson('/api/v1/probations')->assertJsonPath('meta.total', 0);
    }

    public function test_changing_type_after_recording_pass_does_not_dispatch_again(): void
    {
        Event::fake([ProbationPassed::class]);
        $employee = $this->createEmployee();
        $probation = $this->probationOf($employee);
        $this->as('hr')->postJson("/api/v1/probations/{$probation->id}/result", ['status' => 'passed'])->assertOk();

        $body = $this->payload(overrides: ['employment' => ['employee_type' => 'permanent']]);
        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", ['employment' => $this->forUpdate($body)])->assertOk();

        Event::assertDispatchedTimes(ProbationPassed::class, 1);
    }

    /** ผ่านรอบ 119 วันแล้ว ฟอร์มที่เปิดค้างไว้ต้องเปลี่ยนกลับเป็นทดลองงานไม่ได้ */
    public function test_cannot_change_back_to_probationary_after_passing(): void
    {
        $employee = $this->createEmployee();
        $probation = $this->probationOf($employee);
        $this->as('hr')->postJson("/api/v1/probations/{$probation->id}/result", ['status' => 'passed'])->assertOk();

        $body = $this->payload(overrides: ['employment' => ['employee_type' => 'probationary']]);
        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", ['employment' => $this->forUpdate($body)])
            ->assertStatus(422)->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonValidationErrors(['employment.employee_type']);

        $this->assertSame('permanent', $employee->employment->fresh()->employee_type);
    }

    /** ชาวต่างชาติในช่วงแรก 15 วัน ต้องผ่านรอบ 119 วันก่อนจึงเปลี่ยนประเภทได้ */
    public function test_foreign_pre_probation_cannot_change_type(): void
    {
        Event::fake([ProbationPassed::class]);
        $employee = $this->createEmployee(overrides: $this->foreignPayload());
        $body = $this->payload(overrides: ['employment' => ['employee_type' => 'permanent']]);

        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", ['employment' => $this->forUpdate($body)])
            ->assertStatus(422)->assertJsonValidationErrors(['employment.employee_type']);

        $this->assertSame('probationary', $employee->employment->fresh()->employee_type);
        $this->assertSame(Probation::STATUS_IN, $this->probationOf($employee, Probation::STAGE_PRE)->status);
        Event::assertNotDispatched(ProbationPassed::class);
    }

    /** หน้าทดลองงานใช้ field เหล่านี้แสดงผลและกติกาของบริษัท */
    public function test_list_includes_rules_and_display_fields(): void
    {
        $employee = $this->createEmployee();

        $this->as('hr')->getJson('/api/v1/probations')->assertOk()
            ->assertJsonPath('meta.rules.probation_days', 119)
            ->assertJsonPath('meta.rules.pre_probation_alert_days', 5)
            ->assertJsonPath('data.0.employee.company_id', $employee->org->company_id)
            ->assertJsonPath('data.0.alert_days', 20)
            ->assertJsonPath('data.0.decided_at', null);
    }
}
