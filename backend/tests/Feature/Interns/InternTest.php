<?php

namespace Tests\Feature\Interns;

use App\Models\ApprovalLog;
use App\Models\Employee;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Probation;
use App\Models\Role;
use App\Models\Team;
use App\Models\User;
use App\Support\Employees\InternshipPeriod;
use App\Support\RoleCatalog;
use Illuminate\Support\Carbon;
use Tests\Feature\Employees\EmployeeTestCase;

/**
 * Role นักศึกษาฝึกงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN1–IN9) · ข้อมูลสมมติทั้งหมด
 * 2027-03-01 เป็นวันจันทร์ · intern อยู่ทีมเดียวกับ lead ซึ่งเป็นหัวหน้าทีม
 */
class InternTest extends EmployeeTestCase
{
    private int $unpaidType;

    private int $personalType;

    private int $teamId;

    protected function setUp(): void
    {
        parent::setUp();
        $this->personalType = LeaveType::create(['name' => 'ลากิจ', 'default_days' => 3, 'max_days' => null, 'team_overlap_ok' => false])->id;
        $this->unpaidType = LeaveType::create(['name' => 'ลาไม่รับค่าจ้าง', 'default_days' => 0, 'max_days' => null, 'team_overlap_ok' => true, 'intern_only' => true])->id;
        $this->travelTo(Carbon::parse('2027-03-01 10:00:00', 'Asia/Bangkok'));

        $this->users['intern'] = User::factory()->withRole(Role::INTERN)->forCompany($this->companyA)->create(['email' => 'intern@example.com']);
        foreach (['intern' => Employment::INTERN, 'emp' => 'permanent', 'lead' => 'permanent'] as $key => $type) {
            Employment::updateOrCreate(['employee_id' => $this->employeeId($key)], [
                'employee_type' => $type, 'employment_type' => $type === Employment::INTERN ? 'unpaid' : 'monthly',
                'manpower_type' => $type === Employment::INTERN ? null : 'new', 'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00',
            ]);
            EmploymentPeriod::updateOrCreate(['employee_id' => $this->employeeId($key)], ['company_id' => $this->companyA->id, 'start_date' => '2026-01-05']);
        }

        $this->teamId = $this->org[$this->companyA->id]['team'];
        $this->assignOrg('intern', ['team_id' => $this->teamId]);
        $this->assignOrg('lead', ['team_id' => $this->teamId]);
        $this->setLead($this->employeeId('lead'));
    }

    private function setLead(?int $employeeId): void
    {
        Team::whereKey($this->teamId)->update(['lead_employee_id' => $employeeId]);
    }

    private function internLeave(array $body = []): int
    {
        return $this->as('intern')->postJson('/api/v1/leaves', array_merge([
            'leave_type_id' => $this->unpaidType, 'period' => 'full', 'start_date' => '2027-03-02', 'end_date' => '2027-03-04', 'reason' => 'สอบปลายภาค',
        ], $body))->assertCreated()->json('data.id');
    }

    private function internPayload(array $employment = []): array
    {
        return $this->payload(null, ['employment' => array_merge([
            'role_code' => 'INTERN', 'start_date' => '2027-01-05', 'employment_type' => null,
            // ช่องที่ฟอร์มนักศึกษาฝึกงานซ่อน: ส่งมาก็ต้องถูกล้าง
            'job_level' => 'staff', 'manpower_type' => 'new', 'employee_type' => 'probationary', 'contract_end_date' => '2027-12-31',
        ], $employment)]);
    }

    public function test_in1_intern_role_in_catalog_and_account_page_cannot_switch_to_or_from_intern(): void
    {
        $this->assertContains(Role::INTERN, RoleCatalog::assignableBy(Role::HR));
        $this->assertContains(Role::INTERN, RoleCatalog::assignableBy(Role::SUPER_ADMIN));
        $this->assertContains(Role::INTERN, array_column(RoleCatalog::table(), 'code'));

        $this->as('hr')->putJson('/api/v1/accounts/'.$this->users['emp']->id.'/role', ['role_code' => 'INTERN'])
            ->assertStatus(422)->assertJsonPath('code', 'ROLE_INTERN_CHANGE_NOT_ALLOWED');
        $this->as('sa')->putJson('/api/v1/accounts/'.$this->users['intern']->id.'/role', ['role_code' => 'EMP'])
            ->assertStatus(422)->assertJsonPath('code', 'ROLE_INTERN_CHANGE_NOT_ALLOWED');
        $this->assertSame(Role::EMPLOYEE, $this->users['emp']->fresh()->roleCode());
    }

    public function test_in2_intern_form_hides_fields_defaults_end_date_and_skips_probation(): void
    {
        $id = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload())->assertCreated()->json('data.id');
        $employee = Employee::with(['employment', 'org', 'user'])->findOrFail($id);

        $this->assertSame(Role::INTERN, $employee->user->roleCode());
        $this->assertSame(Employment::INTERN, $employee->employment->employee_type);
        $this->assertSame('unpaid', $employee->employment->employment_type);
        $this->assertNull($employee->employment->manpower_type);
        $this->assertNull($employee->employment->contract_end_date);
        $this->assertNull($employee->org->job_level);
        // ไม่กรอกวันสิ้นสุด = ครบ 4 เดือนพอดี (internship_months ของบริษัท)
        $this->assertSame('2027-05-04', $employee->employment->internship_end_date->format('Y-m-d'));
        $this->assertFalse(Probation::where('employee_id', $id)->exists());

        $this->as('hr')->getJson("/api/v1/employees/{$id}")->assertOk()
            ->assertJsonPath('data.employment.is_intern', true)
            ->assertJsonPath('data.employment.internship_start_date', '2027-01-05')
            ->assertJsonPath('data.employment.internship_end_date', '2027-05-04')
            ->assertJsonPath('data.employment.internship_duration.label', '4 เดือน')
            ->assertJsonPath('data.employment.employment_type_label', 'ไม่ได้รับค่าจ้าง');
    }

    public function test_in3_internship_must_be_at_least_minimum_months_and_uses_paid_unpaid_types(): void
    {
        $this->as('hr')->postJson('/api/v1/employees', $this->internPayload(['internship_end_date' => '2027-03-31']))
            ->assertStatus(422)->assertJsonValidationErrors(['employment.internship_end_date']);
        $this->as('hr')->postJson('/api/v1/employees', $this->internPayload(['employment_type' => 'monthly']))
            ->assertStatus(422)->assertJsonValidationErrors(['employment.employment_type']);

        $id = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload(['internship_end_date' => '2027-08-31', 'employment_type' => 'paid']))
            ->assertCreated()->json('data.id');
        $this->as('hr')->getJson("/api/v1/employees/{$id}")
            ->assertJsonPath('data.employment.internship_duration.label', '7 เดือน 27 วัน')
            ->assertJsonPath('data.employment.employment_type_label', 'ได้รับค่าจ้าง');

        // ขั้นต่ำอ่านจาก SYSTEM_SETTING ทุกครั้ง: เปลี่ยนเป็น 6 เดือนแล้ว 4 เดือนบันทึกไม่ได้
        $this->configure($this->companyA, ['internship_months' => 6]);
        $this->as('hr')->postJson('/api/v1/employees', $this->internPayload(['internship_end_date' => '2027-05-04']))
            ->assertStatus(422)->assertJsonValidationErrors(['employment.internship_end_date']);
    }

    public function test_in4_internship_duration_counts_both_ends_and_month_end_starts(): void
    {
        $this->assertSame(['total_days' => 86, 'months' => 2, 'days' => 27, 'label' => '2 เดือน 27 วัน'], InternshipPeriod::duration('2027-01-05', '2027-03-31'));
        $this->assertSame('2027-05-04', InternshipPeriod::endAfter('2027-01-05', 4)->toDateString());
        $this->assertSame('4 เดือน', InternshipPeriod::duration('2027-01-05', '2027-05-04')['label']);
        // เริ่มปลายเดือน: ไม่ล้นไปเดือนถัดไป และค่าเริ่มต้นยังเป็น "4 เดือน" พอดี
        $this->assertSame('2028-02-28', InternshipPeriod::endAfter('2027-10-31', 4)->toDateString());
        $this->assertSame('4 เดือน', InternshipPeriod::duration('2027-10-31', '2028-02-28')['label']);
        $this->assertNull(InternshipPeriod::duration('2027-03-01', '2027-02-28'));

        $this->as('hr')->getJson('/api/v1/employees/internship-period?start_date=2027-01-05')->assertOk()
            ->assertJsonPath('data.min_months', 4)
            ->assertJsonPath('data.default_end_date', '2027-05-04')
            ->assertJsonPath('data.duration.label', '4 เดือน');
        $this->as('hr')->getJson('/api/v1/employees/internship-period?start_date=2027-01-05&end_date=2027-03-31')
            ->assertJsonPath('data.meets_minimum', false)->assertJsonPath('data.duration.total_days', 86);
    }

    public function test_in5_intern_uses_only_intern_leave_types_and_others_cannot_use_them(): void
    {
        $this->assertSame(['ลาไม่รับค่าจ้าง'], array_column($this->as('intern')->getJson('/api/v1/leave-types')->assertOk()->json('data'), 'name'));
        $this->assertNotContains('ลาไม่รับค่าจ้าง', array_column($this->as('emp')->getJson('/api/v1/leave-types')->json('data'), 'name'));
        $this->assertSame(['ลาไม่รับค่าจ้าง'], array_column($this->as('intern')->getJson('/api/v1/me/leave-quotas')->assertOk()->json('data.quotas'), 'leave_type_name'));

        $this->as('intern')->postJson('/api/v1/leaves', [
            'leave_type_id' => $this->personalType, 'period' => 'full', 'start_date' => '2027-03-02', 'end_date' => '2027-03-02', 'reason' => 'ธุระ',
        ])->assertStatus(422)->assertJsonPath('code', 'LEAVE_TYPE_NOT_ALLOWED');
        $this->as('emp')->postJson('/api/v1/leaves', [
            'leave_type_id' => $this->unpaidType, 'period' => 'full', 'start_date' => '2027-03-02', 'end_date' => '2027-03-02', 'reason' => 'ธุระ',
        ])->assertStatus(422)->assertJsonPath('code', 'LEAVE_TYPE_NOT_ALLOWED');

        // ลา 3 วัน = ไม่รับค่าจ้าง 3 วัน (รับค่าจ้าง 0 วัน ลาได้ไม่จำกัด)
        $id = $this->internLeave();
        $this->assertSame(0.0, LeaveRequest::find($id)->paid_days);
        $this->assertSame(3.0, LeaveRequest::find($id)->unpaid_days);
    }

    public function test_in6_intern_leave_needs_team_lead_then_hr(): void
    {
        $id = $this->internLeave();
        $this->assertSame(LeaveRequest::STEP_LEAD, LeaveRequest::find($id)->approval_step);

        // ขั้น Lead: HR และ Super admin ข้ามขั้นไม่ได้
        $this->as('hr')->postJson("/api/v1/approvals/intern-leaves/{$id}/approve")->assertForbidden()->assertJsonPath('code', 'NOT_CURRENT_APPROVER');
        $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/approve")->assertForbidden()->assertJsonPath('code', 'NOT_CURRENT_APPROVER');

        $this->as('lead')->getJson('/api/v1/approvals/intern-leaves')->assertOk()
            ->assertJsonPath('meta.total', 1)->assertJsonPath('meta.awaiting_me_count', 1)
            ->assertJsonPath('data.0.approval_step', 'lead')->assertJsonPath('data.0.can_decide', true);
        $this->as('lead')->postJson("/api/v1/approvals/intern-leaves/{$id}/approve", ['comment' => 'เห็นควรอนุมัติ'])->assertOk()
            ->assertJsonPath('data.status', 'pending')->assertJsonPath('data.approval_step', 'hr');
        $this->as('lead')->postJson("/api/v1/approvals/intern-leaves/{$id}/approve")->assertForbidden();
        $this->as('intern')->getJson('/api/v1/me/leaves')->assertJsonPath('data.0.approval_step', 'hr');

        // ขั้น HR: หักโควตาและแยกวันรับ/ไม่รับค่าจ้างตอนอนุมัติขั้นสุดท้าย
        $this->as('hr')->getJson('/api/v1/approvals/intern-leaves')->assertJsonPath('meta.awaiting_me_count', 1);
        $this->as('hrB')->postJson("/api/v1/approvals/intern-leaves/{$id}/approve")->assertNotFound();
        $this->as('hr')->postJson("/api/v1/approvals/intern-leaves/{$id}/approve")->assertOk()->assertJsonPath('data.status', 'approved');

        $leave = LeaveRequest::find($id);
        $this->assertSame([0.0, 3.0], [$leave->paid_days, $leave->unpaid_days]);
        $this->assertSame($this->users['lead']->id, $leave->lead_approver_id);
        $this->assertSame($this->users['hr']->id, $leave->approver_id);
        $this->assertSame(2, ApprovalLog::for(ApprovalLog::TYPE_LEAVE, $id)->where('action', ApprovalLog::APPROVE)->count());
    }

    public function test_in7_no_team_lead_starts_at_hr_and_removed_lead_falls_back_to_hr(): void
    {
        $this->setLead(null);
        $first = $this->internLeave();
        $this->assertSame(LeaveRequest::STEP_HR, LeaveRequest::find($first)->approval_step);
        // ทีมไม่มีหัวหน้า: Lead ที่เพียงสังกัดทีมมองไม่เห็นใบนี้ (IN10)
        $this->as('lead')->postJson("/api/v1/approvals/intern-leaves/{$first}/approve")->assertNotFound();
        // Admin ของบริษัทเดียวกันอนุมัติขั้น HR ได้
        $this->as('admin')->postJson("/api/v1/approvals/intern-leaves/{$first}/approve")->assertOk()->assertJsonPath('data.status', 'approved');

        $this->setLead($this->employeeId('lead'));
        $second = $this->internLeave(['start_date' => '2027-03-08', 'end_date' => '2027-03-08']);
        $this->assertSame(LeaveRequest::STEP_LEAD, LeaveRequest::find($second)->approval_step);
        // ปลดหัวหน้าทีมระหว่างรอ: ใบไม่ค้าง ฝ่ายบุคคลอนุมัติต่อได้
        $this->setLead(null);
        $this->as('hr')->postJson("/api/v1/approvals/intern-leaves/{$second}/approve")->assertOk()->assertJsonPath('data.status', 'approved');
    }

    public function test_in8_reject_or_ask_reason_at_lead_step(): void
    {
        $asked = $this->internLeave(['start_date' => '2027-03-08', 'end_date' => '2027-03-08']);
        $this->as('lead')->postJson("/api/v1/approvals/intern-leaves/{$asked}/ask-reason", ['comment' => 'ขอเอกสารจากมหาวิทยาลัย'])->assertOk()
            ->assertJsonPath('data.status', 'need_reason');
        $this->as('intern')->patchJson("/api/v1/leaves/{$asked}/reason", ['reason' => 'สอบปลายภาค มีตารางสอบแนบ'])->assertOk()
            ->assertJsonPath('data.status', 'pending')->assertJsonPath('data.approval_step', 'lead');

        $rejected = $this->internLeave();
        $this->as('lead')->postJson("/api/v1/approvals/intern-leaves/{$rejected}/reject", ['comment' => 'ช่วงนี้มีงานส่งลูกค้า'])->assertOk()
            ->assertJsonPath('data.status', 'rejected');
        $this->as('hr')->postJson("/api/v1/approvals/intern-leaves/{$rejected}/approve")->assertStatus(409);
        $this->assertSame('ช่วงนี้มีงานส่งลูกค้า', collect($this->as('intern')->getJson('/api/v1/me/leaves')->json('data'))->firstWhere('id', $rejected)['ceo_comment']);
    }

    public function test_in9_intern_inbox_is_only_for_intern_leaves_and_approver_roles(): void
    {
        $regular = $this->as('emp')->postJson('/api/v1/leaves', [
            'leave_type_id' => $this->personalType, 'period' => 'full', 'start_date' => '2027-03-02', 'end_date' => '2027-03-02', 'reason' => 'ธุระ',
        ])->assertCreated()->json('data.id');
        $this->assertNull(LeaveRequest::find($regular)->approval_step);

        // ใบลาทั่วไปยังเป็นของ Super admin เท่านั้น
        $this->as('hr')->getJson("/api/v1/approvals/intern-leaves/{$regular}")->assertNotFound();
        $this->as('hr')->postJson("/api/v1/approvals/intern-leaves/{$regular}/approve")->assertNotFound();
        foreach (['emp', 'intern'] as $key) {
            $this->as($key)->getJson('/api/v1/approvals/intern-leaves')->assertForbidden();
        }

        // Super admin เห็นใบลา Intern ในกล่องรวม แต่กดได้เฉพาะขั้น HR
        $id = $this->internLeave(['start_date' => '2027-03-09', 'end_date' => '2027-03-09']);
        $item = collect($this->as('sa')->getJson('/api/v1/approvals?type=leave')->json('data'))->firstWhere('id', $id);
        $this->assertSame(['lead', false], [$item['approval_step'], $item['can_decide']]);
    }

    public function test_in10_lead_sees_only_intern_leaves_of_teams_they_lead(): void
    {
        $id = $this->internLeave();
        // กล่องรวม /approvals ยังเป็นของ Super admin · Lead ใช้ /approvals/intern-leaves
        $this->as('lead')->getJson('/api/v1/approvals')->assertForbidden();
        $this->as('lead')->getJson('/api/v1/approvals/intern-leaves?status=all')->assertOk()->assertJsonPath('meta.total', 1);

        // Lead เพียงสังกัดทีม แต่ไม่ได้เป็นหัวหน้า: ไม่เห็นใบลา และเปิดหรือตัดสินไม่ได้
        $this->setLead($this->employeeId('emp'));
        $this->as('lead')->getJson('/api/v1/approvals/intern-leaves?status=all')->assertOk()
            ->assertJsonPath('meta.total', 0)->assertJsonPath('meta.awaiting_me_count', 0);
        $this->as('lead')->getJson("/api/v1/approvals/intern-leaves/{$id}")->assertNotFound();
        $this->as('lead')->postJson("/api/v1/approvals/intern-leaves/{$id}/approve")->assertNotFound();

        // ทีมอื่นที่ Lead เป็นหัวหน้า (Lead ไม่ได้สังกัด): เห็นและตัดสินขั้น 1 ได้
        $otherTeam = Team::factory()->create(['company_id' => $this->companyA->id, 'lead_employee_id' => $this->employeeId('lead')])->id;
        $this->assignOrg('intern', ['team_id' => $otherTeam]);
        $this->as('lead')->getJson('/api/v1/approvals/intern-leaves')->assertOk()
            ->assertJsonPath('meta.awaiting_me_count', 1)->assertJsonPath('data.0.id', $id);
        $this->as('lead')->postJson("/api/v1/approvals/intern-leaves/{$id}/approve")->assertOk()->assertJsonPath('data.approval_step', 'hr');
    }
}
