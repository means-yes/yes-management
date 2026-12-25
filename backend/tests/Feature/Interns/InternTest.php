<?php

namespace Tests\Feature\Interns;

use App\Events\ProbationPassed;
use App\Models\ApprovalLog;
use App\Models\Attendance;
use App\Models\AuditLog;
use App\Models\Employee;
use App\Models\EmployeeOrg;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Probation;
use App\Models\Role;
use App\Models\Team;
use App\Models\User;
use App\Notifications\InternshipDueNotification;
use App\Support\Employees\InternshipAlerts;
use App\Support\Employees\InternshipPeriod;
use App\Support\Probation\ProbationManager;
use App\Support\Probation\ProbationSchedule;
use App\Support\RoleCatalog;
use Illuminate\Support\Arr;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Notification;
use Illuminate\Testing\TestResponse;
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

    public function test_in38_people_list_marks_interns_for_name_label(): void
    {
        $flags = fn (string $key) => $this->as($key)->getJson('/api/v1/avatars')->assertOk()->collect('data')->pluck('is_intern', 'employee_id');

        foreach (['sa', 'hr', 'lead', 'intern'] as $viewer) {
            $rows = $flags($viewer);
            $this->assertTrue($rows[$this->employeeId('intern')], $viewer);
            $this->assertFalse($rows[$this->employeeId('lead')], $viewer);
        }

        // แถวเก่าที่ประเภทพนักงานไม่ตรงกับ role ของบัญชียังมีป้าย (เกณฑ์เดียวกับรายชื่อพนักงาน)
        Employment::where('employee_id', $this->employeeId('intern'))->update(['employee_type' => 'permanent']);
        Employment::where('employee_id', $this->employeeId('emp'))->update(['employee_type' => Employment::INTERN]);
        $rows = $flags('hr');
        $this->assertTrue($rows[$this->employeeId('intern')]);
        $this->assertTrue($rows[$this->employeeId('emp')]);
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
        // วันสิ้นสุดคำนวณเอง: เริ่ม 2027-01-05 + 120 วัน (internship_days ของบริษัท · วันเริ่มเป็นวันที่ 1) = 2027-05-04
        $this->assertSame('2027-01-05', $employee->employment->internship_start_date->format('Y-m-d'));
        $this->assertSame('2027-05-04', $employee->employment->internship_end_date->format('Y-m-d'));
        $this->assertFalse(Probation::where('employee_id', $id)->exists());

        $this->as('hr')->getJson("/api/v1/employees/{$id}")->assertOk()
            ->assertJsonPath('data.employment.is_intern', true)
            ->assertJsonPath('data.employment.internship_start_date', '2027-01-05')
            ->assertJsonPath('data.employment.internship_end_date', '2027-05-04')
            ->assertJsonPath('data.employment.internship_duration.label', '4 เดือน')
            ->assertJsonPath('data.employment.employment_type_label', 'ไม่ได้รับค่าจ้าง');
    }

    public function test_in3_end_date_is_calculated_from_days_and_the_screen_value_is_ignored(): void
    {
        // วันสิ้นสุดที่หน้าจอส่งมา (2027-03-31) ไม่ถูกใช้ ระบบคำนวณเองจากจำนวนวันของบริษัท
        $id = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload(['internship_end_date' => '2027-03-31', 'employment_type' => 'paid']))
            ->assertCreated()->json('data.id');
        $this->as('hr')->getJson("/api/v1/employees/{$id}")
            ->assertJsonPath('data.employment.internship_end_date', '2027-05-04')
            ->assertJsonPath('data.employment.internship_duration.label', '4 เดือน')
            ->assertJsonPath('data.employment.employment_type_label', 'ได้รับค่าจ้าง');
        $this->as('hr')->postJson('/api/v1/employees', $this->internPayload(['employment_type' => 'monthly']))
            ->assertStatus(422)->assertJsonValidationErrors(['employment.employment_type']);

        // จำนวนวันอ่านจาก SYSTEM_SETTING ทุกครั้ง: เปลี่ยนเป็น 30 วันแล้ว เริ่ม 2027-01-05 สิ้นสุด 2027-02-03
        $this->configure($this->companyA, ['internship_days' => 30, 'internship_alert_days' => 5]);
        $short = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload())->assertCreated()->json('data.id');
        $this->assertSame('2027-02-03', Employment::where('employee_id', $short)->first()->internship_end_date->format('Y-m-d'));

        // บริษัทยังไม่ได้ตั้งจำนวนวัน: บันทึกไม่ได้ และแจ้งให้ Super admin ตั้งค่า
        $this->configure($this->companyA, ['internship_days' => null, 'internship_alert_days' => null]);
        $this->as('hr')->postJson('/api/v1/employees', $this->internPayload())
            ->assertStatus(422)->assertJsonValidationErrors(['employment.internship_end_date']);
    }

    public function test_in4_internship_window_uses_the_same_math_as_probation(): void
    {
        // เริ่ม 2027-01-05 ฝึกงาน 120 วัน: สิ้นสุด 2027-05-04 แจ้งเตือนก่อนครบ 20 วัน = 2027-04-14
        $this->assertSame(['end_date' => '2027-05-04', 'alert_date' => '2027-04-14'], InternshipPeriod::window('2027-01-05', 120, 20));
        // สูตรเดียวกับทดลองงาน 119 วัน (ProbationSchedule · test-plan P1)
        $this->assertSame(ProbationSchedule::compute('2027-01-05', 119, 20), InternshipPeriod::window('2027-01-05', 119, 20));
        $this->assertSame(['total_days' => 86, 'months' => 2, 'days' => 27, 'label' => '3 เดือน'], InternshipPeriod::duration('2027-01-05', '2027-03-31'));
        $this->assertSame('4 เดือน', InternshipPeriod::duration('2027-01-05', '2027-05-04')['label']);
        $this->assertNull(InternshipPeriod::duration('2027-03-01', '2027-02-28'));

        $this->as('hr')->getJson('/api/v1/employees/internship-period?start_date=2027-01-05')->assertOk()
            ->assertJsonPath('data.days', 120)
            ->assertJsonPath('data.alert_days', 20)
            ->assertJsonPath('data.end_date', '2027-05-04')
            ->assertJsonPath('data.alert_date', '2027-04-14')
            ->assertJsonPath('data.duration.label', '4 เดือน');

        $this->configure($this->companyA, ['internship_days' => null]);
        $this->as('hr')->getJson('/api/v1/employees/internship-period?start_date=2027-01-05')
            ->assertStatus(409)->assertJsonPath('code', 'INTERNSHIP_RULES_MISSING');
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

    // ---------- แปลงพนักงานเดิมเป็นนักศึกษาฝึกงานและแปลงกลับ (ผู้ใช้สั่ง 21 ธ.ค. 2569) ----------

    /** @return TestResponse */
    private function convert(string $actor, string $target, array $body)
    {
        return $this->as($actor)->postJson('/api/v1/employees/'.$this->employeeId($target).'/convert-type', $body);
    }

    /** body ของ PUT /employees/{id} หน้า 3 (แก้ไขไม่ส่ง role_code) */
    private function employmentBody(array $overrides = []): array
    {
        return ['employment' => array_merge(Arr::except($this->payload()['employment'], ['role_code']), $overrides)];
    }

    public function test_in11_convert_employee_to_intern_changes_role_and_counts_from_conversion_date(): void
    {
        $id = $this->employeeId('emp');
        $this->assignOrg('emp', ['start_date' => '2026-01-05']);

        // เริ่มฝึกงาน 2027-03-01 + 120 วัน: 2027-03-01 เป็นวันที่ 1 สิ้นสุด 2027-06-28
        $this->convert('hr', 'emp', ['to' => 'intern', 'internship_start_date' => '2027-03-01', 'employment_type' => 'paid', 'reason' => 'รับเข้าฝึกงาน'])
            ->assertOk()
            ->assertJsonPath('data.employment.is_intern', true)
            ->assertJsonPath('data.employment.employee_type', 'intern')
            ->assertJsonPath('data.employment.employment_type_label', 'ได้รับค่าจ้าง')
            ->assertJsonPath('data.employment.internship_start_date', '2027-03-01')
            ->assertJsonPath('data.employment.internship_end_date', '2027-06-28');

        $employee = Employee::with(['employment', 'org', 'user'])->findOrFail($id);
        $this->assertSame(Role::INTERN, $employee->user->roleCode());
        $this->assertSame('paid', $employee->employment->employment_type);
        $this->assertNull($employee->employment->manpower_type);
        $this->assertNull($employee->org->job_level);
        // วันเริ่มงานเปลี่ยนเป็นวันเดียวกับวันเริ่มฝึกงาน (ผู้ใช้สั่ง 24 ธ.ค. 2569 · IN39)
        $this->assertSame('2027-03-01', $employee->org->start_date->format('Y-m-d'));

        $log = AuditLog::where('target_table', 'EMPLOYEE')->where('target_id', $id)->latest('id')->firstOrFail();
        $this->assertSame('update', $log->action);
        $this->assertSame(Role::EMPLOYEE, $log->old_values['account.role']);
        $this->assertSame(Role::INTERN, $log->new_values['account.role']);
        $this->assertSame(['2026-01-05', '2027-03-01'], [$log->old_values['start_date'], $log->new_values['start_date']]);
        $this->assertStringContainsString('แปลงเป็นนักศึกษาฝึกงาน', (string) $log->reason);

        // กติกาของ Intern ใช้ทันที: เห็นเฉพาะประเภทลาของ Intern
        $this->users['emp'] = $this->users['emp']->fresh();
        $this->assertSame(['ลาไม่รับค่าจ้าง'], array_column($this->as('emp')->getJson('/api/v1/leave-types')->assertOk()->json('data'), 'name'));

        // ไม่ส่งวันเริ่ม = วันเริ่มงานเดิม และไม่ส่งประเภทการจ้าง = ไม่ได้รับค่าจ้าง (ค่าเดียวกับฟอร์มเพิ่มนักศึกษาฝึกงาน)
        $this->setLead(null);
        $other = $this->employeeId('lead');
        $this->users['lead']->role()->associate(Role::where('code', Role::EMPLOYEE)->firstOrFail())->save();
        $this->assignOrg('lead', ['start_date' => '2027-02-01']);
        $this->as('hr')->postJson("/api/v1/employees/{$other}/convert-type", ['to' => 'intern'])->assertOk()
            ->assertJsonPath('data.employment.internship_start_date', '2027-02-01')
            ->assertJsonPath('data.employment.employment_type', 'unpaid');
    }

    public function test_in12_convert_to_intern_cancels_open_probation_without_creating_quotas(): void
    {
        Event::fake([ProbationPassed::class]);
        $id = $this->employeeId('emp');
        Employment::where('employee_id', $id)->update(['employee_type' => 'probationary']);
        $employee = Employee::with('currentPeriod')->findOrFail($id);
        ProbationManager::startFor($employee, $employee->currentPeriod, null);
        $this->assertSame(1, Probation::where('employee_id', $id)->where('status', Probation::STATUS_IN)->count());

        $this->convert('hr', 'emp', ['to' => 'intern', 'internship_start_date' => '2027-03-01'])->assertOk();

        // ยกเลิกรอบที่ยังไม่บันทึกผล ไม่ใช่ "ผ่าน" จึงไม่ส่ง ProbationPassed ที่จะสร้างโควตาลากิจและพักร้อนให้ Intern
        $this->assertSame(0, Probation::where('employee_id', $id)->count());
        Event::assertNotDispatched(ProbationPassed::class);
        $this->assertTrue(AuditLog::where('target_table', 'PROBATION')->where('action', 'delete')->exists());
    }

    public function test_in13_convert_is_blocked_for_other_roles_team_leads_pending_leaves_and_unconfigured_companies(): void
    {
        // บัญชี Lead ต้องเปลี่ยนเป็น Employee ก่อน
        $this->convert('hr', 'lead', ['to' => 'intern'])->assertStatus(422)->assertJsonPath('code', 'CONVERT_ROLE_NOT_ALLOWED');
        $this->assertSame(Role::LEAD, $this->users['lead']->fresh()->roleCode());

        // เป็นหัวหน้าทีมอยู่
        $this->setLead($this->employeeId('emp'));
        $this->convert('hr', 'emp', ['to' => 'intern'])->assertStatus(422)->assertJsonPath('code', 'CONVERT_TEAM_LEAD');
        $this->setLead($this->employeeId('lead'));

        // เป็น Intern อยู่แล้ว · ไม่ใช่ Intern แต่ขอแปลงกลับ
        $this->convert('hr', 'intern', ['to' => 'intern'])->assertStatus(422)->assertJsonPath('code', 'CONVERT_ALREADY_INTERN');
        $this->convert('hr', 'emp', ['to' => 'regular', 'employee_type' => 'permanent'])->assertStatus(422)->assertJsonPath('code', 'CONVERT_NOT_INTERN');

        // บริษัทยังไม่ได้ตั้งจำนวนวันฝึกงาน
        $this->configure($this->companyA, ['internship_days' => null]);
        $this->convert('hr', 'emp', ['to' => 'intern'])->assertStatus(409)->assertJsonPath('code', 'INTERNSHIP_RULES_MISSING');
        $this->configure($this->companyA, ['internship_days' => 120]);

        // สิทธิ์: Employee, Lead, Intern แปลงไม่ได้ · HR บริษัทอื่นไม่เห็นพนักงาน (404)
        foreach (['emp', 'lead', 'intern'] as $key) {
            $this->convert($key, 'emp', ['to' => 'intern'])->assertForbidden();
        }
        $this->convert('hrB', 'emp', ['to' => 'intern'])->assertNotFound();
        $this->assertSame(Role::EMPLOYEE, $this->users['emp']->fresh()->roleCode());
        // ใบลารออนุมัติไม่ขวางการแปลงแล้ว ดู IN37
    }

    public function test_in14_convert_intern_back_to_regular_employee_changes_role_and_clears_internship(): void
    {
        $id = $this->employeeId('intern');
        $this->convert('hr', 'intern', ['to' => 'regular'])->assertStatus(422)->assertJsonValidationErrors(['employee_type']);
        $this->convert('hr', 'intern', ['to' => 'regular', 'employee_type' => 'intern'])->assertStatus(422)->assertJsonValidationErrors(['employee_type']);

        $this->convert('hr', 'intern', ['to' => 'regular', 'employee_type' => 'permanent'])
            ->assertOk()
            ->assertJsonPath('data.employment.is_intern', false)
            ->assertJsonPath('data.employment.employee_type', 'permanent')
            ->assertJsonPath('data.employment.employment_type', 'monthly')
            ->assertJsonPath('data.employment.manpower_type', 'new')
            ->assertJsonPath('data.employment.internship_start_date', null)
            ->assertJsonPath('data.employment.internship_end_date', null);
        $this->assertSame(Role::EMPLOYEE, User::where('employee_id', $id)->first()->roleCode());

        // แปลงเป็นนักศึกษาฝึกงานแล้วกลับเป็นพนักงานทดลองงาน: เริ่มทดลองงานตามกติกาเดิม (นับจากวันเริ่มงานของรอบการจ้าง)
        $this->convert('hr', 'intern', ['to' => 'intern', 'internship_start_date' => '2027-03-01'])->assertOk();
        $this->convert('hr', 'intern', ['to' => 'regular', 'employee_type' => 'probationary'])->assertOk()
            ->assertJsonPath('data.employment.employee_type', 'probationary');
        $this->assertSame(1, Probation::where('employee_id', $id)->where('status', Probation::STATUS_IN)->count());

        // หน้าบัญชียังเปลี่ยน role เข้าหรือออกจาก Intern ไม่ได้ (IN1 ไม่เปลี่ยน)
        $this->as('hr')->putJson('/api/v1/accounts/'.$this->users['intern']->id.'/role', ['role_code' => 'INTERN'])
            ->assertStatus(422)->assertJsonPath('code', 'ROLE_INTERN_CHANGE_NOT_ALLOWED');
    }

    public function test_in15_edit_page_cannot_pick_intern_and_start_date_moves_internship_period(): void
    {
        $emp = $this->employeeId('emp');
        // พนักงานทั่วไปเลือก "นักศึกษาฝึกงาน" จากช่องประเภทพนักงานไม่ได้ ต้องใช้การแปลงประเภท
        $this->as('hr')->putJson("/api/v1/employees/{$emp}", $this->employmentBody(['employee_type' => 'intern']))
            ->assertStatus(422)->assertJsonValidationErrors(['employment.employee_type']);

        // Intern ที่แปลงมา: แก้ช่องอื่นโดยวันเริ่มงานเท่าเดิม ช่วงฝึกงานไม่เลื่อน
        $this->convert('hr', 'emp', ['to' => 'intern', 'internship_start_date' => '2027-03-01'])->assertOk();
        $this->as('hr')->putJson("/api/v1/employees/{$emp}", $this->employmentBody(['employment_type' => 'paid', 'start_date' => '2027-03-01']))
            ->assertOk()
            ->assertJsonPath('data.employment.internship_start_date', '2027-03-01')
            ->assertJsonPath('data.employment.internship_end_date', '2027-06-28')
            ->assertJsonPath('data.employment.employment_type', 'paid');
        // แก้วันเริ่มงาน: ช่วงฝึกงานเริ่มที่วันเริ่มงานใหม่ (ผู้ใช้สั่ง 23 ธ.ค. 2569) · ตามค่าบริษัท 120 วัน
        $this->as('hr')->putJson("/api/v1/employees/{$emp}", $this->employmentBody(['employment_type' => 'paid', 'start_date' => '2026-02-02']))
            ->assertOk()
            ->assertJsonPath('data.employment.internship_start_date', '2026-02-02')
            ->assertJsonPath('data.employment.internship_end_date', '2026-06-01');
        // กำหนดวันสิ้นสุดเองพร้อมแก้วันเริ่มงาน (กรณีที่ผู้ใช้แจ้ง): 03/08/2569 ถึง 03/03/2570 = 7 เดือน (เศษ 1 วันไม่นับ)
        $custom = ['employment_type' => 'paid', 'internship_end_mode' => 'custom', 'internship_end_date' => '2027-03-03'];
        $this->as('hr')->putJson("/api/v1/employees/{$emp}", $this->employmentBody($custom + ['start_date' => '2026-08-03']))
            ->assertOk()
            ->assertJsonPath('data.employment.start_date', '2026-08-03')
            ->assertJsonPath('data.employment.internship_start_date', '2026-08-03')
            ->assertJsonPath('data.employment.internship_end_date', '2027-03-03')
            ->assertJsonPath('data.employment.internship_duration.label', '7 เดือน');
        // วันเริ่มงานใหม่หลังวันสิ้นสุดที่กำหนดเอง: ไม่บันทึก
        $this->as('hr')->putJson("/api/v1/employees/{$emp}", $this->employmentBody($custom + ['start_date' => '2027-03-04']))
            ->assertStatus(422)->assertJsonValidationErrors(['employment.internship_end_date']);

        // Intern ที่เพิ่มจากฟอร์ม (วันเริ่มฝึกงาน = วันเริ่มงาน): แก้วันเริ่มงานแล้วช่วงฝึกงานเลื่อนตาม และแจ้งเตือนได้อีกครั้ง
        $created = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload())->assertCreated()->json('data.id');
        Employment::where('employee_id', $created)->update(['internship_alerted_at' => now()]);
        $this->as('hr')->putJson("/api/v1/employees/{$created}", $this->employmentBody(['employment_type' => 'unpaid', 'start_date' => '2027-02-01']))
            ->assertOk()
            ->assertJsonPath('data.employment.internship_start_date', '2027-02-01')
            ->assertJsonPath('data.employment.internship_end_date', '2027-05-31');
        $this->assertNull(Employment::where('employee_id', $created)->first()->internship_alerted_at);
    }

    public function test_in16_hr_gets_one_email_when_an_intern_reaches_the_alert_date(): void
    {
        $id = $this->employeeId('intern');
        // ครบ 2027-03-20 แจ้งเตือนก่อน 20 วัน = 2027-02-28 (ถึงแล้วเมื่อวันนี้ 2027-03-01)
        Employment::where('employee_id', $id)->update(['internship_start_date' => '2026-11-21', 'internship_end_date' => '2027-03-20', 'internship_alerted_at' => null]);

        $this->assertSame(['แจ้งเตือนครบกำหนดฝึกงาน '.Employee::find($id)->employee_code.' ถึงผู้รับ 1 คน'], InternshipAlerts::send(now()));
        Notification::assertSentTo($this->users['hr'], InternshipDueNotification::class);
        Notification::assertNotSentTo($this->users['hrB'], InternshipDueNotification::class);
        $this->assertNotNull(Employment::where('employee_id', $id)->first()->internship_alerted_at);

        // ส่งแล้วไม่ส่งซ้ำ
        $this->assertSame(['ไม่มีนักศึกษาฝึกงานที่ถึงวันแจ้งเตือน'], InternshipAlerts::send(now()));

        // จำนวนวันแจ้งเตือนอ่านจาก SYSTEM_SETTING ทุกครั้ง: เปลี่ยนเป็น 5 วัน (วันแจ้งเตือน 2027-03-15) ยังไม่ถึง
        Employment::where('employee_id', $id)->update(['internship_alerted_at' => null]);
        $this->configure($this->companyA, ['internship_alert_days' => 5]);
        $this->assertSame(['ไม่มีนักศึกษาฝึกงานที่ถึงวันแจ้งเตือน'], InternshipAlerts::send(now()));
        $this->travelTo(Carbon::parse('2027-03-15 08:00:00', 'Asia/Bangkok'));
        $this->assertCount(1, InternshipAlerts::due(now()));
    }

    public function test_in17_dashboard_shows_interns_near_end_of_internship_for_hr_only_in_their_company(): void
    {
        $id = $this->employeeId('intern');
        Employment::where('employee_id', $id)->update(['internship_start_date' => '2026-11-21', 'internship_end_date' => '2027-03-20']);

        $this->assertStringContainsString('internship-due', $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()->getContent());
        $this->assertStringNotContainsString('internship-due', $this->as('hrB')->getJson('/api/v1/dashboard/admin')->assertOk()->getContent());

        // ยังไม่ถึงวันแจ้งเตือน หรือเป็นพนักงานทั่วไป: ไม่แสดง
        $this->configure($this->companyA, ['internship_alert_days' => 5]);
        $this->assertStringNotContainsString('internship-due', $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()->getContent());
    }

    public function test_in18_super_admin_sets_internship_days_and_alert_days_in_company_rules(): void
    {
        $rules = [
            'checkin_open_time' => '08:30', 'work_start' => '09:30', 'late_threshold' => '09:40', 'half_day_split' => '12:30', 'work_end' => '18:30',
            'late_count_limit' => 3, 'reminder_minutes' => 10, 'approval_deadline_days' => 3, 'pre_probation_days' => 15, 'pre_probation_alert_days' => 5,
            'probation_days' => 119, 'probation_alert_days' => 20, 'leave_hours_per_day' => 8, 'upcoming_alert_days' => 7,
        ];
        $url = '/api/v1/system-settings/'.$this->companyA->id;

        $this->as('sa')->putJson($url, $rules + ['internship_days' => 90, 'internship_alert_days' => 10])->assertOk()
            ->assertJsonPath('data.internship_days', 90)->assertJsonPath('data.internship_alert_days', 10);
        // วันแจ้งเตือนต้องน้อยกว่าจำนวนวันฝึกงาน
        $this->as('sa')->putJson($url, $rules + ['internship_days' => 30, 'internship_alert_days' => 30])
            ->assertStatus(422)->assertJsonValidationErrors(['internship_alert_days']);
        // ไม่ส่งมา = คงค่าเดิม เพื่อให้หน้าจอรุ่นเก่าบันทึกได้
        $this->as('sa')->putJson($url, $rules)->assertOk()->assertJsonPath('data.internship_days', 90);
        $this->as('hr')->putJson($url, $rules + ['internship_days' => 60])->assertForbidden();
    }

    public function test_in19_probation_page_lists_interns_apart_from_probation_with_state_and_company_scope(): void
    {
        // วันนี้ 2027-03-01 · แจ้งเตือนก่อนครบ 20 วัน
        $inProgress = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload())->assertCreated()->json('data.id'); // 2027-01-05 → 2027-05-04
        $overdue = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload())->assertCreated()->json('data.id');
        Employment::where('employee_id', $overdue)->update(['internship_start_date' => '2026-10-24', 'internship_end_date' => '2027-02-20']);
        $dueSoon = $this->employeeId('intern');
        Employment::where('employee_id', $dueSoon)->update(['internship_start_date' => '2026-11-21', 'internship_end_date' => '2027-03-20']);
        // แถวเก่าที่ยังไม่มีวันสิ้นสุด (เพิ่มก่อนมีระบบคำนวณ): ระบบคำนวณให้จากวันเริ่มงาน 2027-01-05 + 120 วัน
        $legacy = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload())->assertCreated()->json('data.id');
        Employment::where('employee_id', $legacy)->update(['internship_start_date' => null, 'internship_end_date' => null]);

        $response = $this->as('hr')->getJson('/api/v1/probations/internships')->assertOk()
            ->assertJsonPath('meta.counts', ['all' => 4, 'in_progress' => 2, 'due_soon' => 1, 'overdue' => 1])
            ->assertJsonPath('meta.rules', ['internship_days' => 120, 'internship_alert_days' => 20]);
        // เรียงตามวันสิ้นสุด: เลยกำหนด → ใกล้ครบ → กำลังฝึกงาน (สองคนหลังสิ้นสุดวันเดียวกัน 2027-05-04)
        $ids = array_column($response->json('data'), 'id');
        $this->assertSame([$overdue, $dueSoon], array_slice($ids, 0, 2));
        $this->assertEqualsCanonicalizing([$inProgress, $legacy], array_slice($ids, 2));
        $rows = collect($response->json('data'))->keyBy('id');
        $this->assertSame(['overdue', 9, 0], [$rows[$overdue]['state'], $rows[$overdue]['days_overdue'], $rows[$overdue]['days_left']]);
        $this->assertSame(['due_soon', 19, '2027-02-28'], [$rows[$dueSoon]['state'], $rows[$dueSoon]['days_left'], $rows[$dueSoon]['alert_date']]);
        $this->assertSame(['in_progress', 120, '2027-04-14'], [$rows[$inProgress]['state'], $rows[$inProgress]['total_days'], $rows[$inProgress]['alert_date']]);
        // ผ่านไปกี่วัน/ทั้งหมด แบบทดลองงาน: 2027-01-05 ถึง 2027-03-01 = วันที่ 56 จาก 120 · ครบแล้วไม่เกินจำนวนวันทั้งหมด
        $this->assertSame([56, 20, false], [$rows[$inProgress]['days_elapsed'], $rows[$inProgress]['alert_days'], $rows[$inProgress]['end_date_calculated']]);
        $this->assertSame([120, 120], [$rows[$overdue]['total_days'], $rows[$overdue]['days_elapsed']]);
        // แถวเก่า: ระบบคำนวณวันสิ้นสุดให้ ไม่เป็นช่องว่าง
        $this->assertSame(['2027-05-04', true, 120, 'in_progress'], [$rows[$legacy]['end_date'], $rows[$legacy]['end_date_calculated'], $rows[$legacy]['total_days'], $rows[$legacy]['state']]);

        $this->as('hr')->getJson('/api/v1/probations/internships?status=due_soon')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $dueSoon);
        // ไม่ปนกับพนักงานทดลองงาน และเห็นเฉพาะบริษัทตน
        $this->as('hr')->getJson('/api/v1/probations?status=all')->assertOk()->assertJsonCount(0, 'data');
        $this->as('hrB')->getJson('/api/v1/probations/internships')->assertOk()->assertJsonCount(0, 'data')->assertJsonPath('meta.counts.all', 0);
        foreach (['emp', 'lead', 'intern'] as $key) {
            $this->as($key)->getJson('/api/v1/probations/internships')->assertForbidden();
        }

        // รายชื่อพนักงานบอกว่าเป็นนักศึกษาฝึกงาน ใช้แสดง "นักศึกษาฝึกงาน (Intern)" ใต้ชื่อ
        $list = collect($this->as('hr')->getJson('/api/v1/employees?status=all&per_page=100')->assertOk()->json('data'))->keyBy('id');
        $this->assertTrue($list[$dueSoon]['is_intern']);
        $this->assertFalse($list[$this->employeeId('emp')]['is_intern']);
    }

    public function test_in22_employee_list_puts_interns_last_and_shows_days_left(): void
    {
        // วันนี้ 2027-03-01: ใกล้ครบ (สิ้นสุด 2027-03-20) · แถวเก่าไม่มีวันสิ้นสุด (ระบบคำนวณ 2027-05-04) · เลยกำหนด (2027-02-20)
        $dueSoon = $this->employeeId('intern');
        Employment::where('employee_id', $dueSoon)->update(['internship_start_date' => '2026-11-21', 'internship_end_date' => '2027-03-20']);
        $legacy = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload())->assertCreated()->json('data.id');
        Employment::where('employee_id', $legacy)->update(['internship_start_date' => null, 'internship_end_date' => null]);
        $overdue = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload())->assertCreated()->json('data.id');
        Employment::where('employee_id', $overdue)->update(['internship_start_date' => '2026-10-24', 'internship_end_date' => '2027-02-20']);

        $rows = $this->as('hr')->getJson('/api/v1/employees?status=all&per_page=100')->assertOk()->json('data');
        // นักศึกษาฝึกงานทุกคนอยู่ท้ายสุด (หลังพนักงานทุกคน)
        $flags = array_column($rows, 'is_intern');
        $firstIntern = array_search(true, $flags, true);
        $this->assertNotFalse($firstIntern);
        $this->assertNotContains(false, array_slice($flags, $firstIntern));
        $this->assertSame(3, count(array_slice($flags, $firstIntern)));

        $byId = collect($rows)->keyBy('id');
        $this->assertSame([19, 64, -9], [$byId[$dueSoon]['internship_days_left'], $byId[$legacy]['internship_days_left'], $byId[$overdue]['internship_days_left']]);
        $this->assertSame('2027-05-04', $byId[$legacy]['internship_end_date']);
        $this->assertNull($byId[$this->employeeId('emp')]['internship_days_left']);
    }

    public function test_in23_legacy_intern_type_with_non_intern_account_can_still_be_edited(): void
    {
        // แถวเก่า: ประเภทพนักงาน intern แต่บัญชียังเป็น Employee (เกิดก่อนมีกฎ 21 ธ.ค. 2569) · ประเภทการจ้าง monthly
        $emp = $this->employeeId('emp');
        Employment::where('employee_id', $emp)->update([
            'employee_type' => 'intern', 'employment_type' => 'monthly',
            'internship_start_date' => '2027-01-05', 'internship_end_date' => '2027-05-04',
        ]);

        // ส่งค่าเดิมกลับมา (แก้ช่องอื่น) บันทึกได้ และวันฝึกงานที่เก็บไว้ไม่ถูกล้าง
        $this->as('hr')->putJson("/api/v1/employees/{$emp}", $this->employmentBody(['employee_type' => 'intern', 'employment_type' => 'monthly', 'work_in_time' => '09:00']))
            ->assertOk()
            ->assertJsonPath('data.employment.employee_type', 'intern')
            ->assertJsonPath('data.employment.employment_type', 'monthly')
            // เวลาเข้างานล็อกตามบริษัทตั้งแต่ 22 ธ.ค. 2569 (E12) ค่า 09:00 ที่ส่งมาจึงไม่ถูกใช้
            ->assertJsonPath('data.employment.work_in_time', '09:30');
        // หน้ารายละเอียดแสดงวันฝึกงานตาม role ของบัญชี จึงตรวจค่าที่เก็บในฐานข้อมูลแทน
        $row = Employment::where('employee_id', $emp)->first();
        $this->assertSame(['2027-01-05', '2027-05-04'], [$row->internship_start_date?->format('Y-m-d'), $row->internship_end_date?->format('Y-m-d')]);

        // เปลี่ยนเป็นค่าที่ไม่อยู่ในตัวเลือกของฟอร์มยังได้ 422 ตามเดิม
        $this->as('hr')->putJson("/api/v1/employees/{$emp}", $this->employmentBody(['employee_type' => 'intern', 'employment_type' => 'paid']))
            ->assertStatus(422)->assertJsonValidationErrors(['employment.employment_type']);

        // เปลี่ยนเป็นพนักงานประจำได้ และวันฝึกงานถูกล้าง
        $this->as('hr')->putJson("/api/v1/employees/{$emp}", $this->employmentBody(['employee_type' => 'permanent', 'employment_type' => 'monthly']))
            ->assertOk()
            ->assertJsonPath('data.employment.employee_type', 'permanent');
        $this->assertNull(Employment::where('employee_id', $emp)->first()->internship_end_date);
    }

    public function test_in25_legacy_intern_type_with_employee_account_can_convert_to_intern(): void
    {
        // แถวเก่า: ประเภทพนักงาน intern แต่บัญชีเป็น Employee · หน้ารายละเอียดแสดงปุ่ม "แปลงเป็นนักศึกษาฝึกงาน" (is_intern = false)
        $emp = $this->employeeId('emp');
        Employment::where('employee_id', $emp)->update(['employee_type' => 'intern', 'employment_type' => 'monthly']);
        $this->as('hr')->getJson("/api/v1/employees/{$emp}")->assertOk()->assertJsonPath('data.employment.is_intern', false);

        $this->convert('hr', 'emp', ['to' => 'intern', 'internship_start_date' => '2027-03-01', 'employment_type' => 'paid'])
            ->assertOk()
            ->assertJsonPath('data.employment.is_intern', true)
            ->assertJsonPath('data.employment.employee_type', 'intern')
            ->assertJsonPath('data.employment.employment_type', 'paid')
            ->assertJsonPath('data.employment.internship_end_date', '2027-06-28');
        $this->assertSame(Role::INTERN, $this->users['emp']->fresh()->roleCode());

        // แปลงแล้วเป็น Intern จริง ขอแปลงซ้ำได้ CONVERT_ALREADY_INTERN ตามเดิม
        $this->convert('hr', 'emp', ['to' => 'intern'])->assertStatus(422)->assertJsonPath('code', 'CONVERT_ALREADY_INTERN');
    }

    // ---------- กำหนดวันสิ้นสุดการฝึกงานเอง (ผู้ใช้สั่ง 22 ธ.ค. 2569) ----------

    public function test_in26_create_intern_with_custom_end_date(): void
    {
        // เริ่ม 2027-01-05 เลือกวันสิ้นสุดเอง 2027-03-31 (86 วัน) แทน 120 วันของบริษัท
        $id = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload(['internship_end_mode' => 'custom', 'internship_end_date' => '2027-03-31']))
            ->assertCreated()->json('data.id');
        $this->as('hr')->getJson("/api/v1/employees/{$id}")->assertOk()
            ->assertJsonPath('data.employment.internship_end_mode', 'custom')
            ->assertJsonPath('data.employment.internship_end_date', '2027-03-31')
            ->assertJsonPath('data.employment.internship_duration.label', '3 เดือน');

        // วันสิ้นสุดก่อนวันเริ่ม · วิธีกำหนดไม่ถูกต้อง
        $this->as('hr')->postJson('/api/v1/employees', $this->internPayload(['internship_end_mode' => 'custom', 'internship_end_date' => '2027-01-04']))
            ->assertStatus(422)->assertJsonValidationErrors(['employment.internship_end_date']);
        $this->as('hr')->postJson('/api/v1/employees', $this->internPayload(['internship_end_mode' => 'manual']))
            ->assertStatus(422)->assertJsonValidationErrors(['employment.internship_end_mode']);

        // ไม่ส่งวิธีกำหนด = ตามค่าบริษัทเหมือนเดิม (IN3)
        $auto = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload())->assertCreated()->json('data.id');
        $this->assertSame(Employment::END_AUTO, Employment::where('employee_id', $auto)->first()->internship_end_mode);
    }

    public function test_in27_custom_end_left_blank_means_unknown_everywhere(): void
    {
        // บริษัทยังไม่ตั้งจำนวนวันก็เพิ่มแบบกำหนดเองได้ เพราะไม่ใช้จำนวนวันของบริษัท
        $this->configure($this->companyA, ['internship_days' => null, 'internship_alert_days' => null]);
        $id = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload(['internship_end_mode' => 'custom', 'internship_end_date' => null]))
            ->assertCreated()->json('data.id');
        $this->configure($this->companyA, ['internship_days' => 120, 'internship_alert_days' => 20]);

        $this->as('hr')->getJson("/api/v1/employees/{$id}")->assertOk()
            ->assertJsonPath('data.employment.internship_end_mode', 'custom')
            ->assertJsonPath('data.employment.internship_end_date', null)
            ->assertJsonPath('data.employment.internship_duration', null);

        // รายชื่อพนักงาน: ไม่คำนวณจาก 120 วัน และแสดงว่ายังไม่กำหนดวันสิ้นสุด
        $row = collect($this->as('hr')->getJson('/api/v1/employees?status=all&per_page=100')->assertOk()->json('data'))->firstWhere('id', $id);
        $this->assertTrue($row['internship_end_unknown']);
        $this->assertNull($row['internship_end_date']);
        $this->assertNull($row['internship_days_left']);

        // หน้าทดลองงานแท็บนักศึกษาฝึกงาน: ไม่มีวันสิ้นสุด สถานะกำลังฝึกงาน
        $intern = collect($this->as('hr')->getJson('/api/v1/probations/internships')->assertOk()->json('data'))->firstWhere('id', $id);
        $this->assertSame([null, null, null, true, false, 'in_progress'],
            [$intern['end_date'], $intern['total_days'], $intern['alert_date'], $intern['end_date_unknown'], $intern['end_date_calculated'], $intern['state']]);
    }

    public function test_in28_convert_to_intern_with_custom_end_date(): void
    {
        // บริษัทยังไม่ตั้งจำนวนวัน: แบบตามค่าบริษัทแปลงไม่ได้ (IN13) แต่แบบกำหนดเองแปลงได้
        $this->configure($this->companyA, ['internship_days' => null]);
        $this->convert('hr', 'emp', ['to' => 'intern', 'internship_start_date' => '2027-03-01', 'internship_end_mode' => 'custom', 'internship_end_date' => '2027-02-28'])
            ->assertStatus(422)->assertJsonValidationErrors(['internship_end_date']);
        $this->convert('hr', 'emp', ['to' => 'intern', 'internship_start_date' => '2027-03-01', 'internship_end_mode' => 'custom'])
            ->assertOk()
            ->assertJsonPath('data.employment.internship_end_mode', 'custom')
            ->assertJsonPath('data.employment.internship_start_date', '2027-03-01')
            ->assertJsonPath('data.employment.internship_end_date', null);

        // แปลงกลับ: ล้างวิธีกำหนดเป็นค่าเริ่มต้น
        $this->convert('hr', 'emp', ['to' => 'regular', 'employee_type' => 'permanent'])->assertOk();
        $this->assertSame(Employment::END_AUTO, Employment::where('employee_id', $this->employeeId('emp'))->first()->internship_end_mode);

        $this->configure($this->companyA, ['internship_days' => 120]);
        $this->convert('hr', 'emp', ['to' => 'intern', 'internship_start_date' => '2027-03-01', 'internship_end_mode' => 'custom', 'internship_end_date' => '2027-05-31'])
            ->assertOk()->assertJsonPath('data.employment.internship_end_date', '2027-05-31');
    }

    public function test_in29_unknown_end_never_alerts_but_legacy_blank_end_is_still_calculated(): void
    {
        $id = $this->employeeId('intern');
        // กำหนดเองแต่ยังไม่ทราบ: ไม่แจ้งเตือน และไม่อยู่ใน Dashboard
        Employment::where('employee_id', $id)->update([
            'internship_start_date' => '2026-11-21', 'internship_end_date' => null, 'internship_end_mode' => 'custom', 'internship_alerted_at' => null,
        ]);
        $this->assertCount(0, InternshipAlerts::due(now()));
        $this->assertStringNotContainsString('internship-due', $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()->getContent());

        // แถวเก่า (ตามค่าบริษัท วันสิ้นสุดว่าง): ยังคำนวณ 2026-11-21 + 120 วัน = 2027-03-20 แจ้งเตือน 2027-02-28 (ถึงแล้ว)
        Employment::where('employee_id', $id)->update(['internship_end_mode' => 'auto']);
        $due = InternshipAlerts::due(now());
        $this->assertCount(1, $due);
        $this->assertSame('2027-03-20', $due->first()->internship_end_date->format('Y-m-d'));
    }

    public function test_in30_edit_internship_end_later_from_the_detail_page(): void
    {
        $id = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload(['internship_end_mode' => 'custom']))->assertCreated()->json('data.id');
        Employment::where('employee_id', $id)->update(['internship_alerted_at' => now()]);

        // ทราบวันแล้ว: เลือก 2027-04-30 · แจ้งเตือนใหม่ตามวันใหม่
        $this->as('hr')->putJson("/api/v1/employees/{$id}", $this->employmentBody(['employment_type' => 'unpaid', 'internship_end_mode' => 'custom', 'internship_end_date' => '2027-04-30']))
            ->assertOk()->assertJsonPath('data.employment.internship_end_date', '2027-04-30');
        $this->assertNull(Employment::where('employee_id', $id)->first()->internship_alerted_at);

        // แก้ช่องอื่นโดยไม่ส่งวิธีกำหนด: คงวันสิ้นสุดที่เลือกไว้ แม้แก้วันเริ่มงาน
        $this->as('hr')->putJson("/api/v1/employees/{$id}", $this->employmentBody(['employment_type' => 'paid', 'start_date' => '2027-01-11']))
            ->assertOk()
            ->assertJsonPath('data.employment.internship_start_date', '2027-01-11')
            ->assertJsonPath('data.employment.internship_end_date', '2027-04-30')
            ->assertJsonPath('data.employment.internship_end_mode', 'custom');

        // กลับไปใช้ค่าบริษัท: คำนวณจากวันเริ่มฝึกงาน 2027-01-11 + 120 วัน = 2027-05-10
        $this->as('hr')->putJson("/api/v1/employees/{$id}", $this->employmentBody(['employment_type' => 'unpaid', 'start_date' => '2027-01-11', 'internship_end_mode' => 'auto', 'internship_end_date' => '2027-04-30']))
            ->assertOk()
            ->assertJsonPath('data.employment.internship_end_mode', 'auto')
            ->assertJsonPath('data.employment.internship_end_date', '2027-05-10');

        // ล้างกลับเป็นยังไม่ทราบได้
        $this->as('hr')->putJson("/api/v1/employees/{$id}", $this->employmentBody(['employment_type' => 'unpaid', 'start_date' => '2027-01-11', 'internship_end_mode' => 'custom', 'internship_end_date' => null]))
            ->assertOk()->assertJsonPath('data.employment.internship_end_date', null);
    }

    // ---------- อิงเวลาทดลองงาน และแก้ช่วงฝึกงานรายคนที่หน้าทดลองงาน (ผู้ใช้สั่ง 22 ธ.ค. 2569) ----------

    public function test_in31_converting_a_probationary_employee_counts_from_the_probation_start(): void
    {
        $id = $this->employeeId('emp');
        $this->assignOrg('emp', ['start_date' => '2026-01-05']);
        Employment::where('employee_id', $id)->update(['employee_type' => 'probationary']);
        $employee = Employee::with('currentPeriod')->findOrFail($id);
        ProbationManager::startFor($employee, $employee->currentPeriod, null);

        // หน้ารายละเอียดส่งวันเริ่มทดลองงานให้ dialog ใช้เป็นค่าเริ่มต้น · พนักงานประจำไม่มี
        $this->as('hr')->getJson("/api/v1/employees/{$id}")->assertOk()->assertJsonPath('data.employment.probation_start_date', '2026-01-05');
        $this->as('hr')->getJson('/api/v1/employees/'.$this->employeeId('lead'))->assertOk()->assertJsonPath('data.employment.probation_start_date', null);

        // ไม่ส่งวันเริ่ม: นับจากวันเริ่มทดลองงาน 2026-01-05 + 120 วัน = 2026-05-04 (ไม่ใช่วันที่แปลง 2027-03-01)
        $this->convert('hr', 'emp', ['to' => 'intern'])->assertOk()
            ->assertJsonPath('data.employment.internship_start_date', '2026-01-05')
            ->assertJsonPath('data.employment.internship_end_date', '2026-05-04');

        // พนักงานที่ไม่ได้ทดลองงาน: ใช้วันเริ่มงานเดิม (ผู้ใช้สั่ง 24 ธ.ค. 2569 · IN39)
        $this->setLead(null);
        $this->assignOrg('lead', ['start_date' => '2027-02-01']);
        $this->users['lead']->role()->associate(Role::where('code', Role::EMPLOYEE)->firstOrFail())->save();
        $this->convert('hr', 'lead', ['to' => 'intern'])->assertOk()->assertJsonPath('data.employment.internship_start_date', '2027-02-01');
    }

    // ---------- วันเริ่มฝึกงานเป็นวันเดียวกับวันเริ่มงานเสมอ (ผู้ใช้สั่ง 24 ธ.ค. 2569) ----------

    /** @return array{0: ?string, 1: ?string, 2: ?string} วันเริ่มงาน · วันเริ่มของรอบการจ้าง · วันเริ่มฝึกงาน */
    private function startDates(int $id): array
    {
        $employee = Employee::with(['org', 'currentPeriod', 'employment'])->findOrFail($id);

        return [
            $employee->org->start_date?->format('Y-m-d'),
            $employee->currentPeriod?->start_date?->format('Y-m-d'),
            $employee->employment->internship_start_date?->format('Y-m-d'),
        ];
    }

    public function test_in39_work_start_and_internship_start_are_always_the_same_date(): void
    {
        $id = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload(['start_date' => '2026-08-03']))->assertCreated()->json('data.id');
        // กรณีที่ผู้ใช้แจ้ง: วันเริ่มงาน 03/08/2569 แต่วันเริ่มฝึกงานเป็นวันที่แปลง 22/12/2569 กำหนดวันสิ้นสุดเอง 03/03/2570
        $mismatch = ['internship_start_date' => '2026-12-22', 'internship_end_date' => '2027-03-03', 'internship_end_mode' => 'custom'];
        Employment::where('employee_id', $id)->update($mismatch);

        // กดบันทึกโดยไม่ได้แก้วันเริ่มงาน: วันเริ่มฝึกงานตามวันเริ่มงาน
        $this->as('hr')->putJson("/api/v1/employees/{$id}", $this->employmentBody(['employment_type' => 'paid', 'start_date' => '2026-08-03']))
            ->assertOk()
            ->assertJsonPath('data.employment.internship_start_date', '2026-08-03')
            ->assertJsonPath('data.employment.internship_end_date', '2027-03-03')
            ->assertJsonPath('data.employment.internship_duration.label', '7 เดือน');

        // แก้ที่หน้าทดลองงาน: วันเริ่มงานและรอบการจ้างเปลี่ยนตาม พร้อมประวัติระบบ
        $this->editInternship('hr', $id, ['internship_start_date' => '2026-09-01', 'internship_end_mode' => 'custom', 'internship_end_date' => '2027-03-03'])->assertOk();
        $this->assertSame(['2026-09-01', '2026-09-01', '2026-09-01'], $this->startDates($id));
        $log = AuditLog::where('target_table', 'EMPLOYEE')->where('target_id', $id)->latest('id')->firstOrFail();
        $this->assertSame(['2026-08-03', '2026-09-01'], [$log->old_values['start_date'], $log->new_values['start_date']]);

        // วันเริ่มฝึกงานเท่าเดิมแต่วันเริ่มงานไม่ตรง: บันทึกแล้วต้องปรับให้ตรง
        EmployeeOrg::where('employee_id', $id)->update(['start_date' => '2026-08-03']);
        $this->editInternship('hr', $id, ['internship_start_date' => '2026-09-01', 'internship_end_mode' => 'custom', 'internship_end_date' => '2027-03-03'])->assertOk();
        $this->assertSame(['2026-09-01', '2026-09-01', '2026-09-01'], $this->startDates($id));

        // แปลงกลับแล้วแปลงใหม่โดยเลือกวันอื่น: ตรงกันทั้งสามที่
        $this->as('hr')->postJson("/api/v1/employees/{$id}/convert-type", ['to' => 'regular', 'employee_type' => 'permanent'])->assertOk();
        $this->as('hr')->postJson("/api/v1/employees/{$id}/convert-type", ['to' => 'intern', 'internship_start_date' => '2026-12-22'])->assertOk()
            ->assertJsonPath('data.employment.start_date', '2026-12-22');
        $this->assertSame(['2026-12-22', '2026-12-22', '2026-12-22'], $this->startDates($id));

        // เคยลาออกและรับกลับ: วันเริ่มฝึกงานต้องหลังวันสิ้นสุดการจ้างรอบก่อน และข้อมูลเดิมไม่เปลี่ยน
        EmploymentPeriod::create(['employee_id' => $id, 'company_id' => $this->companyA->id, 'start_date' => '2025-01-06', 'end_date' => '2026-06-30', 'end_reason' => 'resigned']);
        $this->editInternship('hr', $id, ['internship_start_date' => '2026-06-30'])->assertStatus(422)->assertJsonValidationErrors(['internship_start_date']);
        $this->assertSame(['2026-12-22', '2026-12-22', '2026-12-22'], $this->startDates($id));
    }

    public function test_in39_migration_aligns_existing_interns_with_their_work_start(): void
    {
        $migration = require database_path('migrations/2026_12_24_150000_align_intern_start_dates.php');
        $make = function (array $employment): int {
            $id = $this->as('hr')->postJson('/api/v1/employees', $this->internPayload(['start_date' => '2026-08-03']))->assertCreated()->json('data.id');
            Employment::where('employee_id', $id)->update($employment + ['internship_start_date' => '2026-12-22', 'internship_alerted_at' => '2026-12-22 08:05:00']);

            return $id;
        };
        $custom = $make(['internship_end_date' => '2027-03-03', 'internship_end_mode' => 'custom']);
        $auto = $make(['internship_end_date' => '2027-04-20', 'internship_end_mode' => 'auto']);
        $unknown = $make(['internship_end_date' => null, 'internship_end_mode' => 'custom']);
        $conflict = $make(['internship_end_date' => '2026-08-02', 'internship_end_mode' => 'custom']);
        $row = function (int $id): array {
            $e = Employment::where('employee_id', $id)->firstOrFail();

            return [$e->internship_start_date->format('Y-m-d'), $e->internship_end_date?->format('Y-m-d'), $e->internship_alerted_at !== null];
        };
        $logs = fn () => AuditLog::where('target_table', 'EMPLOYEE')->where('reason', 'like', 'ปรับวันเริ่มฝึกงานให้ตรงกับวันเริ่มงาน%')->count();

        $migration->up();

        $this->assertSame(['2026-08-03', '2027-03-03', true], $row($custom)); // วันสิ้นสุดคงเดิม ไม่แจ้งเตือนซ้ำ
        $this->assertSame(['2026-08-03', '2026-11-30', false], $row($auto)); // 120 วันจากวันเริ่มงาน แจ้งเตือนใหม่ได้
        $this->assertSame(['2026-08-03', null, true], $row($unknown));
        $this->assertSame(['2026-12-22', '2026-08-02', true], $row($conflict)); // วันสิ้นสุดก่อนวันเริ่มงาน: ข้าม
        $this->assertSame(3, $logs());
        $this->as('hr')->getJson("/api/v1/employees/{$custom}")->assertOk()->assertJsonPath('data.employment.internship_duration.label', '7 เดือน');

        $migration->up(); // รันซ้ำไม่มีผล
        $this->assertSame(3, $logs());
    }

    private function editInternship(string $actor, int $id, array $body)
    {
        return $this->as($actor)->putJson("/api/v1/probations/internships/{$id}", array_merge(['internship_end_mode' => 'auto'], $body));
    }

    public function test_in32_edit_internship_period_per_person_from_the_probation_page(): void
    {
        $id = $this->employeeId('intern');
        $this->assignOrg('intern', ['start_date' => '2027-01-04']);

        // ตามค่าบริษัท: เริ่ม 2027-01-05 + 120 วัน = 2027-05-04
        $this->editInternship('hr', $id, ['internship_start_date' => '2027-01-05'])->assertOk()
            ->assertJsonPath('data.start_date', '2027-01-05')
            ->assertJsonPath('data.end_date', '2027-05-04')
            ->assertJsonPath('data.end_mode', 'auto');

        // กำหนดเอง 2027-03-31 แจ้งเตือนก่อน 7 วัน · แจ้งเตือนไปแล้วถูกล้างเพื่อแจ้งใหม่ · หน้ารายละเอียดเห็นค่าเดียวกัน
        Employment::where('employee_id', $id)->update(['internship_alerted_at' => now()]);
        $this->editInternship('hr', $id, ['internship_start_date' => '2027-01-05', 'internship_end_mode' => 'custom', 'internship_end_date' => '2027-03-31', 'internship_alert_days' => 7])
            ->assertOk()
            ->assertJsonPath('data.end_date', '2027-03-31')
            ->assertJsonPath('data.custom_end_date', '2027-03-31')
            ->assertJsonPath('data.alert_date', '2027-03-24')
            ->assertJsonPath('data.custom_alert_days', 7)
            ->assertJsonPath('data.company_alert_days', 20)
            ->assertJsonPath('data.company_internship_days', 120);
        $this->assertNull(Employment::where('employee_id', $id)->first()->internship_alerted_at);
        $this->as('hr')->getJson("/api/v1/employees/{$id}")->assertOk()
            ->assertJsonPath('data.employment.internship_end_mode', 'custom')
            ->assertJsonPath('data.employment.internship_end_date', '2027-03-31');
        $this->assertTrue(AuditLog::where('target_table', 'EMPLOYEE')->where('target_id', $id)->where('reason', 'like', 'แก้ช่วงฝึกงานจากหน้าทดลองงาน%')->exists());

        // ยังไม่ทราบวันสิ้นสุด
        $this->editInternship('hr', $id, ['internship_start_date' => '2027-01-05', 'internship_end_mode' => 'custom', 'internship_end_date' => null])
            ->assertOk()->assertJsonPath('data.end_date', null)->assertJsonPath('data.end_date_unknown', true);

        // ตรวจค่า: วันสิ้นสุดก่อนวันเริ่ม · จำนวนวันแจ้งเตือนเกิน (วันเริ่มก่อนวันเริ่มงานทำได้แล้ว ดู IN36)
        $this->editInternship('hr', $id, ['internship_start_date' => '2027-01-05', 'internship_end_mode' => 'custom', 'internship_end_date' => '2027-01-04'])
            ->assertStatus(422)->assertJsonValidationErrors(['internship_end_date']);
        $this->editInternship('hr', $id, ['internship_start_date' => '2027-01-05', 'internship_alert_days' => 400])->assertStatus(422)->assertJsonValidationErrors(['internship_alert_days']);

        // บริษัทยังไม่ตั้งจำนวนวัน: แบบตามค่าบริษัทไม่ได้
        $this->configure($this->companyA, ['internship_days' => null]);
        $this->editInternship('hr', $id, ['internship_start_date' => '2027-01-05'])->assertStatus(409)->assertJsonPath('code', 'INTERNSHIP_RULES_MISSING');
        $this->configure($this->companyA, ['internship_days' => 120]);

        // สิทธิ์: Lead, Employee, Intern 403 · HR บริษัทอื่น 404 · ไม่ใช่นักศึกษาฝึกงาน 422
        foreach (['lead', 'emp', 'intern'] as $key) {
            $this->editInternship($key, $id, ['internship_start_date' => '2027-01-05'])->assertForbidden();
        }
        $this->editInternship('hrB', $id, ['internship_start_date' => '2027-01-05'])->assertNotFound();
        $this->editInternship('hr', $this->employeeId('emp'), ['internship_start_date' => '2027-01-05'])->assertStatus(422)->assertJsonPath('code', 'NOT_INTERN');
    }

    public function test_in40_edit_pay_type_from_the_internship_dialog(): void
    {
        $id = $this->employeeId('intern');
        $body = ['internship_start_date' => '2027-01-05'];
        $stored = fn () => Employment::where('employee_id', $id)->firstOrFail();
        $this->editInternship('hr', $id, $body)->assertOk()->assertJsonPath('data.employment_type', 'unpaid');

        // แก้เฉพาะค่าจ้าง: บันทึกค่า มีประวัติระบบ และไม่แจ้งเตือนครบกำหนดซ้ำ
        Employment::where('employee_id', $id)->update(['internship_alerted_at' => now()]);
        $this->editInternship('hr', $id, $body + ['employment_type' => 'paid'])->assertOk()
            ->assertJsonPath('data.employment_type', 'paid')
            ->assertJsonPath('data.employment_type_label', 'ได้รับค่าจ้าง');
        $this->assertSame('paid', $stored()->employment_type);
        $this->assertNotNull($stored()->internship_alerted_at);
        $log = AuditLog::where('target_table', 'EMPLOYEE')->where('target_id', $id)->latest('id')->firstOrFail();
        $this->assertSame(['unpaid', 'paid'], [$log->old_values['employment_type'], $log->new_values['employment_type']]);

        // ไม่ส่ง = คงค่าเดิม · ค่าของพนักงานทั่วไปใช้ไม่ได้ · Lead แก้ไม่ได้
        $this->editInternship('hr', $id, $body)->assertOk()->assertJsonPath('data.employment_type', 'paid');
        $this->editInternship('hr', $id, $body + ['employment_type' => 'monthly'])->assertStatus(422)->assertJsonValidationErrors(['employment_type']);
        $this->editInternship('lead', $id, $body + ['employment_type' => 'unpaid'])->assertForbidden();
        $this->assertSame('paid', $stored()->employment_type);
    }

    public function test_in34_list_shows_actual_duration_and_detail_shows_days_left(): void
    {
        $id = $this->employeeId('intern');
        $listRow = fn () => collect($this->as('hr')->getJson('/api/v1/employees?status=all&per_page=100')->assertOk()->json('data'))->firstWhere('id', $id);

        // 2027-01-05 ถึง 2027-03-31 = 2 เดือน 27 วัน เศษตั้งแต่ 10 วันปัดเป็นอีก 1 เดือน (ผู้ใช้สั่ง 23 ธ.ค. 2569) · หน้ารายละเอียดเหลือ 30 วัน (วันนี้ 2027-03-01)
        Employment::where('employee_id', $id)->update(['internship_start_date' => '2027-01-05', 'internship_end_date' => '2027-03-31', 'internship_end_mode' => 'custom']);
        $this->assertSame('3 เดือน', $listRow()['internship_duration']['label']);
        // ขอบเขตการปัด: เศษ 10 วันปัดขึ้น · 9 วันไม่นับ · ไม่ถึง 1 เดือนแสดงจำนวนวันจริง
        foreach (['2027-03-14' => '3 เดือน', '2027-03-13' => '2 เดือน', '2027-01-24' => '20 วัน'] as $end => $label) {
            Employment::where('employee_id', $id)->update(['internship_end_date' => $end]);
            $this->assertSame($label, $listRow()['internship_duration']['label']);
        }
        Employment::where('employee_id', $id)->update(['internship_end_date' => '2027-03-31']);
        $this->as('hr')->getJson("/api/v1/employees/{$id}")->assertOk()->assertJsonPath('data.employment.internship_days_left', 30);

        // 120 วันพอดี 2027-01-05 ถึง 2027-05-04 = 4 เดือน ไม่มีเศษ · เลยกำหนดแล้วติดลบ
        Employment::where('employee_id', $id)->update(['internship_end_date' => '2027-05-04']);
        $this->assertSame('4 เดือน', $listRow()['internship_duration']['label']);
        Employment::where('employee_id', $id)->update(['internship_start_date' => '2026-11-01', 'internship_end_date' => '2027-02-25']);
        $this->as('hr')->getJson("/api/v1/employees/{$id}")->assertOk()->assertJsonPath('data.employment.internship_days_left', -4);

        // ยังไม่ทราบวันสิ้นสุด: ไม่มีระยะเวลา · พนักงานทั่วไป: null
        Employment::where('employee_id', $id)->update(['internship_end_date' => null]);
        $this->assertNull($listRow()['internship_duration']);
        $this->as('hr')->getJson('/api/v1/employees/'.$this->employeeId('emp'))->assertOk()->assertJsonPath('data.employment.internship_days_left', null);
    }

    public function test_in35_migration_creates_intern_leave_type_only_where_missing_and_settings_can_toggle_it(): void
    {
        $migration = require database_path('migrations/2026_12_22_140000_add_intern_only_unpaid_leave_type.php');
        $internOnly = fn () => LeaveType::where('intern_only', true)->orderBy('id')->pluck('name')->all();

        // ฐานข้อมูลใหม่ (ไม่มีประเภทลา): ไม่สร้าง ให้ seeder สร้าง
        LeaveType::query()->delete();
        $migration->up();
        $this->assertSame(0, LeaveType::count());

        // มีประเภทลาแต่ไม่มีของนักศึกษาฝึกงาน (โปรดักชัน): สร้าง "ลาไม่รับค่าจ้าง" · รันซ้ำไม่สร้างเพิ่ม
        LeaveType::create(['name' => 'ลากิจ', 'default_days' => 3, 'max_days' => null, 'team_overlap_ok' => false]);
        $migration->up();
        $migration->up();
        $this->assertSame(['ลาไม่รับค่าจ้าง'], $internOnly());
        $created = LeaveType::where('name', 'ลาไม่รับค่าจ้าง')->sole();
        $this->assertSame([0.0, null, true], [(float) $created->default_days, $created->max_days, (bool) $created->team_overlap_ok]);

        // ชื่อ "ลาไม่รับค่าจ้าง" เป็นของพนักงานทั่วไปแล้ว: ไม่แก้แถวเดิม สร้างชื่อใหม่แทน
        $created->update(['intern_only' => false]);
        $migration->up();
        $this->assertSame(['ลาไม่รับค่าจ้าง (นักศึกษาฝึกงาน)'], $internOnly());
        $this->assertFalse((bool) $created->fresh()->intern_only);
        $this->assertSame(['ลาไม่รับค่าจ้าง (นักศึกษาฝึกงาน)'], array_column($this->as('intern')->getJson('/api/v1/leave-types')->assertOk()->json('data'), 'name'));

        // หน้าตั้งค่า: Super admin เปิด / ปิด intern_only ได้ (body เหมือนที่หน้าตั้งค่าประเภทการลาส่ง)
        $body = ['name' => 'ลาไม่รับค่าจ้าง', 'default_days' => 0, 'max_days' => null, 'cert_required_days' => null, 'team_overlap_ok' => true, 'probation_exempt' => false, 'counts_holidays' => false];
        $this->as('sa')->putJson("/api/v1/leave-types/{$created->id}", $body + ['intern_only' => true])
            ->assertOk()->assertJsonPath('data.intern_only', true);
        $this->as('sa')->putJson("/api/v1/leave-types/{$created->id}", $body + ['intern_only' => false])
            ->assertOk()->assertJsonPath('data.intern_only', false);
    }

    public function test_in36_internship_may_start_before_the_original_start_date(): void
    {
        // ผู้ใช้ยกเลิกเงื่อนไข "วันเริ่มฝึกงานต้องไม่ก่อนวันเริ่มงานเดิม" (22 ธ.ค. 2569)
        // แปลงประเภท: เริ่มงาน 2026-01-05 แปลงโดยให้ฝึกงานเริ่ม 2025-12-31 + 120 วัน = 2026-04-29
        $this->assignOrg('emp', ['start_date' => '2026-01-05']);
        $this->convert('hr', 'emp', ['to' => 'intern', 'internship_start_date' => '2025-12-31'])->assertOk()
            ->assertJsonPath('data.employment.internship_start_date', '2025-12-31')
            ->assertJsonPath('data.employment.internship_end_date', '2026-04-29');

        // แก้รายคนในหน้าทดลองงาน: เริ่มงาน 2027-01-04 ตั้งวันเริ่มฝึกงาน 2027-01-03 ได้
        $id = $this->employeeId('intern');
        $this->assignOrg('intern', ['start_date' => '2027-01-04']);
        $this->editInternship('hr', $id, ['internship_start_date' => '2027-01-03'])->assertOk()
            ->assertJsonPath('data.start_date', '2027-01-03')
            ->assertJsonPath('data.end_date', '2027-05-02');
    }

    public function test_in37_pending_leave_does_not_block_conversion_and_keeps_its_approval_route(): void
    {
        // พนักงานมีใบลารออนุมัติ (Super admin ขั้นเดียว) → แปลงเป็นนักศึกษาฝึกงานได้ · ใบลาเดิมยังให้ Super admin อนุมัติได้
        $regular = $this->as('emp')->postJson('/api/v1/leaves', [
            'leave_type_id' => $this->personalType, 'period' => 'full', 'start_date' => '2027-03-02', 'end_date' => '2027-03-02', 'reason' => 'ธุระ',
        ])->assertCreated()->json('data.id');
        $this->convert('hr', 'emp', ['to' => 'intern'])->assertOk();
        $this->assertSame(Role::INTERN, $this->users['emp']->fresh()->roleCode());
        $this->assertNull(LeaveRequest::find($regular)->approval_step);
        $this->as('sa')->postJson("/api/v1/approvals/leave/{$regular}/approve")->assertOk()->assertJsonPath('data.status', 'approved');

        // นักศึกษาฝึกงานมีใบลารออนุมัติ (ขั้น Lead) → แปลงกลับเป็นพนักงานประจำได้ · ใบลายังอยู่ขั้น Lead และอนุมัติต่อได้ 2 ขั้น
        $intern = $this->internLeave();
        $this->convert('hr', 'intern', ['to' => 'regular', 'employee_type' => 'permanent'])->assertOk();
        $this->assertSame(Role::EMPLOYEE, $this->users['intern']->fresh()->roleCode());
        $this->assertSame(LeaveRequest::STEP_LEAD, LeaveRequest::find($intern)->approval_step);
        $this->as('lead')->postJson("/api/v1/approvals/intern-leaves/{$intern}/approve")->assertOk();
        $this->as('hr')->postJson("/api/v1/approvals/intern-leaves/{$intern}/approve")->assertOk()->assertJsonPath('data.status', 'approved');
    }

    public function test_ek1_summary_cards_count_current_interns_and_filter_the_list(): void
    {
        $summary = $this->as('hr')->getJson('/api/v1/employees')->assertOk()->json('meta.summary');
        $this->assertSame(1, $summary['intern_count']);

        // กดการ์ด = status ของการ์ดนั้น · จำนวนแถวตรงกับตัวเลขบนการ์ดทุกใบ
        foreach (['active', 'probation', 'intern', 'foreign', 'pending_verification'] as $card) {
            $key = $card === 'active' ? 'active_count' : "{$card}_count";
            $this->as('hr')->getJson("/api/v1/employees?status={$card}")->assertOk()->assertJsonPath('meta.total', $summary[$key]);
        }
        $this->as('hr')->getJson('/api/v1/employees?status=intern')
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $this->employeeId('intern'));

        // แปลงพนักงานเป็นนักศึกษาฝึกงาน: การ์ดเพิ่มเป็น 2 · แปลงกลับ: เหลือ 1 · ค่าที่ไม่รู้จักได้ 422
        $this->convert('hr', 'emp', ['to' => 'intern'])->assertOk();
        $this->as('hr')->getJson('/api/v1/employees')->assertJsonPath('meta.summary.intern_count', 2);
        $this->as('hr')->getJson('/api/v1/employees?status=intern')->assertJsonPath('meta.total', 2);
        $this->convert('hr', 'emp', ['to' => 'regular', 'employee_type' => 'permanent'])->assertOk();
        $this->as('hr')->getJson('/api/v1/employees?status=intern')->assertJsonPath('meta.total', 1);
        $this->as('hr')->getJson('/api/v1/employees?status=unknown')->assertStatus(422);
    }

    public function test_in33_per_person_alert_days_override_the_company_value(): void
    {
        $id = $this->employeeId('intern');
        // ครบ 2027-03-20 · บริษัทแจ้งเตือนก่อน 20 วัน = 2027-02-28 (ถึงแล้ววันนี้ 2027-03-01)
        Employment::where('employee_id', $id)->update(['internship_start_date' => '2026-11-21', 'internship_end_date' => '2027-03-20']);
        $this->assertCount(1, InternshipAlerts::due(now()));

        // รายคนแจ้งเตือนก่อน 5 วัน = 2027-03-15 ยังไม่ถึง · ไม่อยู่ใน Dashboard
        Employment::where('employee_id', $id)->update(['internship_alert_days' => 5]);
        $this->assertCount(0, InternshipAlerts::due(now()));
        $this->assertStringNotContainsString('internship-due', $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()->getContent());
        $row = collect($this->as('hr')->getJson('/api/v1/probations/internships')->assertOk()->json('data'))->firstWhere('id', $id);
        $this->assertSame(['2027-03-15', 5, 'in_progress'], [$row['alert_date'], $row['alert_days'], $row['state']]);

        $this->travelTo(Carbon::parse('2027-03-15 08:00:00', 'Asia/Bangkok'));
        $this->assertCount(1, InternshipAlerts::due(now()));
    }

    public function test_in24_attendance_list_and_dashboard_flag_interns(): void
    {
        $intern = $this->employeeId('intern');
        $emp = $this->employeeId('emp');
        foreach ([$intern, $emp] as $id) {
            Attendance::forceCreate(['employee_id' => $id, 'work_date' => now('Asia/Bangkok')->toDateString(), 'check_in' => now(), 'status' => Attendance::ON_TIME]);
        }

        // หน้าลงเวลาพนักงาน: employee.is_intern ใช้แสดงคำว่า "นักศึกษาฝึกงาน" กำกับชื่อ
        $rows = collect($this->as('hr')->getJson('/api/v1/attendances?per_page=100')->assertOk()->json('data'))->keyBy('employee.id');
        $this->assertTrue($rows[$intern]['employee']['is_intern']);
        $this->assertFalse($rows[$emp]['employee']['is_intern']);

        // หน้าลงเวลาพนักงานไม่แบ่งหน้า: all=1 ได้ทุกแถวในหน้าเดียว (per_page=1 ยังแบ่งหน้าตามเดิม)
        $this->as('hr')->getJson('/api/v1/attendances?per_page=1')->assertOk()->assertJsonCount(1, 'data');
        $this->as('hr')->getJson('/api/v1/attendances?all=1')->assertOk()->assertJsonCount(2, 'data')->assertJsonPath('meta.last_page', 1);

        // Dashboard: ทุกรายการรายคนมี is_intern (orgFields) เช่น สถานะวันนี้
        $json = $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()->json();
        $today = collect(data_get($json, 'data.today_status.employees') ?? data_get($json, 'today_status.employees'))->keyBy('id');
        $this->assertTrue($today[$intern]['is_intern']);
        $this->assertFalse($today[$emp]['is_intern']);
    }

    public function test_eg1_dashboard_employee_group_filters_kpi_lists_and_workforce(): void
    {
        $intern = $this->employeeId('intern');
        $emp = $this->employeeId('emp');
        foreach ([$intern, $emp] as $id) {
            Attendance::forceCreate(['employee_id' => $id, 'work_date' => '2027-03-01', 'check_in' => '2027-03-01 09:10:00', 'status' => Attendance::ON_TIME]);
        }
        $get = fn (string $group) => $this->as('hr')->getJson('/api/v1/dashboard/admin'.($group === '' ? '' : "?employee_group={$group}"))->assertOk()->json('data');
        $ids = fn (array $data) => collect($data['today_status']['employees'])->pluck('id')->all();

        // ไม่ส่ง = all: ทุกคนในบริษัท (sa, admin, hr, lead, emp, intern)
        $all = $get('');
        $this->assertSame('all', $all['scope']['employee_group']);
        $this->assertContains($intern, $ids($all));
        $this->assertContains($emp, $ids($all));

        // intern: เฉพาะนักศึกษาฝึกงาน ทั้ง KPI รายชื่อ อันดับ และภาพรวมบุคลากร
        $interns = $get('intern');
        $this->assertSame([$intern], $ids($interns));
        $this->assertSame(1, $interns['today_status']['kpi']['total']);
        $this->assertSame(1, $interns['workforce']['active']);
        $this->assertCount(1, $interns['attendance_ranking']['day']['early']);
        $this->assertCount(2, $all['attendance_ranking']['day']['early']);

        // permanent: ทุกคนที่ไม่ใช่นักศึกษาฝึกงาน
        $permanent = $get('permanent');
        $this->assertNotContains($intern, $ids($permanent));
        $this->assertContains($emp, $ids($permanent));
        $this->assertSame($all['today_status']['kpi']['total'] - 1, $permanent['today_status']['kpi']['total']);
        $this->assertSame($all['workforce']['active'] - 1, $permanent['workforce']['active']);

        $this->as('hr')->getJson('/api/v1/dashboard/admin?employee_group=contract')->assertStatus(422)->assertJsonValidationErrors(['employee_group']);
    }

    public function test_eg2_dashboard_intern_group_includes_legacy_intern_type_with_other_role(): void
    {
        // แถวเก่าแบบ YES827: ประเภทพนักงาน intern แต่บัญชีเป็น Lead ยังมีป้ายนักศึกษาฝึกงาน จึงอยู่กลุ่ม intern ด้วย
        Employment::where('employee_id', $this->employeeId('lead'))->update(['employee_type' => Employment::INTERN]);
        $ids = collect($this->as('hr')->getJson('/api/v1/dashboard/admin?employee_group=intern')->assertOk()->json('data.today_status.employees'))->pluck('id')->sort()->values()->all();
        $expected = [$this->employeeId('intern'), $this->employeeId('lead')];
        sort($expected);
        $this->assertSame($expected, $ids);
    }

    public function test_in21_intern_type_with_employee_role_still_creates_an_intern_account(): void
    {
        // หน้าจอรุ่นเก่าส่ง employee_type = intern มากับ role_code = EMP (ช่อง role มีแค่ Employee / Lead) ต้องไม่ได้ Intern ที่บัญชีเป็น Employee
        $body = $this->payload(null, ['employment' => ['employee_type' => 'intern', 'role_code' => 'EMP', 'employment_type' => 'paid']]);
        $id = $this->as('hr')->postJson('/api/v1/employees', $body)->assertCreated()->json('data.id');

        $employee = Employee::with(['user', 'employment'])->findOrFail($id);
        $this->assertSame(Role::INTERN, $employee->user->roleCode());
        $this->assertSame(['intern', 'paid'], [$employee->employment->employee_type, $employee->employment->employment_type]);
        $this->assertSame('2027-05-03', $employee->employment->internship_end_date->format('Y-m-d')); // 2027-01-04 + 120 วัน
        $this->assertFalse(Probation::where('employee_id', $id)->exists());
    }

    public function test_in20_checkin_open_time_is_optional_and_calculated_from_work_start(): void
    {
        $rules = [
            'work_start' => '09:30', 'late_threshold' => '09:40', 'half_day_split' => '12:30', 'work_end' => '18:30',
            'late_count_limit' => 3, 'reminder_minutes' => 10, 'approval_deadline_days' => 3, 'pre_probation_days' => 15, 'pre_probation_alert_days' => 5,
            'probation_days' => 119, 'probation_alert_days' => 20, 'leave_hours_per_day' => 8, 'upcoming_alert_days' => 7,
        ];
        $url = '/api/v1/system-settings/'.$this->companyA->id;

        // ไม่ส่งเวลาเปิดรับ check in: เข้างาน 09:30 → 08:30 · เปลี่ยนเวลาเข้างานแล้วคำนวณใหม่ตาม
        $this->as('sa')->putJson($url, $rules)->assertOk()->assertJsonPath('data.checkin_open_time', '08:30');
        $this->as('sa')->putJson($url, ['work_start' => '10:00', 'late_threshold' => '10:10'] + $rules)->assertOk()
            ->assertJsonPath('data.checkin_open_time', '09:00');
        // ส่งมาเองยังใช้ค่าที่ส่ง (ลูกค้า API เดิม) และต้องก่อนเวลาเข้างาน
        $this->as('sa')->putJson($url, ['work_start' => '10:00', 'late_threshold' => '10:10', 'checkin_open_time' => '09:15'] + $rules)->assertOk()
            ->assertJsonPath('data.checkin_open_time', '09:15');
        $this->as('sa')->putJson($url, ['work_start' => '10:00', 'late_threshold' => '10:10', 'checkin_open_time' => '10:00'] + $rules)
            ->assertStatus(422)->assertJsonValidationErrors(['checkin_open_time']);
        // เข้างานก่อน 01:00 คำนวณได้ 00:00
        $this->as('sa')->putJson($url, ['work_start' => '00:30', 'late_threshold' => '00:40'] + $rules)->assertOk()
            ->assertJsonPath('data.checkin_open_time', '00:00');
    }
}
