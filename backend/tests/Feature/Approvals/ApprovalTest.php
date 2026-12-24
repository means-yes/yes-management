<?php

namespace Tests\Feature\Approvals;

use App\Models\ApprovalLog;
use App\Models\Attendance;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\LeaveQuota;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\TimeCorrection;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Tests\Feature\Employees\EmployeeTestCase;

/** Feature 7 · การอนุมัติ (test-plan A1, A3 และการเชื่อมกับ Feature 4, 5, 6) · 2027-03-01 เป็นวันจันทร์ */
class ApprovalTest extends EmployeeTestCase
{
    /** @var array<string, int> */
    private array $types = [];

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        foreach ([
            // max_days = วันรับค่าจ้าง: ไม่มีลาไม่รับค่าจ้าง เพื่อทดสอบการตรวจโควตาตอนอนุมัติ (กรณีลาไม่รับค่าจ้างอยู่ใน test_approve_splits_paid_and_unpaid_days)
            ['name' => 'พักร้อน', 'default_days' => 6, 'max_days' => 6, 'team_overlap_ok' => false],
            ['name' => 'ลากิจ', 'default_days' => 3, 'max_days' => 3, 'team_overlap_ok' => false],
            ['name' => 'ลาป่วย', 'default_days' => 30, 'max_days' => 30, 'team_overlap_ok' => true, 'cert_required_days' => 3],
        ] as $type) {
            $this->types[$type['name']] = LeaveType::create($type)->id;
        }
        $this->travelTo(Carbon::parse('2027-03-01 10:00:00', 'Asia/Bangkok'));
        foreach (['emp' => $this->companyA, 'sa' => $this->companyA, 'empB' => $this->companyB] as $key => $company) {
            $employeeId = $this->employeeId($key);
            Employment::updateOrCreate(['employee_id' => $employeeId], [
                'employee_type' => 'permanent', 'employment_type' => 'monthly', 'manpower_type' => 'new',
                'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00',
            ]);
            EmploymentPeriod::updateOrCreate(['employee_id' => $employeeId], ['company_id' => $company->id, 'start_date' => '2026-01-05']);
        }
    }

    private function leave(string $key = 'emp', array $body = []): int
    {
        return $this->as($key)->postJson('/api/v1/leaves', array_merge([
            'leave_type_id' => $this->types['ลากิจ'], 'period' => 'full', 'start_date' => '2027-03-02', 'end_date' => '2027-03-03', 'reason' => 'ธุระส่วนตัว',
        ], $body))->assertCreated()->json('data.id');
    }

    private function correction(array $body = []): int
    {
        return $this->as('emp')->postJson('/api/v1/time-corrections', array_merge([
            'work_date' => '2027-02-26', 'new_check_in' => '09:35', 'new_check_out' => '18:40', 'reason' => 'ลืม check in',
            'evidence' => UploadedFile::fake()->image('evidence.png'),
        ], $body))->assertCreated()->json('data.id');
    }

    private function quota(string $type): LeaveQuota
    {
        return LeaveQuota::where('employee_id', $this->employeeId('emp'))->where('leave_type_id', $this->types[$type])->where('year', 2027)->sole();
    }

    public function test_a1_only_super_admin_can_open_or_decide(): void
    {
        $id = $this->leave();
        foreach (['hr', 'admin'] as $key) {
            $this->as($key)->postJson("/api/v1/approvals/leave/{$id}/approve")->assertForbidden();
        }
        foreach (['lead', 'emp'] as $key) {
            $this->as($key)->getJson('/api/v1/approvals')->assertForbidden();
        }
        $this->assertSame(LeaveRequest::PENDING, LeaveRequest::find($id)->status);
    }

    public function test_inbox_lists_both_types_with_deadline(): void
    {
        $leave = $this->leave();
        $correction = $this->correction();
        $this->leave('empB', ['start_date' => '2027-04-05', 'end_date' => '2027-04-05']);

        $res = $this->as('sa')->getJson('/api/v1/approvals')->assertOk()
            ->assertJsonPath('meta.total', 3)
            ->assertJsonPath('meta.counts.leave', 2)
            ->assertJsonPath('meta.counts.time_correction', 1);
        $items = collect($res->json('data'));
        // กำหนด = สิ้นเดือนของคำขอ ลบ approval_deadline_days (3) ของบริษัท
        $this->assertSame('2027-02-25', $items->firstWhere('id', $correction)['deadline']);
        $this->assertSame('2027-03-28', $items->where('type', 'leave')->firstWhere('id', $leave)['deadline']);
        $this->assertSame(1, $res->json('meta.overdue'));

        $this->as('sa')->getJson('/api/v1/approvals?type=time_correction')->assertJsonPath('meta.total', 1)
            ->assertJsonPath('data.0.detail.new_check_in', Carbon::parse('2027-02-26 09:35', 'Asia/Bangkok')->toIso8601String());
        $this->as('sa')->getJson("/api/v1/approvals?company_id={$this->companyB->id}")->assertJsonPath('meta.total', 1);
    }

    public function test_report_gate_counts_every_open_request_regardless_of_tab(): void
    {
        $this->leave();
        $this->correction();
        $asked = $this->leave('emp', ['start_date' => '2027-03-08', 'end_date' => '2027-03-08']);
        $this->as('sa')->postJson("/api/v1/approvals/leave/{$asked}/ask-reason", ['comment' => 'ขอรายละเอียด'])->assertOk();

        // แท็บใบลา: รายการและ counts ตามตัวกรอง แต่ gate ต้องนับคำขอแก้เวลาที่ค้างด้วย และนับใบที่รอพนักงานชี้แจงเป็นค้าง
        $this->as('sa')->getJson('/api/v1/approvals?type=leave&status=pending')->assertOk()
            ->assertJsonPath('meta.counts.time_correction', 0)
            ->assertJsonPath('meta.gate', [
                'leave' => 2, 'time_correction' => 1, 'early_leave' => 0, 'total' => 3, 'overdue' => 1, 'passed' => false,
                'month' => null, 'approval_deadline_days' => 3,
            ]);

        // gate ตามเดือนที่เลือก: เดือน ก.พ. มีเพียงคำขอแก้เวลา
        $this->as('sa')->getJson('/api/v1/approvals?month=2027-02')
            ->assertJsonPath('meta.gate.total', 1)->assertJsonPath('meta.gate.month', '2027-02');
        $this->as('sa')->getJson('/api/v1/approvals?month=2027-05')->assertJsonPath('meta.gate.passed', true);
    }

    public function test_approval_deadline_days_follows_system_setting(): void
    {
        $this->configure($this->companyA, ['approval_deadline_days' => 5]);
        $this->as('sa')->getJson('/api/v1/approvals')->assertOk()
            ->assertJsonPath('meta.approval_deadline_days', 5)
            ->assertJsonPath('meta.gate.approval_deadline_days', 5);
    }

    public function test_history_excludes_leaves_cancelled_by_employee(): void
    {
        $cancelled = $this->leave();
        $this->as('emp')->postJson("/api/v1/leaves/{$cancelled}/cancel")->assertOk();
        $kept = $this->leave('emp', ['start_date' => '2027-03-09', 'end_date' => '2027-03-09']);

        $ids = collect($this->as('sa')->getJson('/api/v1/approvals?status=all')->assertOk()->json('data'))->pluck('id')->all();
        $this->assertSame([$kept], $ids);
    }

    public function test_a3_approving_leave_logs_and_deducts_quota(): void
    {
        $id = $this->leave();

        $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/approve", ['comment' => 'อนุมัติ'])->assertOk()
            ->assertJsonPath('data.status', 'approved')
            ->assertJsonPath('data.history.0.action', 'approve')
            ->assertJsonPath('message', 'อนุมัติคำขอแล้ว');

        $this->assertSame(1, ApprovalLog::for('leave', $id)->where('action', 'approve')->where('actor_id', $this->users['sa']->id)->count());
        $this->assertSame(2.0, $this->quota('ลากิจ')->used_days);
        $this->assertSame($this->users['sa']->id, LeaveRequest::find($id)->approver_id);
        $this->as('emp')->getJson('/api/v1/me/leave-quotas')->assertOk();
        $this->assertSame(1.0, $this->quota('ลากิจ')->remaining());

        $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/approve")->assertStatus(409)->assertJsonPath('code', 'REQUEST_ALREADY_DECIDED');
    }

    public function test_reject_requires_comment_and_employee_sees_it(): void
    {
        $id = $this->leave();
        $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/reject", ['comment' => ''])->assertStatus(422)->assertJsonValidationErrors(['comment']);

        $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/reject", ['comment' => 'ตรงกับวันส่งมอบงาน'])->assertOk()
            ->assertJsonPath('data.status', 'rejected');
        $this->as('emp')->getJson('/api/v1/me/leaves')->assertJsonPath('data.0.ceo_comment', 'ตรงกับวันส่งมอบงาน');
        $this->assertSame(0.0, $this->quota('ลากิจ')->used_days);
    }

    public function test_ask_reason_round_trip_with_employee(): void
    {
        $id = $this->leave();
        $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/ask-reason", ['comment' => 'ขอรายละเอียดธุระ'])->assertOk()
            ->assertJsonPath('data.status', 'need_reason');
        $this->as('emp')->getJson('/api/v1/me/leaves')->assertJsonPath('data.0.ceo_comment', 'ขอรายละเอียดธุระ');

        $this->as('emp')->patchJson("/api/v1/leaves/{$id}/reason", ['reason' => 'ติดต่อราชการที่อำเภอ'])->assertOk()->assertJsonPath('data.status', 'pending');
        // แก้เหตุผลครบแล้ว จึงขอเพิ่มอีกไม่ได้
        $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/ask-reason", ['comment' => 'ขออีกครั้ง'])
            ->assertStatus(409)->assertJsonPath('code', 'REASON_EDIT_LIMIT_REACHED');
        $this->as('sa')->getJson("/api/v1/approvals/leave/{$id}")->assertJsonCount(1, 'data.history')
            ->assertJsonPath('data.detail.reason', 'ติดต่อราชการที่อำเภอ');
    }

    public function test_approve_rechecks_quota(): void
    {
        $id = $this->leave();
        // HR ลดสิทธิ์หลังพนักงานยื่น
        $quota = $this->quota('ลากิจ');
        $this->as('hr')->postJson("/api/v1/employees/{$this->employeeId('emp')}/leave-quotas/{$quota->id}/adjust", ['mode' => 'set', 'new_entitled_days' => 1, 'reason' => 'แก้ยอด'])->assertOk();

        $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/approve")->assertStatus(409)->assertJsonPath('code', 'LEAVE_QUOTA_EXCEEDED');
        $this->assertSame(LeaveRequest::PENDING, LeaveRequest::find($id)->status);
        $this->assertSame(0, ApprovalLog::count());
    }

    public function test_approve_splits_paid_and_unpaid_days(): void
    {
        // ลากิจรับค่าจ้าง 3 วัน ลาไม่รับค่าจ้างได้ไม่จำกัด
        LeaveType::whereKey($this->types['ลากิจ'])->update(['max_days' => null]);
        $id = $this->leave(body: ['start_date' => '2027-03-08', 'end_date' => '2027-03-11']);
        // HR ลดวันรับค่าจ้างเหลือ 1 วันระหว่างรอ: อนุมัติได้ แต่แยกใหม่เป็นรับ 1 ไม่รับ 3
        $quota = $this->quota('ลากิจ');
        $this->as('hr')->postJson("/api/v1/employees/{$this->employeeId('emp')}/leave-quotas/{$quota->id}/adjust", ['mode' => 'set', 'new_entitled_days' => 1, 'reason' => 'แก้ยอด'])->assertOk();

        $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/approve")->assertOk();
        $leave = LeaveRequest::find($id);
        $this->assertSame([LeaveRequest::APPROVED, 1.0, 3.0], [$leave->status, $leave->paid_days, $leave->unpaid_days]);
        // โควตานับเฉพาะวันรับค่าจ้าง
        $this->assertSame(1.0, $quota->fresh()->used_days);
    }

    public function test_approving_time_correction_updates_attendance_and_late_status(): void
    {
        $id = $this->correction();
        $this->as('hr')->postJson("/api/v1/approvals/time-corrections/{$id}/approve")->assertOk();

        $this->as('sa')->postJson("/api/v1/approvals/time_correction/{$id}/approve")->assertOk()
            ->assertJsonPath('data.status', 'approved')
            ->assertJsonPath('data.detail.current_status', 'late');

        $attendance = Attendance::where('employee_id', $this->employeeId('emp'))->sole();
        $this->assertSame('2027-02-26 09:35:00', $attendance->check_in->format('Y-m-d H:i:s'));
        $this->assertSame('2027-02-26 18:40:00', $attendance->check_out->format('Y-m-d H:i:s'));
        $this->as('emp')->getJson('/api/v1/attendances/me?year=2027')->assertJsonPath('meta.year_summary.late_count', 1);
    }

    public function test_rejecting_time_correction_keeps_attendance(): void
    {
        $id = $this->correction();
        $this->as('hr')->postJson("/api/v1/approvals/time-corrections/{$id}/approve")->assertOk();

        $this->as('sa')->postJson("/api/v1/approvals/time_correction/{$id}/reject", ['comment' => 'ไม่มีหลักฐาน'])->assertOk();
        $this->assertNull(Attendance::sole()->check_in);
        $this->assertSame(TimeCorrection::REJECTED, TimeCorrection::find($id)->status);
        $this->as('emp')->getJson('/api/v1/time-corrections')->assertJsonPath('data.0.approver_comment', 'ไม่มีหลักฐาน');
    }

    public function test_super_admin_cannot_decide_own_request(): void
    {
        $id = $this->leave('sa');
        $other = $this->leave('emp', ['start_date' => '2027-03-04', 'end_date' => '2027-03-04']);
        $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/approve")->assertForbidden()->assertJsonPath('code', 'CANNOT_DECIDE_SELF');
        // หน้าจอใช้ is_own ซ่อนปุ่มของคำขอตนเอง
        $this->as('sa')->getJson("/api/v1/approvals/leave/{$id}")->assertJsonPath('data.employee.is_own', true);
        $this->as('sa')->getJson("/api/v1/approvals/leave/{$other}")->assertJsonPath('data.employee.is_own', false);
        $this->as('sa')->getJson('/api/v1/approvals/leave/999999')->assertNotFound()->assertJsonPath('code', 'REQUEST_NOT_FOUND');
    }

    public function test_approver_can_open_medical_certificate(): void
    {
        $id = $this->as('emp')->post('/api/v1/leaves', [
            'leave_type_id' => $this->types['ลาป่วย'], 'period' => 'full', 'start_date' => '2027-03-02', 'end_date' => '2027-03-04',
            'reason' => 'ไข้หวัดใหญ่', 'medical_cert' => UploadedFile::fake()->createWithContent('cert.pdf', '%PDF-1.4 test'),
        ], ['Accept' => 'application/json'])->assertCreated()->json('data.id');

        $attachmentId = $this->as('sa')->getJson("/api/v1/approvals/leave/{$id}")->assertJsonPath('data.detail.attachments.0.name', 'cert.pdf')
            ->json('data.detail.attachments.0.id');
        $file = $this->as('sa')->get("/api/v1/approvals/attachments/{$attachmentId}")->assertOk();
        $this->assertSame('%PDF-1.4 test', $file->getContent());
        $this->as('hr')->get("/api/v1/approvals/attachments/{$attachmentId}", ['Accept' => 'application/json'])->assertForbidden();
    }

    public function test_guest_opening_api_link_in_browser_gets_401_not_500(): void
    {
        // เปิดลิงก์ API ในแท็บใหม่โดยไม่มี session: ต้องได้ 401 ตาม ADR-0004 ไม่ใช่ 500 จาก route login ที่ไม่มี
        $this->app['auth']->forgetGuards();
        $this->withHeader('Accept', 'text/html')->get('/api/v1/approvals/attachments/1')
            ->assertUnauthorized()->assertJsonPath('code', 'UNAUTHENTICATED');
    }
}
