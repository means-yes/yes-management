<?php

namespace Tests\Feature\Approvals;

use App\Models\ApprovalFlow;
use App\Models\Asset;
use App\Models\AssetRequest;
use App\Models\Attendance;
use App\Models\AuditLog;
use App\Models\EarlyLeaveRequest;
use App\Models\Employee;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\LeaveQuota;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\NotificationLog;
use App\Models\ResignationRequest;
use App\Models\Team;
use App\Models\User;
use Database\Seeders\SettingsSeeder;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Feature\Employees\EmployeeTestCase;

/** ลำดับขั้นอนุมัติที่ Super admin กำหนดเอง (ผู้ใช้สั่ง 25 ธ.ค. 2569 · ADR-0009 · test-plan AF1–AF14) */
class ApprovalFlowTest extends EmployeeTestCase
{
    private int $team;

    private int $leaveType;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->travelTo(Carbon::parse('2027-03-01 10:00:00', 'Asia/Bangkok'));

        $this->leaveType = LeaveType::create(['name' => 'ลากิจ', 'default_days' => 3, 'max_days' => 3, 'team_overlap_ok' => true])->id;
        $this->team = $this->org[$this->companyA->id]['team'];
        foreach (['emp', 'lead', 'hr', 'admin', 'sa'] as $key) {
            Employment::updateOrCreate(['employee_id' => $this->employeeId($key)], [
                'employee_type' => 'permanent', 'employment_type' => 'monthly', 'manpower_type' => 'new',
                'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00',
            ]);
            EmploymentPeriod::updateOrCreate(['employee_id' => $this->employeeId($key)], ['company_id' => $this->companyA->id, 'start_date' => '2026-01-05']);
        }
        $this->assignOrg('emp', ['team_id' => $this->team]);
        $this->assignOrg('lead', ['team_id' => $this->team]);
        Team::whereKey($this->team)->update(['lead_employee_id' => $this->employeeId('lead')]);
    }

    private function flow(string $type, array $steps): void
    {
        $this->as('sa')->putJson('/api/v1/approval-flows', ['flows' => [$type => $steps]])->assertOk();
    }

    private function leave(string $key = 'emp'): int
    {
        return $this->as($key)->postJson('/api/v1/leaves', [
            'leave_type_id' => $this->leaveType, 'period' => 'full', 'start_date' => '2027-03-02', 'end_date' => '2027-03-03', 'reason' => 'ธุระส่วนตัว',
        ])->assertCreated()->json('data.id');
    }

    private function correction(): int
    {
        return $this->as('emp')->postJson('/api/v1/time-corrections', [
            'work_date' => '2027-02-26', 'new_check_in' => '09:20', 'new_check_out' => '18:40', 'reason' => 'ลืม check in',
            'evidence' => UploadedFile::fake()->image('evidence.png'),
        ])->assertCreated()->json('data.id');
    }

    private function earlyLeave(string $key = 'emp'): int
    {
        return $this->as($key)->postJson('/api/v1/early-leave-requests', ['work_date' => '2027-03-05', 'leave_time' => '15:00', 'reason' => 'พบแพทย์'])
            ->assertCreated()->json('data.id');
    }

    private function act(string $key, string $path, int $id, string $action = 'approve', array $body = []): TestResponse
    {
        return $this->as($key)->postJson("/api/v1/approvals/{$path}/{$id}/{$action}", $body);
    }

    private function usedDays(): float
    {
        return (float) LeaveQuota::where('employee_id', $this->employeeId('emp'))->where('leave_type_id', $this->leaveType)->sum('used_days');
    }

    /** @return list<string> */
    private function recipients(string $event): array
    {
        $keys = NotificationLog::where('event', $event)->with('user')->get()->map(fn ($l) => explode('@', (string) $l->user?->email)[0])->unique()->sort()->values()->all();
        NotificationLog::query()->delete();

        return $keys;
    }

    public function test_af1_only_super_admin_reads_and_edits_and_every_change_is_logged(): void
    {
        foreach (['admin', 'hr', 'lead', 'emp'] as $key) {
            $this->as($key)->getJson('/api/v1/approval-flows')->assertForbidden();
            $this->as($key)->putJson('/api/v1/approval-flows', ['flows' => ['leave' => [['HR']]]])->assertForbidden();
        }
        // ค่าเริ่มต้น = กติกาเดิมก่อนมีหน้าตั้งค่า
        $this->as('sa')->getJson('/api/v1/approval-flows')->assertOk()->assertExactJson(['data' => SettingsSeeder::APPROVAL_FLOW_DEFAULTS]);

        AuditLog::query()->delete();
        $this->as('sa')->putJson('/api/v1/approval-flows', ['flows' => [
            'leave' => [['LEAD'], ['ADMIN', 'HR'], ['SA']],
            'resignation' => SettingsSeeder::APPROVAL_FLOW_DEFAULTS['resignation'],
        ]])->assertOk()->assertJsonPath('data.leave', [['LEAD'], ['HR', 'ADMIN'], ['SA']]);

        // บันทึกเฉพาะประเภทที่เปลี่ยน
        $log = AuditLog::sole();
        $this->assertSame(['APPROVAL_FLOW', 'update', $this->users['sa']->id], [$log->target_table, $log->action, $log->user_id]);
        $this->assertSame([['leave' => 'SA'], ['leave' => 'LEAD → HR / ADMIN → SA']], [$log->old_values, $log->new_values]);
        $this->as('sa')->getJson('/api/v1/audit-logs?target_table=APPROVAL_FLOW')->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_af2_invalid_steps_are_rejected(): void
    {
        foreach ([
            ['leave' => []],
            ['leave' => [[]]],
            ['leave' => [['HR'], []]],
            ['leave' => [['EMP']]],
            ['leave' => [['LEAD'], ['HR'], ['ADMIN'], ['SA']]],
            ['leave' => [['HR'], ['HR', 'SA']]],
            ['unknown' => [['SA']]],
        ] as $flows) {
            $this->as('sa')->putJson('/api/v1/approval-flows', ['flows' => $flows])->assertStatus(422);
        }
        $this->as('sa')->putJson('/api/v1/approval-flows', [])->assertStatus(422);
        $this->assertSame(SettingsSeeder::APPROVAL_FLOW_DEFAULTS, ApprovalFlow::allSteps());
    }

    public function test_af3_general_leave_goes_lead_then_hr_then_super_admin(): void
    {
        // ก่อนตั้งค่า Lead และ HR เปิดกล่องใบลาทั่วไปไม่ได้
        $this->as('lead')->getJson('/api/v1/approvals/leaves')->assertForbidden();
        $this->as('hr')->getJson('/api/v1/approvals/leaves')->assertForbidden();

        $this->flow('leave', [['LEAD'], ['HR', 'ADMIN'], ['SA']]);
        $id = $this->leave();
        $this->assertNull(LeaveRequest::find($id)->approval_step);
        $this->assertSame(['lead'], $this->recipients('pending_approval'));

        // ยังไม่ถึงขั้นของ HR และ Super admin
        $this->act('hr', 'leaves', $id)->assertForbidden()->assertJsonPath('code', 'NOT_CURRENT_APPROVER');
        $this->act('sa', 'leave', $id)->assertForbidden()->assertJsonPath('code', 'NOT_CURRENT_APPROVER');
        $this->act('sa', 'leave', $id, 'reject', ['comment' => 'ไม่'])->assertForbidden();

        $this->act('lead', 'leaves', $id)->assertOk()->assertJsonPath('data.status', 'pending')
            ->assertJsonPath('data.approval.number', 2)->assertJsonPath('data.approval.total', 3)
            ->assertJsonPath('data.approval.approvers', ['HR', 'ADMIN'])->assertJsonPath('data.can_decide', false);
        $this->assertSame(['admin', 'hr'], $this->recipients('pending_approval'));
        $this->act('lead', 'leaves', $id)->assertForbidden();

        // ผ่านขั้นแรกแล้ว ผู้ยื่นแก้เหตุผลเองไม่ได้
        $this->as('emp')->postJson("/api/v1/leaves/{$id}/edit", ['reason' => 'แก้'])->assertStatus(409);

        $this->act('admin', 'leaves', $id)->assertOk()->assertJsonPath('data.status', 'pending')->assertJsonPath('data.approval.is_final', true);
        $this->assertSame(0.0, $this->usedDays());
        $this->assertSame(['sa'], $this->recipients('pending_approval'));

        $this->act('sa', 'leave', $id)->assertOk()->assertJsonPath('data.status', 'approved')->assertJsonCount(3, 'data.history')
            ->assertJsonCount(3, 'data.approval.passed');
        $this->assertSame(2.0, $this->usedDays());
        $this->assertSame(['emp'], $this->recipients('request_result'));
    }

    public function test_af4_only_selected_roles_can_decide(): void
    {
        $this->flow('leave', [['HR']]);
        $id = $this->leave();

        $this->act('sa', 'leave', $id)->assertForbidden()->assertJsonPath('code', 'NOT_CURRENT_APPROVER');
        $this->as('sa')->getJson("/api/v1/approvals/leave/{$id}")->assertOk()->assertJsonPath('data.can_decide', false);
        $this->act('admin', 'leaves', $id)->assertForbidden();
        $this->act('lead', 'leaves', $id)->assertForbidden();
        $this->act('hrB', 'leaves', $id)->assertNotFound();

        $this->act('hr', 'leaves', $id)->assertOk()->assertJsonPath('data.status', 'approved');
        $this->assertSame(2.0, $this->usedDays());

        // HR ตัดสินคำขอของ Admin ไม่ได้ (ADR-0006) จึงไปที่ Super admin
        $byAdmin = $this->leave('admin');
        $this->act('hr', 'leaves', $byAdmin)->assertForbidden();
        $this->act('sa', 'leave', $byAdmin)->assertOk()->assertJsonPath('data.status', 'approved');

        // ใบลาของ HR เอง
        $own = $this->leave('hr');
        $this->act('hr', 'leaves', $own)->assertForbidden()->assertJsonPath('code', 'CANNOT_DECIDE_SELF');
    }

    public function test_af5_config_change_applies_to_pending_requests_without_repeating_passed_steps(): void
    {
        $id = $this->correction();
        $this->act('lead', 'time-corrections', $id)->assertOk()->assertJsonPath('data.approval_step', 'hr');

        // ย่อเหลือ Lead → Super admin: ขั้น Lead ผ่านแล้ว ไปที่ Super admin ทันที
        $this->flow('time_correction', [['LEAD'], ['SA']]);
        $this->act('hr', 'time-corrections', $id)->assertForbidden();
        $this->as('sa')->getJson("/api/v1/approvals/time_correction/{$id}")->assertJsonPath('data.can_decide', true)
            ->assertJsonPath('data.approval.number', 2)->assertJsonPath('data.approval_step', 'sa');

        // เหลือเฉพาะขั้นที่ผ่านแล้ว: คำขอไม่จบเอง Super admin เป็นผู้ปิด
        $this->flow('time_correction', [['LEAD']]);
        $this->assertSame('pending', $this->as('sa')->getJson("/api/v1/approvals/time_correction/{$id}")->json('data.status'));
        $this->assertNull(Attendance::sole()->check_in);
        $this->act('lead', 'time-corrections', $id)->assertForbidden();
        $this->act('sa', 'time_correction', $id)->assertOk()->assertJsonPath('data.status', 'approved');
        $this->assertSame('09:20', Attendance::sole()->check_in->format('H:i'));
    }

    public function test_af6_early_leave_in_two_steps_locks_edit_and_cancel_after_the_first(): void
    {
        $this->flow('early_leave', [['LEAD'], ['HR', 'ADMIN']]);
        $id = $this->earlyLeave();
        $this->as('emp')->getJson('/api/v1/early-leave-requests')->assertJsonPath('data.0.can_cancel', true);
        $this->act('hr', 'early-leave', $id)->assertForbidden();

        $this->act('lead', 'early-leave', $id)->assertOk()->assertJsonPath('data.status', 'pending')->assertJsonPath('data.approval.can_decide', false);
        $this->as('emp')->getJson('/api/v1/early-leave-requests')->assertJsonPath('data.0.can_edit', false)->assertJsonPath('data.0.can_cancel', false);
        $this->as('emp')->deleteJson("/api/v1/early-leave-requests/{$id}")->assertStatus(409);
        $this->assertNull(EarlyLeaveRequest::approvedFor($this->employeeId('emp'), '2027-03-05'));

        $this->act('sa', 'early-leave', $id)->assertForbidden();
        $this->act('hr', 'early-leave', $id, 'reject', ['comment' => 'งานเร่ง'])->assertOk()->assertJsonPath('data.status', 'rejected');
    }

    public function test_af7_asset_is_untouched_until_the_last_step(): void
    {
        $this->flow('asset', [['LEAD'], ['HR']]);
        $asset = Asset::create(['asset_code' => 'TST-901', 'company_id' => $this->companyA->id, 'name' => 'โน้ตบุ๊กทดสอบ', 'type' => 'laptop', 'status' => Asset::AVAILABLE, 'condition' => 'สภาพดี']);
        $id = $this->as('emp')->postJson('/api/v1/asset-requests', ['type' => 'borrow', 'asset_id' => $asset->id, 'reason' => 'ใช้งาน'])->assertCreated()->json('data.id');

        $this->as('lead')->getJson('/api/v1/asset-requests')->assertOk()->assertJsonPath('data.0.approval.can_decide', true)->assertJsonPath('data.0.approval.is_final', false);
        $this->act('lead', 'asset', $id)->assertOk()->assertJsonPath('data.status', 'pending');
        $this->assertSame([Asset::AVAILABLE, null], [$asset->refresh()->status, $asset->holder_id]);

        $this->act('admin', 'asset', $id)->assertForbidden();
        $this->act('hr', 'asset', $id)->assertOk()->assertJsonPath('data.status', 'approved');
        $this->assertSame([Asset::IN_USE, $this->employeeId('emp')], [$asset->refresh()->status, $asset->holder_id]);
        $this->assertSame($this->users['hr']->id, AssetRequest::find($id)->approver_id);
        // Lead ยังเปิดทะเบียนทรัพย์สินไม่ได้
        $this->as('lead')->getJson('/api/v1/assets')->assertForbidden();
    }

    public function test_af8_resignation_filer_cannot_approve_and_it_ends_at_the_last_step(): void
    {
        $this->as('hr')->getJson('/api/v1/approvals/resignations')->assertForbidden();
        $this->flow('resignation', [['HR', 'ADMIN'], ['SA']]);
        $employeeId = $this->employeeId('emp');
        $id = $this->as('hr')->postJson("/api/v1/employees/{$employeeId}/resign", ['end_date' => '2027-02-28', 'end_reason' => 'resigned'])
            ->assertStatus(202)->json('meta.resignation_request.id');

        $this->act('hr', 'resignations', $id)->assertForbidden()->assertJsonPath('code', 'CANNOT_DECIDE_SELF');
        $this->act('sa', 'resignations', $id)->assertForbidden();
        $this->act('admin', 'resignations', $id)->assertOk()->assertJsonPath('data.status', 'pending')
            ->assertJsonPath('message', 'อนุมัติคำขอลาออกแล้ว คำขอรออนุมัติขั้นถัดไป');
        $this->assertSame(Employee::STATUS_ACTIVE, Employee::find($employeeId)->status);

        // วันที่มีผลผ่านไปแล้ว: ลาออกทันทีเมื่ออนุมัติขั้นสุดท้าย
        $this->act('sa', 'resignations', $id)->assertOk();
        $this->assertSame(Employee::STATUS_RESIGNED, Employee::find($employeeId)->status);
        $this->assertNotNull(ResignationRequest::find($id)->completed_at);
    }

    public function test_af9_steps_without_an_approver_are_skipped_and_fall_back_to_super_admin(): void
    {
        // ค่าเริ่มต้น HR / Admin / Super admin: คำขอของ Admin รอเฉพาะ Super admin เพราะ HR ตัดสินไม่ได้
        $byAdmin = $this->earlyLeave('admin');
        $this->as('hr')->getJson('/api/v1/approvals/early-leave')->assertJsonPath('data.0.id', $byAdmin)
            ->assertJsonPath('data.0.approval.approvers', ['SA'])->assertJsonPath('data.0.approval.can_decide', false);
        $this->act('sa', 'early-leave', $byAdmin)->assertOk();

        $this->flow('early_leave', [['LEAD'], ['HR']]);
        // ผู้ยื่นเป็นหัวหน้าทีมเอง: ข้ามขั้น Lead
        $byLead = $this->earlyLeave('lead');
        $this->act('hr', 'early-leave', $byLead)->assertOk()->assertJsonPath('data.status', 'approved');

        // ไม่มีหัวหน้าและไม่มีบัญชี HR ที่ใช้งานได้: Super admin พิจารณาแทน
        Team::whereKey($this->team)->update(['lead_employee_id' => null]);
        User::whereKey($this->users['hr']->id)->update(['is_active' => false]);
        $id = $this->earlyLeave();
        $this->as('sa')->getJson('/api/v1/approvals/early-leave')->assertJsonPath('data.0.approval.approvers', ['SA'])->assertJsonPath('data.0.approval.can_decide', true);
        $this->act('sa', 'early-leave', $id)->assertOk()->assertJsonPath('data.status', 'approved');
    }

    /** หน้ารออนุมัติของ HR และ Admin ใช้รูปแบบเดียวกับ Super admin (25 ธ.ค. 2569): แท็บตามสิทธิ์ และการ์ดกำหนดอนุมัติ */
    public function test_af13_hr_and_admin_page_data_follows_the_flow_settings(): void
    {
        $id = $this->leave();
        $this->earlyLeave();
        foreach (['hr', 'admin'] as $key) {
            $this->as($key)->getJson('/api/v1/approvals/my-flows')->assertOk()
                ->assertJsonPath('data.types', ['intern_leave', 'time_correction', 'early_leave', 'asset'])
                ->assertJsonPath('meta.approval_deadline_days', 3);
            $this->as($key)->getJson('/api/v1/approvals/early-leave')->assertJsonPath('meta.pending_count', 1)->assertJsonPath('meta.overdue_count', 0);
            $this->as($key)->getJson('/api/v1/approvals')->assertForbidden(); // กล่องรวมยังเป็นของ Super admin เท่านั้น
        }

        // เพิ่มสิทธิ์แล้วเห็นใบลาที่ค้างอยู่ทันที · ถอนสิทธิ์แล้วหายทันที
        $this->flow('leave', [['HR', 'ADMIN', 'SA']]);
        foreach (['hr', 'admin'] as $key) {
            $this->as($key)->getJson('/api/v1/approvals/my-flows')->assertJsonPath('data.types.0', 'leave');
            $this->as($key)->getJson('/api/v1/approvals/leaves?status=all')->assertOk()->assertJsonPath('data.0.id', $id)->assertJsonPath('data.0.can_decide', true);
        }
        $this->flow('leave', [['SA']]);
        $this->as('hr')->getJson('/api/v1/approvals/leaves?status=all')->assertForbidden();

        // กำหนดอนุมัติ = สิ้นเดือน (31 มี.ค.) ลบ 3 วัน
        $this->travelTo(Carbon::parse('2027-03-29 10:00:00', 'Asia/Bangkok'));
        $this->as('hr')->getJson('/api/v1/approvals/early-leave')->assertJsonPath('meta.overdue_count', 1);
    }

    public function test_af10_my_flows_and_inbox_show_only_what_the_viewer_handles(): void
    {
        $this->as('emp')->getJson('/api/v1/approvals/my-flows')->assertForbidden();
        $this->as('lead')->getJson('/api/v1/approvals/my-flows')->assertOk()->assertJsonPath('data.types', ['intern_leave', 'time_correction']);
        $this->as('hr')->getJson('/api/v1/approvals/my-flows')->assertJsonPath('data.types', ['intern_leave', 'time_correction', 'early_leave', 'asset']);

        $this->flow('leave', [['LEAD'], ['HR']]);
        $this->leave();
        $this->as('lead')->getJson('/api/v1/approvals/my-flows')->assertJsonPath('data.types.0', 'leave')->assertJsonPath('data.steps.leave', [['LEAD'], ['HR']])->assertJsonPath('data.awaiting.leave', 1);
        $this->as('hr')->getJson('/api/v1/approvals/my-flows')->assertJsonPath('data.awaiting.leave', 0);
        $this->as('lead')->getJson('/api/v1/dashboard/personal')->assertOk()->assertJsonFragment(['type' => 'leave', 'count' => 1]);

        // Lead เห็นเฉพาะทีมที่ตนเป็นหัวหน้า ไม่รวมทีมที่ตนเพียงสังกัด
        $this->as('lead')->getJson('/api/v1/approvals/leaves')->assertJsonPath('meta.total', 1);
        Team::whereKey($this->team)->update(['lead_employee_id' => null]);
        $this->as('lead')->getJson('/api/v1/approvals/leaves?status=all')->assertJsonPath('meta.total', 0);
    }

    public function test_af11_role_table_describes_the_current_flow(): void
    {
        $rights = fn (string $code): string => implode(' ', collect($this->as('sa')->getJson('/api/v1/roles')->json('data'))->firstWhere('code', $code)['rights']);
        $this->assertStringNotContainsString('อนุมัติใบลา ·', $rights('HR'));

        $this->flow('leave', [['LEAD'], ['HR']]);
        $this->assertStringContainsString('ใบลา (ขั้นที่ 2)', $rights('HR'));
        $this->assertStringContainsString('ใบลา (ขั้นที่ 1)', $rights('LEAD'));
        $this->assertStringNotContainsString('อนุมัติใบลา ·', $rights('SA'));
    }

    public function test_af12_reject_at_any_step_ends_the_request(): void
    {
        $this->flow('leave', [['LEAD'], ['HR'], ['SA']]);
        $id = $this->leave();
        $this->act('lead', 'leaves', $id)->assertOk();
        $this->act('hr', 'leaves', $id, 'reject', ['comment' => 'คนไม่พอ'])->assertOk()->assertJsonPath('data.status', 'rejected');
        $this->act('sa', 'leave', $id)->assertStatus(409);
        $this->assertSame(0.0, $this->usedDays());
    }

    /** ปุ่มคืนค่าเริ่มต้นในหน้าตั้งค่าระบบ (ผู้ใช้สั่ง 28 ธ.ค. 2569) */
    public function test_af14_reset_restores_the_seeded_defaults_and_logs_only_changed_types(): void
    {
        $roles = fn (): array => $this->as('sa')->getJson('/api/v1/roles')->assertOk()->json('data');
        $defaultRoles = $roles();

        $this->flow('leave', [['LEAD'], ['HR']]);
        $this->flow('asset', [['ADMIN']]);
        $changed = ApprovalFlow::allSteps();
        $this->assertNotSame($defaultRoles, $roles());
        AuditLog::query()->delete();

        foreach (['admin', 'hr', 'lead', 'emp'] as $key) {
            $this->as($key)->postJson('/api/v1/approval-flows/reset')->assertForbidden();
        }
        $this->assertSame($changed, ApprovalFlow::allSteps());

        $this->as('sa')->postJson('/api/v1/approval-flows/reset')->assertOk()
            ->assertJsonPath('data', SettingsSeeder::APPROVAL_FLOW_DEFAULTS)->assertJsonStructure(['data', 'message']);
        $this->assertSame(SettingsSeeder::APPROVAL_FLOW_DEFAULTS, ApprovalFlow::allSteps());
        $this->assertSame($defaultRoles, $roles());

        $logs = AuditLog::where('target_table', 'APPROVAL_FLOW')->orderBy('id')->get();
        $this->assertSame([['leave' => 'LEAD → HR'], ['asset' => 'ADMIN']], $logs->pluck('old_values')->all());
        $this->assertSame([['leave' => 'SA'], ['asset' => 'HR / ADMIN / SA']], $logs->pluck('new_values')->all());

        // เป็นค่าเริ่มต้นอยู่แล้ว: ไม่บันทึกประวัติเพิ่ม
        $this->as('sa')->postJson('/api/v1/approval-flows/reset')->assertOk();
        $this->assertSame(2, AuditLog::where('target_table', 'APPROVAL_FLOW')->count());
    }
}
