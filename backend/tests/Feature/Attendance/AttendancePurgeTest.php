<?php

namespace Tests\Feature\Attendance;

use App\Models\ApprovalLog;
use App\Models\Attendance;
use App\Models\AuditLog;
use App\Models\EarlyLeaveRequest;
use App\Models\LeaveQuota;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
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
            'employee_ids' => [], 'statuses' => [], 'types' => ['attendances', 'time_corrections', 'early_leave_requests', 'leave_requests'],
            'attendances' => 3, 'time_corrections' => 1, 'early_leave_requests' => 1, 'leave_requests' => 0,
            'absence_range' => ['from' => '2027-03-01', 'to' => '2027-03-05']], $log->old_values);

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
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['all_dates' => true, 'statuses' => ['unknown'], 'types' => ['leaves'],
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

    // ---------- AP8–AP10 ช่วงที่ล้างไม่นับขาดงาน (ผู้ใช้สั่ง 22 ธ.ค. 2569) ----------

    /** วันขาดงานทั้งวันของพนักงานในหน้าการลงเวลาพนักงาน */
    private function absentDates(string $key, string $from, string $to): array
    {
        $url = '/api/v1/attendances?all=1&employee_id='.$this->employeeId($key)."&date_from={$from}&date_to={$to}";

        return array_column($this->as('sa')->getJson($url)->assertOk()->json('meta.absences'), 'work_date');
    }

    public function test_ap8_purged_range_no_longer_counts_absent_and_can_be_purged_again(): void
    {
        $this->attend('emp', '2027-03-02');
        // ก่อนล้าง: วันทำงานที่ไม่มีการลงเวลานับขาดงาน (6–7 มี.ค. เสาร์-อาทิตย์ · 10 มี.ค. วันนี้ก่อนเลิกงาน)
        $this->assertSame(['2027-03-09', '2027-03-08', '2027-03-05', '2027-03-04', '2027-03-03', '2027-03-01'], $this->absentDates('emp', '2027-03-01', '2027-03-10'));

        $body = ['date_from' => '2027-03-01', 'date_to' => '2027-03-05', 'company_id' => $this->companyA->id];
        // dry_run ส่งช่วงที่จะไม่นับขาดงาน แต่ไม่บันทึก
        $this->as('sa')->postJson('/api/v1/attendances/purge', $body + ['dry_run' => true])->assertOk()
            ->assertJsonPath('data.absence_range', ['from' => '2027-03-01', 'to' => '2027-03-05']);
        $this->assertDatabaseCount('attendance_purge_ranges', 0);

        $this->as('sa')->postJson('/api/v1/attendances/purge', $body + ['confirm' => true])->assertOk()->assertJsonPath('data.attendances', 1);
        $this->assertDatabaseHas('attendance_purge_ranges', ['company_id' => $this->companyA->id, 'purged_by' => $this->users['sa']->id]);
        // ช่วงที่ล้างไม่นับขาดงาน · วันหลังช่วงยังนับ · บริษัทอื่นไม่ได้รับผล
        $this->assertSame(['2027-03-09', '2027-03-08'], $this->absentDates('emp', '2027-03-01', '2027-03-10'));
        $this->assertContains('2027-03-03', $this->absentDates('empB', '2027-03-01', '2027-03-10'));

        // ล้างซ้ำในช่วงที่ไม่มีแถวแล้ว: นับได้ 0 แต่ยังมีช่วงที่ไม่นับขาดงาน จึงล้างได้
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-08', 'date_to' => '2027-03-09', 'dry_run' => true])->assertOk()
            ->assertJsonPath('data.attendances', 0)->assertJsonPath('data.absence_range', ['from' => '2027-03-08', 'to' => '2027-03-09']);
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-08', 'date_to' => '2027-03-09', 'confirm' => true])->assertOk();
        $this->assertSame([], $this->absentDates('emp', '2027-03-01', '2027-03-10'));
        $this->assertSame([], $this->absentDates('empB', '2027-03-08', '2027-03-09'));
    }

    public function test_ap9_status_filter_or_requests_only_keep_absences(): void
    {
        $this->attend('emp', '2027-03-02', Attendance::LATE);
        $range = ['date_from' => '2027-03-01', 'date_to' => '2027-03-05'];

        // กรองสถานะ = ลบบางแถว · เฉพาะคำขอแก้เวลา = ไม่ลบการลงเวลา → ไม่บันทึกช่วง วันที่ขาดจริงยังนับขาดงาน
        $this->as('sa')->postJson('/api/v1/attendances/purge', $range + ['types' => ['time_corrections'], 'confirm' => true])->assertOk()
            ->assertJsonPath('data.absence_range', null);
        $this->as('sa')->postJson('/api/v1/attendances/purge', $range + ['statuses' => [Attendance::LATE], 'confirm' => true])->assertOk()
            ->assertJsonPath('data.attendances', 1)->assertJsonPath('data.absence_range', null);

        $this->assertDatabaseCount('attendance_purge_ranges', 0);
        $this->assertContains('2027-03-01', $this->absentDates('emp', '2027-03-01', '2027-03-05'));
    }

    public function test_ap10_range_stops_at_purge_date_so_later_days_still_count_absent(): void
    {
        // วันที่สิ้นสุดในอนาคตถูกตัดที่วันที่ล้าง (10 มี.ค.) · ทุกช่วงเวลา = ตั้งแต่แรกถึงวันที่ล้าง
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-08', 'date_to' => '2027-03-20', 'dry_run' => true])->assertOk()
            ->assertJsonPath('data.absence_range', ['from' => '2027-03-08', 'to' => '2027-03-10']);
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-15', 'date_to' => '2027-03-20', 'dry_run' => true])->assertOk()
            ->assertJsonPath('data.absence_range', null);
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['all_dates' => true, 'confirm' => true])->assertOk()
            ->assertJsonPath('data.absence_range', ['from' => null, 'to' => '2027-03-10']);

        // จ. 15 มี.ค.: 11–12 มี.ค. ที่ไม่ได้ลงเวลายังนับขาดงาน วันก่อนหน้าไม่นับ (13–14 เสาร์-อาทิตย์ · 15 วันนี้ก่อนเลิกงาน)
        $this->travelTo(Carbon::parse('2027-03-15 10:00:00', 'Asia/Bangkok'));
        $this->assertSame(['2027-03-12', '2027-03-11'], $this->absentDates('emp', '2027-03-01', '2027-03-15'));
    }

    // ---------- AP11 ล้างใบลาและตัวกรองสถานะขาดงาน / ลา (ผู้ใช้สั่ง 22 ธ.ค. 2569) ----------

    public function test_ap11_leave_filter_deletes_leave_requests_and_returns_quota(): void
    {
        $type = LeaveType::create(['name' => 'ลาทดสอบ', 'name_en' => 'Test leave', 'default_days' => 6, 'max_days' => 6, 'counts_holidays' => false,
            'team_overlap_ok' => true, 'probation_exempt' => true, 'intern_only' => false]);
        $quota = LeaveQuota::create(['employee_id' => $this->employeeId('emp'), 'leave_type_id' => $type->id, 'year' => 2027,
            'entitled_days' => 6, 'used_days' => 2, 'carried_days' => 0, 'source' => 'test']);
        $leave = fn (string $key, string $from, string $to, string $status, ?float $paid = null) => LeaveRequest::forceCreate([
            'employee_id' => $this->employeeId($key), 'leave_type_id' => $type->id, 'start_date' => $from, 'end_date' => $to,
            'period' => 'full', 'days' => 2, 'paid_days' => $paid, 'reason' => 'ทดสอบ', 'status' => $status,
        ]);
        $approved = $leave('emp', '2027-03-03', '2027-03-04', LeaveRequest::APPROVED, 2);
        ApprovalLog::create(['actor_id' => $this->users['sa']->id, 'request_type' => ApprovalLog::TYPE_LEAVE,
            'request_id' => $approved->id, 'action' => ApprovalLog::APPROVE, 'acted_at' => now()]);
        $pending = $leave('emp', '2027-03-05', '2027-03-08', LeaveRequest::PENDING); // มีบางวันในช่วง = ลบทั้งใบ
        $outside = $leave('emp', '2027-03-20', '2027-03-20', LeaveRequest::APPROVED, 1);
        $otherCompany = $leave('empB', '2027-03-03', '2027-03-03', LeaveRequest::APPROVED, 1);
        $late = $this->attend('emp', '2027-03-02', Attendance::LATE);
        $range = ['date_from' => '2027-03-01', 'date_to' => '2027-03-05', 'company_id' => $this->companyA->id];

        // กรองสถานะสายอย่างเดียว ไม่แตะใบลา
        $this->as('sa')->postJson('/api/v1/attendances/purge', $range + ['statuses' => [Attendance::LATE], 'dry_run' => true])->assertOk()
            ->assertJsonPath('data.attendances', 1)->assertJsonPath('data.leave_requests', 0);

        // สถานะลาอย่างเดียว: ลบเฉพาะใบลา ไม่ลบการลงเวลา และไม่บันทึกช่วงขาดงาน
        $this->as('sa')->postJson('/api/v1/attendances/purge', $range + ['statuses' => ['leave'], 'dry_run' => true])->assertOk()
            ->assertJsonPath('data.attendances', 0)->assertJsonPath('data.leave_requests', 2)->assertJsonPath('data.absence_range', null);
        $this->as('sa')->postJson('/api/v1/attendances/purge', $range + ['statuses' => ['leave'], 'confirm' => true])->assertOk()
            ->assertJsonPath('message', 'ล้างข้อมูลการลงเวลาแล้ว 0 รายการ · ใบลา 2 รายการ');

        $this->assertEqualsCanonicalizing([$outside->id, $otherCompany->id], LeaveRequest::pluck('id')->all());
        $this->assertDatabaseMissing('leave_requests', ['id' => $pending->id]);
        $this->assertSame(0, ApprovalLog::where('request_type', ApprovalLog::TYPE_LEAVE)->count());
        // ใบที่อนุมัติแล้วคืนวันรับค่าจ้าง 2 วัน · ใบรออนุมัติยังไม่หักจึงไม่คืน
        $this->assertSame(0.0, $quota->fresh()->used_days);
        $this->assertDatabaseHas('attendances', ['id' => $late->id]);

        // สถานะขาดงานอย่างเดียว: ไม่ลบแถวการลงเวลา แต่บันทึกช่วงที่ไม่นับขาดงาน
        $this->as('sa')->postJson('/api/v1/attendances/purge', $range + ['statuses' => ['absent'], 'confirm' => true])->assertOk()
            ->assertJsonPath('data.attendances', 0)->assertJsonPath('data.absence_range', ['from' => '2027-03-01', 'to' => '2027-03-05']);
        $this->assertDatabaseHas('attendances', ['id' => $late->id]);
        $this->assertSame([], $this->absentDates('emp', '2027-03-01', '2027-03-05'));

        // ไม่กรองสถานะ = ลบใบลาด้วย (ทุกประเภท)
        $this->as('sa')->postJson('/api/v1/attendances/purge', ['date_from' => '2027-03-20', 'date_to' => '2027-03-20', 'dry_run' => true])->assertOk()
            ->assertJsonPath('data.leave_requests', 1);
    }
}
