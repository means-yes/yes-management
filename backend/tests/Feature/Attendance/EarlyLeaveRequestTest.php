<?php

namespace Tests\Feature\Attendance;

use App\Models\ApprovalLog;
use App\Models\Attendance;
use App\Models\EarlyLeaveRequest;
use App\Models\Employment;
use App\Models\Holiday;
use App\Models\HolidayCalendar;
use App\Models\OfficeLocation;
use Illuminate\Support\Carbon;
use Tests\Feature\Employees\EmployeeTestCase;

/** Feature 4 · คำขอออกก่อนเวลา (ผู้ดูแลโครงการตัดสิน 16 ธ.ค. 2569 · test-plan EL1–EL6) */
class EarlyLeaveRequestTest extends EmployeeTestCase
{
    private const OFFICE_IP = '203.0.113.10';

    private const LAT = 13.7563;

    private const LNG = 100.5018;

    protected function setUp(): void
    {
        parent::setUp();
        $office = OfficeLocation::findOrFail($this->org[$this->companyA->id]['location']);
        $office->update(['wifi_ip' => self::OFFICE_IP, 'latitude' => self::LAT, 'longitude' => self::LNG, 'radius_m' => 100]);

        foreach (['emp', 'lead', 'hr', 'admin', 'sa'] as $key) {
            Employment::updateOrCreate(['employee_id' => $this->employeeId($key)], [
                'employee_type' => 'permanent', 'employment_type' => 'monthly', 'manpower_type' => 'new',
                'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00',
            ]);
            $this->assignOrg($key, ['location_id' => $office->id]);
        }

        $this->at('2027-03-01 10:00:00');
    }

    private function at(string $datetime): void
    {
        $this->travelTo(Carbon::parse($datetime, 'Asia/Bangkok'));
    }

    private function submit(string $key = 'emp', array $body = [])
    {
        return $this->as($key)->postJson('/api/v1/early-leave-requests', array_merge([
            'work_date' => '2027-03-05', 'leave_time' => '15:00', 'reason' => 'ไปพบแพทย์ตามนัด',
        ], $body));
    }

    // ---------- EL1 ยื่นล่วงหน้าหรือย้อนหลัง ----------

    public function test_el1_employee_can_request_in_advance_or_afterwards(): void
    {
        $this->submit()->assertCreated()
            ->assertJsonPath('data.work_date', '2027-03-05')
            ->assertJsonPath('data.leave_time', '15:00')
            ->assertJsonPath('data.status', 'pending')
            ->assertJsonPath('data.actual_check_out', null);

        // ย้อนหลัง
        $this->submit(body: ['work_date' => '2027-02-26'])->assertCreated();

        $this->as('emp')->getJson('/api/v1/early-leave-requests')->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.work_date', '2027-03-05');
        // เห็นเฉพาะของตนเอง
        $this->as('lead')->getJson('/api/v1/early-leave-requests')->assertJsonCount(0, 'data');
    }

    // ---------- EL2 กติกาการยื่น ----------

    public function test_el2_validation_and_duplicate_rules(): void
    {
        $this->as('emp')->postJson('/api/v1/early-leave-requests', [])->assertStatus(422)
            ->assertJsonValidationErrors(['work_date', 'leave_time', 'reason']);
        $this->submit(body: ['reason' => '   '])->assertStatus(422)->assertJsonValidationErrors(['reason']);

        // เวลาที่ขอต้องก่อนเวลาเลิกงานของบริษัท (อ่านจาก SYSTEM_SETTING)
        $this->submit(body: ['leave_time' => '18:30'])->assertStatus(422)->assertJsonValidationErrors(['leave_time']);
        $this->configure($this->companyA, ['work_end' => '17:30:00']);
        $this->submit(body: ['leave_time' => '17:45'])->assertStatus(422)->assertJsonValidationErrors(['leave_time']);

        // วันละ 1 คำขอที่รออนุมัติหรืออนุมัติแล้ว
        $this->submit()->assertCreated();
        $this->submit(body: ['leave_time' => '16:00'])->assertStatus(409)->assertJsonPath('code', 'EARLY_LEAVE_REQUEST_EXISTS');
    }

    public function test_el2_rejected_request_allows_new_request_and_holiday_is_refused(): void
    {
        $id = $this->submit()->json('data.id');
        $this->as('hr')->postJson("/api/v1/approvals/early-leave/{$id}/reject", ['comment' => 'ช่วงนั้นงานเร่ง'])->assertOk();
        $this->submit(body: ['leave_time' => '17:00'])->assertCreated();

        $calendar = HolidayCalendar::create(['company_id' => $this->companyA->id, 'name' => 'ปฏิทินทดสอบ', 'year' => 2027, 'status' => HolidayCalendar::ACTIVE]);
        Holiday::create(['calendar_id' => $calendar->id, 'holiday_date' => '2027-03-10', 'name' => 'วันหยุดทดสอบ', 'type' => 'company', 'source' => Holiday::SOURCE_MANUAL]);
        Employment::where('employee_id', $this->employeeId('emp'))->update(['calendar_id' => $calendar->id]);
        $this->submit(body: ['work_date' => '2027-03-10'])->assertStatus(422)->assertJsonPath('code', 'HOLIDAY_NO_ATTENDANCE');
    }

    // ---------- EL3 ยกเลิกคำขอของตนเอง ----------

    public function test_el3_owner_can_cancel_only_pending_request(): void
    {
        $id = $this->submit()->json('data.id');
        $this->as('lead')->deleteJson("/api/v1/early-leave-requests/{$id}")->assertStatus(404);
        $this->as('emp')->deleteJson("/api/v1/early-leave-requests/{$id}")->assertOk();
        $this->assertDatabaseMissing('early_leave_requests', ['id' => $id]);

        $id = $this->submit()->json('data.id');
        $this->as('hr')->postJson("/api/v1/approvals/early-leave/{$id}/approve")->assertOk();
        $this->as('emp')->deleteJson("/api/v1/early-leave-requests/{$id}")->assertStatus(409)->assertJsonPath('code', 'REQUEST_ALREADY_DECIDED');
    }

    // ---------- EL4 สิทธิ์ผู้อนุมัติ ----------

    public function test_el4_hr_admin_sa_can_decide_with_company_and_role_limits(): void
    {
        $empRequest = $this->submit()->json('data.id');
        $adminRequest = $this->submit('admin')->json('data.id');
        $hrRequest = $this->submit('hr')->json('data.id');
        $otherCompany = $this->submit('empB')->assertCreated()->json('data.id');

        // Employee และ Lead ไม่มีสิทธิ์อนุมัติ
        $this->as('emp')->getJson('/api/v1/approvals/early-leave')->assertForbidden();
        $this->as('lead')->postJson("/api/v1/approvals/early-leave/{$empRequest}/approve")->assertForbidden();

        // HR เห็นเฉพาะบริษัทตน · ตัดสินคำขอของบริษัทอื่นไม่ได้
        $this->as('hr')->getJson('/api/v1/approvals/early-leave')->assertOk()
            ->assertJsonPath('meta.total', 3)->assertJsonPath('meta.pending_count', 3);
        $this->as('hr')->postJson("/api/v1/approvals/early-leave/{$otherCompany}/approve")->assertNotFound();

        // ห้ามตัดสินคำขอของตนเอง · HR ตัดสินได้เฉพาะ Employee และ Lead
        $this->as('hr')->postJson("/api/v1/approvals/early-leave/{$hrRequest}/approve")->assertForbidden()->assertJsonPath('code', 'CANNOT_DECIDE_SELF');
        $this->as('hr')->postJson("/api/v1/approvals/early-leave/{$adminRequest}/approve")->assertForbidden()->assertJsonPath('code', 'FORBIDDEN');

        // Super admin ตัดสินได้ทุกบริษัทและทุก role
        $this->as('sa')->postJson("/api/v1/approvals/early-leave/{$adminRequest}/approve")->assertOk();
        $this->as('sa')->postJson("/api/v1/approvals/early-leave/{$otherCompany}/approve")->assertOk();
        $this->as('admin')->postJson("/api/v1/approvals/early-leave/{$empRequest}/approve")->assertOk()
            ->assertJsonPath('data.status', 'approved')->assertJsonPath('data.employee.name', fn ($n) => is_string($n));
    }

    public function test_el4_reject_requires_comment_and_decisions_are_logged_once(): void
    {
        $id = $this->submit()->json('data.id');

        $this->as('hr')->postJson("/api/v1/approvals/early-leave/{$id}/reject")->assertStatus(422)->assertJsonValidationErrors(['comment']);
        $this->as('hr')->postJson("/api/v1/approvals/early-leave/{$id}/reject", ['comment' => 'ช่วงนั้นงานเร่ง'])->assertOk()
            ->assertJsonPath('data.status', 'rejected')->assertJsonPath('data.approver_comment', 'ช่วงนั้นงานเร่ง');
        $this->as('admin')->postJson("/api/v1/approvals/early-leave/{$id}/approve")->assertStatus(409)->assertJsonPath('code', 'REQUEST_ALREADY_DECIDED');

        $this->assertSame(1, ApprovalLog::query()->for(ApprovalLog::TYPE_EARLY_LEAVE, $id)->count());
        $this->as('emp')->getJson('/api/v1/early-leave-requests')->assertJsonPath('data.0.approver_comment', 'ช่วงนั้นงานเร่ง');
    }

    // ---------- EL5 ผลต่อการลงเวลา ----------

    public function test_el5_approved_request_marks_early_check_out_without_changing_status(): void
    {
        $id = $this->submit(body: ['work_date' => '2027-03-01'])->json('data.id');
        $this->as('hr')->postJson("/api/v1/approvals/early-leave/{$id}/approve")->assertOk();

        $this->at('2027-03-01 09:35:00');
        $this->as('emp')->withServerVariables(['REMOTE_ADDR' => self::OFFICE_IP])
            ->postJson('/api/v1/attendances/check-in', ['latitude' => self::LAT, 'longitude' => self::LNG])->assertCreated();
        $this->at('2027-03-01 15:05:00');
        $this->as('emp')->postJson('/api/v1/attendances/check-out')->assertOk()
            ->assertJsonPath('data.is_early_leave', true)
            ->assertJsonPath('data.early_leave_approved', true)
            ->assertJsonPath('data.early_leave_reason', 'ไปพบแพทย์ตามนัด')
            ->assertJsonPath('data.status', 'late');

        $this->as('hr')->getJson('/api/v1/approvals/early-leave?status=approved')
            ->assertJsonPath('data.0.actual_check_out', Carbon::parse('2027-03-01 15:05:00', 'Asia/Bangkok')->toIso8601String())
            ->assertJsonPath('data.0.actual_is_early_leave', true);
    }

    public function test_el5_early_check_out_without_approved_request_is_not_marked_approved(): void
    {
        $this->submit(body: ['work_date' => '2027-03-01'])->assertCreated();

        $this->at('2027-03-01 09:20:00');
        $this->as('emp')->withServerVariables(['REMOTE_ADDR' => self::OFFICE_IP])
            ->postJson('/api/v1/attendances/check-in', ['latitude' => self::LAT, 'longitude' => self::LNG])->assertCreated();
        $this->at('2027-03-01 15:00:00');
        $this->as('emp')->postJson('/api/v1/attendances/check-out')->assertOk()
            ->assertJsonPath('data.is_early_leave', true)
            ->assertJsonPath('data.early_leave_approved', false);
        $this->assertTrue(Attendance::sole()->is_early_leave);
    }

    // ---------- EL6 เงื่อนไขออกรายงานรายเดือน ----------

    public function test_el6_pending_request_blocks_monthly_report_gate(): void
    {
        $id = $this->submit()->json('data.id');
        $this->as('sa')->getJson('/api/v1/approvals?month=2027-03')
            ->assertJsonPath('meta.gate.early_leave', 1)
            ->assertJsonPath('meta.gate.passed', false);

        $this->as('hr')->postJson("/api/v1/approvals/early-leave/{$id}/approve")->assertOk();
        $this->as('sa')->getJson('/api/v1/approvals?month=2027-03')
            ->assertJsonPath('meta.gate.early_leave', 0)
            ->assertJsonPath('meta.gate.passed', true);
        $this->assertSame(EarlyLeaveRequest::APPROVED, EarlyLeaveRequest::find($id)->status);
    }
}
