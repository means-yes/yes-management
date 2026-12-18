<?php

namespace Tests\Feature\Employees;

use App\Models\ApprovalLog;
use App\Models\Employee;
use App\Models\ResignationRequest;
use App\Notifications\ResignationRequestedNotification;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Notification;

/** Feature 3 · คำขอลาออกที่ต้องให้ CEO อนุมัติก่อนมีผล (ผู้ใช้ยืนยันกติกา 18 ธ.ค. 2569 · test-plan RS1–RS6) */
class ResignationRequestTest extends EmployeeTestCase
{
    private function at(string $datetime): void
    {
        $this->travelTo(Carbon::parse($datetime, 'Asia/Bangkok'));
    }

    private function submit(Employee $employee, string $endDate = '2027-03-31', string $actor = 'hr')
    {
        return $this->as($actor)->postJson("/api/v1/employees/{$employee->id}/resign", ['end_date' => $endDate, 'end_reason' => 'resigned', 'note' => 'ลาออกเพื่อศึกษาต่อ']);
    }

    // ---------- RS1 กดยืนยันลาออก = สร้างคำขอรออนุมัติ ยังไม่มีผล ----------

    public function test_rs1_submit_creates_pending_request_without_resigning(): void
    {
        $this->at('2027-03-01 10:00:00');
        $employee = $this->createEmployee();

        $this->submit($employee)->assertStatus(202)
            ->assertJsonPath('data.status', 'active')
            ->assertJsonPath('data.account.status', 'pending')
            ->assertJsonPath('data.resignation.status', 'pending')
            ->assertJsonPath('data.resignation.end_date', '2027-03-31')
            ->assertJsonPath('meta.resignation_request.status', 'pending');

        $employee->refresh();
        $this->assertSame(Employee::STATUS_ACTIVE, $employee->status);
        $this->assertTrue($employee->user->is_active);
        $this->assertNull($employee->currentPeriod->end_date);

        // ป้ายในรายชื่อพนักงาน (HR, Admin, Super admin) · พนักงานเองไม่เห็นก่อน CEO อนุมัติ
        $this->as('hr')->getJson('/api/v1/employees?q='.$employee->employee_code)->assertJsonPath('data.0.resignation.status', 'pending');
        $this->as('lead')->getJson('/api/v1/employees?q='.$employee->employee_code)->assertJsonPath('data.0.resignation', null);

        // อีเมลถึง Super admin
        Notification::assertSentTo($this->users['sa'], ResignationRequestedNotification::class);
        Notification::assertNotSentTo($this->users['hr'], ResignationRequestedNotification::class);
    }

    // ---------- RS2 ยื่นซ้ำ · วันที่ไม่ถูกต้อง · role ที่ยื่นไม่ได้ ----------

    public function test_rs2_duplicate_invalid_date_and_role_are_rejected(): void
    {
        $this->at('2027-03-01 10:00:00');
        $employee = $this->createEmployee();

        $this->submit($employee, '2026-12-31')->assertStatus(422)->assertJsonValidationErrors(['end_date']);
        $this->as('lead')->postJson("/api/v1/employees/{$employee->id}/resign", ['end_date' => '2027-03-31', 'end_reason' => 'resigned'])->assertForbidden();

        $this->submit($employee)->assertStatus(202);
        $this->submit($employee, '2027-04-30', 'sa')->assertStatus(409)->assertJsonPath('code', 'RESIGNATION_REQUEST_EXISTS');
        $this->assertSame(1, ResignationRequest::where('employee_id', $employee->id)->count());
    }

    // ---------- RS3 เฉพาะ Super admin อนุมัติ · ปฏิเสธต้องมีเหตุผลและไม่มีอะไรเปลี่ยน ----------

    public function test_rs3_only_super_admin_decides_and_reject_needs_reason(): void
    {
        $this->at('2027-03-01 10:00:00');
        $employee = $this->createEmployee();
        $id = $this->submit($employee)->json('meta.resignation_request.id');

        foreach (['hr', 'admin', 'lead', 'emp'] as $key) {
            $this->as($key)->getJson('/api/v1/approvals/resignations')->assertForbidden();
            $this->as($key)->postJson("/api/v1/approvals/resignations/{$id}/approve")->assertForbidden();
        }

        $this->as('sa')->postJson("/api/v1/approvals/resignations/{$id}/reject", ['comment' => '  '])->assertStatus(422);
        $this->as('sa')->postJson("/api/v1/approvals/resignations/{$id}/reject", ['comment' => 'ขอให้คุยกับหัวหน้าทีมก่อน'])
            ->assertOk()->assertJsonPath('data.status', 'rejected')
            ->assertJsonPath('data.approver_comment', 'ขอให้คุยกับหัวหน้าทีมก่อน');

        $employee->refresh();
        $this->assertSame(Employee::STATUS_ACTIVE, $employee->status);
        $this->assertTrue($employee->user->is_active);
        $this->as('sa')->postJson("/api/v1/approvals/resignations/{$id}/approve")->assertStatus(409)->assertJsonPath('code', 'REQUEST_ALREADY_DECIDED');
        $this->assertSame(1, ApprovalLog::where('request_type', ApprovalLog::TYPE_RESIGNATION)->where('request_id', $id)->count());

        // ถูกปฏิเสธแล้วยื่นใหม่ได้
        $this->submit($employee)->assertStatus(202);
    }

    // ---------- RS4 อนุมัติแล้ว บัญชีใช้ได้ถึงวันที่มีผล 23:59:59 แล้วจึงบันทึกลาออก ----------

    public function test_rs4_approved_request_takes_effect_after_end_date(): void
    {
        $this->at('2027-03-20 10:00:00');
        $employee = $this->createEmployee();
        $id = $this->submit($employee, '2027-03-31', 'sa')->json('meta.resignation_request.id');

        // Super admin เป็นผู้ยื่นเองก็ยังต้องอนุมัติในหน้าอนุมัติ
        $this->as('sa')->getJson('/api/v1/approvals/resignations')->assertJsonPath('meta.pending_count', 1);
        $this->as('sa')->postJson("/api/v1/approvals/resignations/{$id}/approve")
            ->assertOk()->assertJsonPath('data.status', 'approved')->assertJsonPath('data.completed_at', null);
        $this->as('hr')->getJson("/api/v1/employees/{$employee->id}")->assertJsonPath('data.status', 'active')
            ->assertJsonPath('data.resignation.status', 'approved');

        $this->at('2027-03-31 23:59:59');
        $this->artisan('resignations:complete')->assertSuccessful();
        $this->assertSame(Employee::STATUS_ACTIVE, $employee->fresh()->status);
        $this->assertTrue($employee->user->fresh()->is_active);

        $this->at('2027-04-01 00:00:00');
        $this->artisan('resignations:complete')->assertSuccessful();
        $employee->refresh();
        $this->assertSame(Employee::STATUS_RESIGNED, $employee->status);
        $this->assertFalse($employee->user->fresh()->is_active);
        $this->assertSame('2027-03-31', $employee->periods()->first()->end_date->format('Y-m-d'));
        $this->assertNotNull(ResignationRequest::findOrFail($id)->completed_at);
        $this->as('hr')->getJson("/api/v1/employees/{$employee->id}")->assertJsonPath('data.resignation', null);
    }

    // ---------- RS5 อนุมัติหลังวันที่มีผลผ่านไปแล้ว บันทึกลาออกทันที ----------

    public function test_rs5_approving_after_end_date_resigns_immediately(): void
    {
        $this->at('2027-03-01 10:00:00');
        $employee = $this->createEmployee();
        $id = $this->submit($employee, '2027-03-05')->json('meta.resignation_request.id');

        $this->at('2027-03-10 09:00:00');
        $this->as('sa')->postJson("/api/v1/approvals/resignations/{$id}/approve")->assertOk()
            ->assertJsonPath('data.status', 'approved');
        $this->assertSame(Employee::STATUS_RESIGNED, $employee->fresh()->status);
        $this->assertFalse($employee->user->fresh()->is_active);
        $this->assertNotNull(ResignationRequest::findOrFail($id)->completed_at);
    }

    // ---------- RS6 แจ้งเตือนรออนุมัติบน Dashboard ของ Super admin จนกว่าจะตัดสิน ----------

    public function test_rs6_dashboard_shows_pending_resignations_to_super_admin_only(): void
    {
        $this->at('2027-03-01 10:00:00');
        $employee = $this->createEmployee();
        $id = $this->submit($employee)->json('meta.resignation_request.id');

        $items = collect($this->as('sa')->getJson('/api/v1/dashboard/admin')->assertOk()->json('data.action_center'));
        $this->assertSame(1, $items->firstWhere('id', 'pending-resignations')['count'] ?? null);
        $hrItems = collect($this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()->json('data.action_center'));
        $this->assertNull($hrItems->firstWhere('id', 'pending-resignations'));

        $this->as('sa')->postJson("/api/v1/approvals/resignations/{$id}/approve")->assertOk();
        $items = collect($this->as('sa')->getJson('/api/v1/dashboard/admin')->json('data.action_center'));
        $this->assertNull($items->firstWhere('id', 'pending-resignations'));
    }
}
