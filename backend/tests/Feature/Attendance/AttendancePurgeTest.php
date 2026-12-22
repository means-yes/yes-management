<?php

namespace Tests\Feature\Attendance;

use App\Models\ApprovalLog;
use App\Models\Attendance;
use App\Models\AuditLog;
use App\Models\EarlyLeaveRequest;
use App\Models\TimeCorrection;
use Illuminate\Support\Carbon;
use Tests\Feature\Organization\OrganizationTestCase;

/** Feature 4 · Super admin ล้างข้อมูลการลงเวลาของทุกคนในช่วงวันที่เลือก (ผู้ใช้สั่ง 17 ธ.ค. 2569 · test-plan AP1–AP4) */
class AttendancePurgeTest extends OrganizationTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2027-03-10 10:00:00', 'Asia/Bangkok'));
    }

    private function attend(string $key, string $date, string $status = Attendance::ON_TIME, bool $checkedOut = true): Attendance
    {
        return Attendance::create([
            'employee_id' => $this->employeeId($key),
            'work_date' => $date,
            'check_in' => "{$date} 09:35:00",
            'check_out' => $checkedOut ? "{$date} 18:31:00" : null,
            'status' => $status,
        ]);
    }

    private function correction(Attendance $attendance): TimeCorrection
    {
        $correction = TimeCorrection::create([
            'attendance_id' => $attendance->id, 'new_check_in' => $attendance->work_date->format('Y-m-d').' 09:30:00',
            'reason' => 'ลืมกดเข้างาน', 'status' => TimeCorrection::APPROVED, 'approver_id' => $this->users['sa']->id,
        ]);
        ApprovalLog::create(['actor_id' => $this->users['sa']->id, 'request_type' => ApprovalLog::TYPE_TIME_CORRECTION,
            'request_id' => $correction->id, 'action' => ApprovalLog::APPROVE, 'acted_at' => now()]);

        return $correction;
    }

    private function earlyLeave(string $key, string $date): EarlyLeaveRequest
    {
        $request = EarlyLeaveRequest::create([
            'employee_id' => $this->employeeId($key), 'work_date' => $date, 'leave_time' => '15:00:00',
            'reason' => 'ไปพบแพทย์ตามนัด', 'status' => EarlyLeaveRequest::APPROVED, 'approver_id' => $this->users['hr']->id,
        ]);
        ApprovalLog::create(['actor_id' => $this->users['hr']->id, 'request_type' => ApprovalLog::TYPE_EARLY_LEAVE,
            'request_id' => $request->id, 'action' => ApprovalLog::APPROVE, 'acted_at' => now()]);

        return $request;
    }

    // ---------- AP1 ล้างทุกสถานะของทุกบริษัทในช่วงวันที่ ----------

    public function test_ap1_super_admin_purges_every_status_of_all_companies_within_range(): void
    {
        $inRange = [
            $this->attend('emp', '2027-03-01', Attendance::LATE),
            $this->attend('lead', '2027-03-02', Attendance::ABSENT_HALF_MORNING, checkedOut: false),
            $this->attend('empB', '2027-03-05'),
        ];
        $corrected = $this->correction($inRange[0]);
        $early = $this->earlyLeave('empB', '2027-03-05');
        $before = $this->attend('emp', '2027-02-28', Attendance::LATE);
        $after = $this->attend('emp', '2027-03-06');
        $earlyOutside = $this->earlyLeave('emp', '2027-03-06');

        // นับก่อนลบ ไม่ลบจริง
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-01', 'date_to' => '2027-03-05', 'dry_run' => true])
            ->assertOk()
            ->assertJsonPath('data.attendances', 3)
            ->assertJsonPath('data.time_corrections', 1)
            ->assertJsonPath('data.early_leave_requests', 1)
            ->assertJsonPath('data.company_id', null);
        $this->assertSame(5, Attendance::count());

        $this->as('sa')->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-01', 'date_to' => '2027-03-05', 'confirm' => true])
            ->assertOk()
            ->assertJsonPath('message', 'ล้างข้อมูลการลงเวลาแล้ว 3 รายการ')
            ->assertJsonPath('data.attendances', 3);

        $this->assertEqualsCanonicalizing([$before->id, $after->id], Attendance::pluck('id')->all());
        $this->assertDatabaseMissing('time_corrections', ['id' => $corrected->id]);
        $this->assertDatabaseMissing('early_leave_requests', ['id' => $early->id]);
        $this->assertDatabaseHas('early_leave_requests', ['id' => $earlyOutside->id]);
        // ประวัติการอนุมัติของคำขอที่ถูกลบหายไปด้วย ของคำขอนอกช่วงยังอยู่
        $this->assertSame(0, ApprovalLog::where('request_type', ApprovalLog::TYPE_TIME_CORRECTION)->count());
        $this->assertSame([$earlyOutside->id], ApprovalLog::where('request_type', ApprovalLog::TYPE_EARLY_LEAVE)->pluck('request_id')->all());

        $log = AuditLog::where('target_table', 'ATTENDANCE')->where('action', 'delete')->sole();
        $this->assertSame(0, $log->target_id);
        $this->assertSame($this->users['sa']->id, $log->user_id);
        $this->assertNull($log->company_id);
        // MySQL เรียง key ของ json ใหม่ จึงเทียบโดยไม่สนลำดับ
        $this->assertEquals(['all_dates' => false, 'date_from' => '2027-03-01', 'date_to' => '2027-03-05', 'company_id' => null,
            'employee_ids' => [], 'statuses' => [], 'types' => ['attendances', 'time_corrections', 'early_leave_requests'],
            'attendances' => 3, 'time_corrections' => 1, 'early_leave_requests' => 1], $log->old_values);

        // ยอดสายสะสมนับจากแถวการลงเวลา จึงเหลือเฉพาะวันนอกช่วง
        $this->as('sa')->getJson('/api/v1/attendances?date_from=2027-02-28&date_to=2027-02-28')->assertOk()
            ->assertJsonPath('meta.late_count_ytd.'.$this->employeeId('emp'), 1);
    }

    // ---------- AP2 เลือกบริษัท ----------

    public function test_ap2_company_filter_keeps_other_companies(): void
    {
        $this->attend('emp', '2027-03-03');
        $this->attend('hr', '2027-03-03', Attendance::LATE);
        $keptB = $this->attend('empB', '2027-03-03');
        $keptEarlyB = $this->earlyLeave('empB', '2027-03-03');
        $this->earlyLeave('emp', '2027-03-03');

        $this->as('sa')->postJson('/api/v1/attendances/purge', [
            'date_from' => '2027-03-03', 'date_to' => '2027-03-03', 'company_id' => $this->companyA->id, 'confirm' => true,
        ])->assertOk()
            ->assertJsonPath('data.attendances', 2)
            ->assertJsonPath('data.early_leave_requests', 1)
            ->assertJsonPath('data.company_name', $this->companyA->name);

        $this->assertSame([$keptB->id], Attendance::pluck('id')->all());
        $this->assertSame([$keptEarlyB->id], EarlyLeaveRequest::pluck('id')->all());
        $this->assertSame($this->companyA->id, AuditLog::where('target_table', 'ATTENDANCE')->sole()->company_id);
    }

    // ---------- AP3 สิทธิ์ ----------

    public function test_ap3_only_super_admin_can_purge(): void
    {
        $attendance = $this->attend('emp', '2027-03-03');

        foreach (['admin', 'hr', 'lead', 'emp', 'hrB'] as $key) {
            $this->as($key)->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-03', 'date_to' => '2027-03-03', 'confirm' => true])
                ->assertForbidden()->assertJsonPath('code', 'FORBIDDEN');
            $this->as($key)->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-03', 'date_to' => '2027-03-03', 'dry_run' => true])
                ->assertForbidden();
        }
        $this->assertDatabaseHas('attendances', ['id' => $attendance->id]);
        $this->assertSame(0, AuditLog::where('target_table', 'ATTENDANCE')->count());

        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-03', 'date_to' => '2027-03-03', 'confirm' => true])
            ->assertUnauthorized();
    }

    // ---------- AP4 ข้อมูลที่ส่ง ----------

    public function test_ap4_input_is_validated_and_confirm_is_required(): void
    {
        $attendance = $this->attend('emp', '2027-03-03');

        $this->as('sa')->postJson('/api/v1/attendances/purge', ['confirm' => true])->assertStatus(422)
            ->assertJsonPath('code', 'VALIDATION_FAILED')->assertJsonValidationErrors(['date_from', 'date_to']);
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-05', 'date_to' => '2027-03-01', 'confirm' => true])
            ->assertStatus(422)->assertJsonValidationErrors(['date_to']);
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-03', 'date_to' => '2027-03-03', 'company_id' => 99999, 'confirm' => true])
            ->assertStatus(422)->assertJsonValidationErrors(['company_id']);
        // ไม่ยืนยันหรือยืนยันเป็น false ไม่ลบ
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-03', 'date_to' => '2027-03-03'])
            ->assertStatus(422)->assertJsonValidationErrors(['confirm']);
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-03', 'date_to' => '2027-03-03', 'confirm' => false])
            ->assertStatus(422)->assertJsonValidationErrors(['confirm']);
        $this->assertDatabaseHas('attendances', ['id' => $attendance->id]);

        // ช่วงที่ไม่มีข้อมูล สำเร็จโดยลบ 0 รายการ
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['date_from' => '2027-01-01', 'date_to' => '2027-01-31', 'confirm' => true])
            ->assertOk()->assertJsonPath('data.attendances', 0);
        $this->assertDatabaseHas('attendances', ['id' => $attendance->id]);

        // ตัวกรองที่ไม่ถูกต้อง
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['all_dates' => true, 'statuses' => ['absent'], 'types' => ['leaves'],
            'employee_ids' => [99999], 'confirm' => true])
            ->assertStatus(422)->assertJsonValidationErrors(['statuses.0', 'types.0', 'employee_ids.0']);
        $this->assertDatabaseHas('attendances', ['id' => $attendance->id]);
    }

    // ---------- AP5 ทุกช่วงเวลา ----------

    public function test_ap5_all_dates_purges_every_date_without_range(): void
    {
        $old = $this->attend('emp', '2026-01-05', Attendance::LATE);
        $this->correction($old);
        $this->attend('emp', '2027-03-09');
        $this->earlyLeave('empB', '2025-06-01');

        $this->as('sa')->postJson('/api/v1/attendances/purge', ['all_dates' => true, 'dry_run' => true])->assertOk()
            ->assertJsonPath('data.all_dates', true)->assertJsonPath('data.date_from', null)
            ->assertJsonPath('data.attendances', 2)->assertJsonPath('data.time_corrections', 1)->assertJsonPath('data.early_leave_requests', 1);

        $this->as('sa')->postJson('/api/v1/attendances/purge', ['all_dates' => true, 'confirm' => true])->assertOk();
        $this->assertSame(0, Attendance::count());
        $this->assertSame(0, TimeCorrection::count());
        $this->assertSame(0, EarlyLeaveRequest::count());
        $this->assertSame(0, ApprovalLog::count());
        $this->assertTrue(AuditLog::where('target_table', 'ATTENDANCE')->sole()->old_values['all_dates']);
    }

    // ---------- AP6 สถานะและพนักงาน ----------

    public function test_ap6_status_and_employee_filters_delete_only_matching_rows(): void
    {
        $late = $this->attend('emp', '2027-03-01', Attendance::LATE);
        $lateCorrection = $this->correction($late);
        $lateEarly = $this->earlyLeave('emp', '2027-03-01');
        $onTime = $this->attend('emp', '2027-03-02');
        $onTimeEarly = $this->earlyLeave('emp', '2027-03-02');
        $otherLate = $this->attend('lead', '2027-03-01', Attendance::LATE);
        $half = $this->attend('emp', '2027-03-03', Attendance::ABSENT_HALF_MORNING);

        // สถานะสาย + ขาดครึ่งเช้า ของพนักงาน emp คนเดียว
        $body = ['date_from' => '2027-03-01', 'date_to' => '2027-03-31', 'statuses' => [Attendance::LATE, Attendance::ABSENT_HALF_MORNING],
            'employee_ids' => [$this->employeeId('emp')]];
        $this->as('sa')->postJson('/api/v1/attendances/purge', $body + ['dry_run' => true])->assertOk()
            ->assertJsonPath('data.attendances', 2)->assertJsonPath('data.time_corrections', 1)->assertJsonPath('data.early_leave_requests', 1);
        $this->as('sa')->postJson('/api/v1/attendances/purge', $body + ['confirm' => true])->assertOk();

        $this->assertEqualsCanonicalizing([$onTime->id, $otherLate->id], Attendance::pluck('id')->all());
        $this->assertDatabaseMissing('attendances', ['id' => $half->id]);
        $this->assertDatabaseMissing('time_corrections', ['id' => $lateCorrection->id]);
        // คำขอออกก่อนเวลาของวันที่สาย ถูกลบ · ของวันที่ตรงเวลายังอยู่
        $this->assertSame([$onTimeEarly->id], EarlyLeaveRequest::pluck('id')->all());
        $this->assertDatabaseMissing('early_leave_requests', ['id' => $lateEarly->id]);
    }

    // ---------- AP7 ประเภทข้อมูล ----------

    public function test_ap7_type_filter_keeps_other_types_and_attendance_always_takes_its_corrections(): void
    {
        $row = $this->attend('emp', '2027-03-01', Attendance::LATE);
        $correction = $this->correction($row);
        $early = $this->earlyLeave('emp', '2027-03-01');
        $range = ['date_from' => '2027-03-01', 'date_to' => '2027-03-01'];

        // เฉพาะคำขอแก้เวลา: แถวการลงเวลาและคำขอออกก่อนเวลายังอยู่
        $this->as('sa')->postJson('/api/v1/attendances/purge', $range + ['types' => ['time_corrections'], 'confirm' => true])->assertOk()
            ->assertJsonPath('data.attendances', 0)->assertJsonPath('data.time_corrections', 1)->assertJsonPath('data.early_leave_requests', 0)
            ->assertJsonPath('message', 'ล้างข้อมูลแล้ว คำขอแก้เวลา 1 รายการ · คำขอออกก่อนเวลา 0 รายการ');
        $this->assertDatabaseMissing('time_corrections', ['id' => $correction->id]);
        $this->assertDatabaseHas('attendances', ['id' => $row->id]);
        $this->assertDatabaseHas('early_leave_requests', ['id' => $early->id]);

        // เลือกเฉพาะการลงเวลา: คำขอแก้เวลาของแถวนั้นนับรวมด้วยเสมอ (cascade) · คำขอออกก่อนเวลายังอยู่
        $this->correction($row);
        $this->as('sa')->postJson('/api/v1/attendances/purge', $range + ['types' => ['attendances'], 'dry_run' => true])->assertOk()
            ->assertJsonPath('data.types', ['attendances', 'time_corrections'])
            ->assertJsonPath('data.attendances', 1)->assertJsonPath('data.time_corrections', 1)->assertJsonPath('data.early_leave_requests', 0);
        $this->as('sa')->postJson('/api/v1/attendances/purge', $range + ['types' => ['attendances'], 'confirm' => true])->assertOk();
        $this->assertSame(0, Attendance::count());
        $this->assertSame(0, TimeCorrection::count());
        $this->assertSame([$early->id], EarlyLeaveRequest::pluck('id')->all());
    }
}
