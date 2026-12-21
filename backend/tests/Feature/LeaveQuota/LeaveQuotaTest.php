<?php

namespace Tests\Feature\LeaveQuota;

use App\Models\AuditLog;
use App\Models\Employee;
use App\Models\EmploymentPeriod;
use App\Models\LeaveQuota;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Probation;
use App\Models\Team;
use Illuminate\Support\Carbon;
use Tests\Feature\Employees\EmployeeTestCase;

/** Feature 6 · โควตาวันลา (test-plan Q1–Q4, P5, R1, R2, R6, R7) */
class LeaveQuotaTest extends EmployeeTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        // ข้อมูลตั้งต้นเดียวกับ SettingsSeeder
        foreach ([
            // max_days: วันสูงสุดรวมไม่รับค่าจ้าง (null = ไม่จำกัด · เท่ากับ default_days = ไม่มีลาไม่รับค่าจ้าง)
            ['name' => 'พักร้อน', 'default_days' => 6, 'max_days' => 6, 'team_overlap_ok' => false],
            ['name' => 'ลากิจ', 'default_days' => 3, 'max_days' => null, 'team_overlap_ok' => false],
            ['name' => 'ลาป่วย', 'default_days' => 30, 'max_days' => 30, 'team_overlap_ok' => true, 'cert_required_days' => 3],
            ['name' => 'ลาคลอด', 'default_days' => 120, 'max_days' => 120, 'team_overlap_ok' => true, 'probation_exempt' => true, 'counts_holidays' => true],
        ] as $type) {
            LeaveType::create($type);
        }
        $this->travelTo(Carbon::parse('2027-03-01 10:00:00', 'Asia/Bangkok'));
    }

    /** @return array<string, float> ชื่อประเภท => สิทธิ์ทั้งปี */
    private function entitled(Employee $employee, string $actor = 'hr', string $query = ''): array
    {
        $quotas = $this->as($actor)->getJson("/api/v1/employees/{$employee->id}/leave-quotas{$query}")->assertOk()->json('data.quotas');

        return collect($quotas)->mapWithKeys(fn ($q) => [$q['leave_type_name'] => (float) $q['entitled_days']])->all();
    }

    private function quotaId(Employee $employee, string $type): int
    {
        return LeaveQuota::where('employee_id', $employee->id)->whereHas('leaveType', fn ($q) => $q->where('name', $type))->where('year', 2027)->value('id');
    }

    public function test_q1_probation_has_only_maternity(): void
    {
        // ลาคลอดแสดงเฉพาะพนักงานหญิงทุกมุมมอง (ผู้ใช้สั่ง 21 ธ.ค. 2569) จึงใช้พนักงานหญิง · พนักงานชายต้องไม่เห็นลาคลอด
        $male = $this->createEmployee();
        $this->assertSame(['พักร้อน' => 0.0, 'ลากิจ' => 0.0, 'ลาป่วย' => 0.0], $this->entitled($male));

        $employee = $this->createEmployee(overrides: ['profile' => ['gender' => 'female']]);

        $this->assertSame(['พักร้อน' => 0.0, 'ลากิจ' => 0.0, 'ลาป่วย' => 0.0, 'ลาคลอด' => 120.0], $this->entitled($employee));
        $this->as('hr')->getJson("/api/v1/employees/{$employee->id}/leave-quotas")
            ->assertJsonPath('data.is_probation', true)
            ->assertJsonPath('data.year', 2027)
            ->assertJsonPath('data.available_years', [2028, 2027]) // A12: เปิดปีหน้าให้ยื่นลาล่วงหน้า
            ->assertJsonPath('data.quotas.0.source', 'auto')
            ->assertJsonPath('data.quotas.0.remaining_days', 0);
    }

    public function test_p5_q2_passing_probation_grants_full_quota_including_vacation(): void
    {
        $employee = $this->createEmployee(overrides: ['profile' => ['gender' => 'female']]);
        $probation = Probation::where('employee_id', $employee->id)->sole();
        $this->assertSame(0.0, $this->entitled($employee)['พักร้อน']);

        $this->as('hr')->postJson("/api/v1/probations/{$probation->id}/result", ['status' => 'passed'])->assertOk();

        // listener สร้างโควตาทันทีหลังผ่านทดลองงาน · พักร้อนได้เต็มจำนวนทันที ไม่ต้องรอครบ 1 ปี (กติกา 18 ธ.ค. 2569)
        $this->assertSame(3.0, LeaveQuota::find($this->quotaId($employee, 'ลากิจ'))->entitled_days);
        $this->assertSame(['พักร้อน' => 6.0, 'ลากิจ' => 3.0, 'ลาป่วย' => 30.0, 'ลาคลอด' => 120.0], $this->entitled($employee));
    }

    public function test_q3_permanent_employee_gets_vacation_from_first_year(): void
    {
        $employee = $this->createEmployee(overrides: ['employment' => ['employee_type' => 'permanent', 'start_date' => '2026-03-02']]);
        $this->assertSame(6.0, $this->entitled($employee)['พักร้อน']);

        $this->travelTo(Carbon::parse('2027-03-02 08:00:00', 'Asia/Bangkok'));
        $this->assertSame(6.0, $this->entitled($employee)['พักร้อน']);
        $this->as('hr')->getJson("/api/v1/employees/{$employee->id}/leave-quotas")->assertJsonPath('data.available_years', [2028, 2027, 2026]);
    }

    public function test_q4_new_year_starts_fresh_quota(): void
    {
        $employee = $this->createEmployee(overrides: ['employment' => ['employee_type' => 'permanent']]);
        $this->entitled($employee);
        LeaveQuota::whereKey($this->quotaId($employee, 'ลากิจ'))->update(['used_days' => 2]);

        $this->travelTo(Carbon::parse('2027-12-31 23:59:59', 'Asia/Bangkok'));
        $this->as('hr')->getJson("/api/v1/employees/{$employee->id}/leave-quotas")->assertJsonPath('data.year', 2027);

        $this->travelTo(Carbon::parse('2028-01-01 00:00:00', 'Asia/Bangkok'));
        $quotas = collect($this->as('hr')->getJson("/api/v1/employees/{$employee->id}/leave-quotas")->assertJsonPath('data.year', 2028)->json('data.quotas'));
        $this->assertSame(0, $quotas->firstWhere('leave_type_name', 'ลากิจ')['used_days']);
        $this->assertSame(2.0, LeaveQuota::find($this->quotaId($employee, 'ลากิจ'))->used_days);
        $this->as('hr')->getJson("/api/v1/employees/{$employee->id}/leave-quotas?year=2027")->assertOk()
            ->assertJsonPath('data.quotas.1.used_days', 2);
    }

    public function test_leave_type_days_are_read_from_settings(): void
    {
        $employee = $this->createEmployee(overrides: ['employment' => ['employee_type' => 'permanent']]);
        $this->assertSame(3.0, $this->entitled($employee)['ลากิจ']);

        LeaveType::where('name', 'ลากิจ')->update(['default_days' => 4]);
        $this->assertSame(4.0, $this->entitled($employee)['ลากิจ']);
    }

    public function test_year_without_employment_is_rejected(): void
    {
        $employee = $this->createEmployee();
        $this->as('hr')->getJson("/api/v1/employees/{$employee->id}/leave-quotas?year=2025")->assertStatus(422)->assertJsonValidationErrors(['year']);
        $this->as('hr')->getJson("/api/v1/employees/{$employee->id}/leave-quotas?year=2029")->assertStatus(422);
    }

    public function test_a12_next_year_quota_is_available_in_advance(): void
    {
        // ปีหน้า (2028) เปิดให้ดูโควตาและยื่นลาล่วงหน้าได้ ได้สิทธิ์เท่าปีปัจจุบัน
        $employee = $this->createEmployee(overrides: ['employment' => ['employee_type' => 'permanent', 'start_date' => '2026-03-02']]);

        $this->assertSame(6.0, $this->entitled($employee)['พักร้อน']);
        $this->assertSame(6.0, $this->entitled($employee, query: '?year=2028')['พักร้อน']);
        $this->as('hr')->getJson("/api/v1/employees/{$employee->id}/leave-quotas?year=2028")->assertJsonPath('data.year', 2028);
    }

    public function test_employee_reads_own_quota(): void
    {
        $this->setGender('emp', 'female');
        $this->as('emp')->getJson('/api/v1/me/leave-quotas')->assertOk()
            ->assertJsonPath('data.employee_id', $this->employeeId('emp'))
            ->assertJsonCount(4, 'data.quotas');
    }

    /** Q20 · มุมมองของพนักงานเอง ช่วงทดลองงานเห็นเฉพาะประเภทที่ใช้ได้หรือที่ถูกตั้งสิทธิ์ไว้ · HR เห็นครบเพื่อปรับยอด */
    public function test_q20_probation_employee_sees_only_usable_or_granted_quotas(): void
    {
        $employeeId = $this->employeeId('emp');
        $this->setGender('emp', 'female');
        $period = EmploymentPeriod::updateOrCreate(['employee_id' => $employeeId], ['company_id' => $this->companyA->id, 'start_date' => '2027-01-04']);
        Probation::create(['employee_id' => $employeeId, 'period_id' => $period->id, 'stage' => Probation::STAGE_MAIN,
            'status' => Probation::STATUS_IN, 'days' => 119, 'start_date' => '2027-01-04', 'end_date' => '2027-05-02', 'alert_date' => '2027-04-12']);

        $names = fn () => collect($this->as('emp')->getJson('/api/v1/me/leave-quotas')->assertOk()->json('data.quotas'))->pluck('leave_type_name')->all();
        $this->assertSame(['ลาคลอด'], $names());
        $this->as('hr')->getJson("/api/v1/employees/{$employeeId}/leave-quotas")->assertOk()->assertJsonCount(4, 'data.quotas');

        // HR ตั้งสิทธิ์ลากิจให้พนักงานคนนี้เอง → แสดงเพิ่ม (ตามที่ตั้งรายคน)
        $this->as('hr')->postJson("/api/v1/employees/{$employeeId}/leave-quotas/{$this->quotaIdOf($employeeId, 'ลากิจ')}/adjust", [
            'mode' => 'set', 'new_entitled_days' => 2, 'reason' => 'ทดสอบ',
        ])->assertOk();
        $this->assertSame(['ลากิจ', 'ลาคลอด'], collect($names())->sort()->values()->all());
    }

    private function quotaIdOf(int $employeeId, string $type): int
    {
        return LeaveQuota::where('employee_id', $employeeId)->whereHas('leaveType', fn ($q) => $q->where('name', $type))->where('year', 2027)->value('id');
    }

    public function test_quota_shows_max_days_and_unpaid_usage_on_every_endpoint(): void
    {
        $employeeId = $this->employeeId('emp');
        $this->setGender('emp', 'female');
        EmploymentPeriod::updateOrCreate(['employee_id' => $employeeId], ['company_id' => $this->companyA->id, 'start_date' => '2026-01-05']);
        LeaveType::where('name', 'ลาคลอด')->update(['default_days' => 60]);
        $personal = LeaveType::where('name', 'ลากิจ')->value('id');
        $this->as('emp')->getJson('/api/v1/me/leave-quotas')->assertOk();
        // ลากิจที่อนุมัติแล้ว 5 วัน = รับค่าจ้าง 3 (หัก used_days) + ไม่รับค่าจ้าง 2
        LeaveQuota::where('employee_id', $employeeId)->where('leave_type_id', $personal)->update(['used_days' => 3]);
        LeaveRequest::create(['employee_id' => $employeeId, 'leave_type_id' => $personal, 'start_date' => '2027-02-08', 'end_date' => '2027-02-12',
            'period' => 'full', 'days' => 5, 'paid_days' => 3, 'unpaid_days' => 2, 'reason' => 'ธุระ', 'status' => LeaveRequest::APPROVED]);

        $quotas = collect($this->as('emp')->getJson('/api/v1/me/leave-quotas')->assertOk()->json('data.quotas'))->keyBy('leave_type_name');
        $this->assertSame([3, 0, null, true, 2, 5, null], [
            $quotas['ลากิจ']['used_days'], $quotas['ลากิจ']['remaining_days'], $quotas['ลากิจ']['max_days'],
            $quotas['ลากิจ']['allows_unpaid'], $quotas['ลากิจ']['unpaid_used_days'], $quotas['ลากิจ']['total_used_days'], $quotas['ลากิจ']['max_remaining_days'],
        ]);
        // ลาคลอดรับค่าจ้าง 60 ลาได้สูงสุด 120 · พักร้อนไม่มีลาไม่รับค่าจ้าง
        $this->assertSame([60, 120, true, 120], [$quotas['ลาคลอด']['entitled_days'], $quotas['ลาคลอด']['max_days'], $quotas['ลาคลอด']['allows_unpaid'], $quotas['ลาคลอด']['max_remaining_days']]);
        $this->assertSame([6, false, 6], [$quotas['พักร้อน']['max_days'], $quotas['พักร้อน']['allows_unpaid'], $quotas['พักร้อน']['max_remaining_days']]);

        // หน้า HR (รายคนและภาพรวม) ใช้ค่าชุดเดียวกัน
        $this->as('hr')->getJson("/api/v1/employees/{$employeeId}/leave-quotas")->assertOk()
            ->assertJsonPath('data.quotas.1.unpaid_used_days', 2);
        $row = collect($this->as('hr')->getJson('/api/v1/leave-quotas/summary')->assertOk()->json('data.items'))->firstWhere('employee_id', $employeeId);
        $this->assertSame(5, collect($row['quotas'])->firstWhere('leave_type_name', 'ลากิจ')['total_used_days']);
    }

    // ---------- ปรับยอด ----------

    public function test_hr_adjusts_quota_with_delta_and_set(): void
    {
        $employee = $this->createEmployee(overrides: ['employment' => ['employee_type' => 'permanent']]);
        $this->entitled($employee);
        $id = $this->quotaId($employee, 'ลากิจ');

        $this->as('hr')->postJson("/api/v1/employees/{$employee->id}/leave-quotas/{$id}/adjust", ['mode' => 'delta', 'delta_days' => 1.5, 'reason' => 'ชดเชยทำงานวันหยุด'])
            ->assertOk()->assertJsonPath('data.entitled_days', 4.5)->assertJsonPath('data.source', 'manual')
            ->assertJsonPath('message', 'ปรับยอดโควตาวันลาเรียบร้อยแล้ว');
        $this->as('hr')->postJson("/api/v1/employees/{$employee->id}/leave-quotas/{$id}/adjust", ['mode' => 'set', 'new_entitled_days' => 2, 'reason' => 'แก้ไขยอด'])
            ->assertOk()->assertJsonPath('data.entitled_days', 2);

        // แถว manual ไม่ถูกคำนวณทับเมื่ออ่านใหม่
        $this->assertSame(2.0, $this->entitled($employee)['ลากิจ']);
        $log = AuditLog::where('target_table', 'LEAVE_QUOTA')->where('target_id', $id)->latest('id')->first();
        $this->assertSame('แก้ไขยอด', $log->reason);
    }

    public function test_adjust_validation(): void
    {
        $employee = $this->createEmployee(overrides: ['employment' => ['employee_type' => 'permanent']]);
        $this->entitled($employee);
        $id = $this->quotaId($employee, 'ลากิจ');
        LeaveQuota::whereKey($id)->update(['used_days' => 2]);
        $url = "/api/v1/employees/{$employee->id}/leave-quotas/{$id}/adjust";

        $this->as('hr')->postJson($url, ['mode' => 'delta', 'delta_days' => -2, 'reason' => 'x'])->assertStatus(422)->assertJsonPath('code', 'QUOTA_NEGATIVE_NOT_ALLOWED');
        $this->as('hr')->postJson($url, ['mode' => 'delta', 'delta_days' => 1, 'reason' => ''])->assertStatus(422)->assertJsonValidationErrors(['reason']);
        $this->as('hr')->postJson($url, ['mode' => 'delta', 'delta_days' => 0, 'reason' => 'x'])->assertStatus(422)->assertJsonValidationErrors(['delta_days']);
        $this->as('hr')->postJson($url, ['mode' => 'set', 'new_entitled_days' => 2.3, 'reason' => 'x'])->assertStatus(422)->assertJsonValidationErrors(['new_entitled_days']);
        $this->as('hr')->postJson("/api/v1/employees/{$employee->id}/leave-quotas/999999/adjust", ['mode' => 'delta', 'delta_days' => 1, 'reason' => 'x'])
            ->assertNotFound()->assertJsonPath('code', 'QUOTA_NOT_FOUND');
    }

    // ---------- สิทธิ์ ----------

    public function test_permissions(): void
    {
        $employee = $this->createEmployee();
        $this->entitled($employee);
        $id = $this->quotaId($employee, 'ลาคลอด');

        $this->as('emp')->getJson("/api/v1/employees/{$employee->id}/leave-quotas")->assertForbidden(); // R1
        $this->as('hrB')->getJson("/api/v1/employees/{$employee->id}/leave-quotas")->assertNotFound()->assertJsonPath('code', 'EMPLOYEE_NOT_FOUND'); // R2
        $this->as('lead')->postJson("/api/v1/employees/{$employee->id}/leave-quotas/{$id}/adjust", ['mode' => 'delta', 'delta_days' => 1, 'reason' => 'x'])->assertForbidden();

        // HR ปรับยอดของ Admin และของตนเองไม่ได้
        $this->as('admin')->getJson('/api/v1/me/leave-quotas');
        $adminQuota = LeaveQuota::where('employee_id', $this->employeeId('admin'))->value('id');
        $this->as('hr')->postJson("/api/v1/employees/{$this->employeeId('admin')}/leave-quotas/{$adminQuota}/adjust", ['mode' => 'delta', 'delta_days' => 1, 'reason' => 'x'])
            ->assertForbidden()->assertJsonPath('code', 'FORBIDDEN_ROLE');
        $this->as('hr')->getJson('/api/v1/me/leave-quotas');
        $own = LeaveQuota::where('employee_id', $this->employeeId('hr'))->value('id');
        $this->as('hr')->postJson("/api/v1/employees/{$this->employeeId('hr')}/leave-quotas/{$own}/adjust", ['mode' => 'delta', 'delta_days' => 1, 'reason' => 'x'])
            ->assertForbidden();
    }

    public function test_r6_r7_lead_sees_only_own_team_in_summary(): void
    {
        $member = $this->createEmployee();
        $other = $this->createEmployee(overrides: ['employment' => ['team_id' => null]]);
        Team::whereKey($this->org[$this->companyA->id]['team'])->update(['lead_employee_id' => $this->employeeId('lead')]);

        $codes = collect($this->as('lead')->getJson('/api/v1/leave-quotas/summary')->assertOk()->json('data.items'))->pluck('employee_code');
        $this->assertContains($member->employee_code, $codes);
        $this->assertNotContains($other->employee_code, $codes);
        $this->as('lead')->getJson("/api/v1/employees/{$other->id}/leave-quotas")->assertNotFound();

        $hrB = collect($this->as('hrB')->getJson('/api/v1/leave-quotas/summary')->json('data.items'))->pluck('employee_code');
        $this->assertNotContains($member->employee_code, $hrB);
        $this->as('emp')->getJson('/api/v1/leave-quotas/summary')->assertForbidden();
    }
}
