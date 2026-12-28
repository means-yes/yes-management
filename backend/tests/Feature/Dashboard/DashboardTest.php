<?php

namespace Tests\Feature\Dashboard;

use App\Http\Middleware\DevTimeTravel;
use App\Models\ApprovalLog;
use App\Models\Asset;
use App\Models\AssetRequest;
use App\Models\Attendance;
use App\Models\Company;
use App\Models\EarlyLeaveRequest;
use App\Models\Employee;
use App\Models\EmployeeProfile;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\Holiday;
use App\Models\HolidayCalendar;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Position;
use App\Models\ResignationRequest;
use App\Models\Team;
use App\Models\TimeCorrection;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Route;
use Tests\Feature\Employees\EmployeeTestCase;

/** Feature 12 · Dashboard (สถานะวันนี้ ย้อนหลัง เฝ้าระวังการสาย อันดับการเข้างาน โควตา บุคลากร · test-plan R1, R2, R6, R7, R10, RA3, AR1–AR5) */
class DashboardTest extends EmployeeTestCase
{
    private LeaveType $personalLeave;

    private Team $teamA;

    protected function setUp(): void
    {
        parent::setUp();
        foreach ([
            // ค่าตาม SettingsSeeder (11 ธ.ค. 2569): ลากิจไม่รับค่าจ้างได้ไม่จำกัด · ลาคลอดรับค่าจ้าง 60 สูงสุด 120
            ['name' => 'พักร้อน', 'default_days' => 6, 'max_days' => 6, 'team_overlap_ok' => false],
            ['name' => 'ลากิจ', 'default_days' => 3, 'max_days' => null, 'team_overlap_ok' => false],
            ['name' => 'ลาป่วย', 'default_days' => 30, 'max_days' => 30, 'team_overlap_ok' => true, 'cert_required_days' => 3],
            ['name' => 'ลาคลอด', 'default_days' => 60, 'max_days' => 120, 'team_overlap_ok' => true, 'probation_exempt' => true, 'counts_holidays' => true],
        ] as $type) {
            LeaveType::create($type);
        }
        $this->personalLeave = LeaveType::where('name', 'ลากิจ')->sole();

        // ทีม A: Lead เป็นหัวหน้า และ Employee เป็นสมาชิก · HR, Admin, SA ไม่อยู่ในทีม
        $this->teamA = Team::findOrFail($this->org[$this->companyA->id]['team']);
        $this->teamA->update(['lead_employee_id' => $this->employeeId('lead')]);
        $this->assignOrg('lead', ['team_id' => $this->teamA->id]);
        $this->assignOrg('emp', ['team_id' => $this->teamA->id]);

        $this->travelTo(Carbon::parse('2027-03-10 10:00:00', 'Asia/Bangkok'));
    }

    private function attend(string $key, string $datetime, string $status, ?string $note = null): Attendance
    {
        $at = Carbon::parse($datetime, 'Asia/Bangkok');

        return Attendance::create([
            'employee_id' => $this->employeeId($key), 'work_date' => $at->toDateString(), 'check_in' => $at,
            'status' => $status, 'exception_note' => $note,
        ]);
    }

    private function leave(string $key, string $start, string $end, string $status): LeaveRequest
    {
        return LeaveRequest::create([
            'employee_id' => $this->employeeId($key), 'leave_type_id' => $this->personalLeave->id,
            'start_date' => $start, 'end_date' => $end, 'period' => 'full', 'days' => 1,
            'reason' => 'ธุระส่วนตัว', 'status' => $status,
        ]);
    }

    // ---------- สถานะวันนี้ ----------

    public function test_today_status_counts_each_state_of_own_company(): void
    {
        $this->attend('lead', '2027-03-10 09:20:00', Attendance::ON_TIME);
        $this->attend('emp', '2027-03-10 09:35:00', Attendance::LATE);
        $this->leave('admin', '2027-03-09', '2027-03-11', LeaveRequest::APPROVED);
        $this->leave('hr', '2027-03-10', '2027-03-10', LeaveRequest::PENDING); // ยังไม่อนุมัติ ไม่นับเป็นลา
        $this->attend('empB', '2027-03-10 09:45:00', Attendance::ABSENT_HALF_MORNING); // บริษัทอื่น

        $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()
            ->assertJsonPath('data.today_status.kpi', [
                'total' => 5, 'on_time' => 1, 'late' => 1, 'absent_half_morning' => 0, 'on_leave' => 1, 'not_checked_in' => 2, 'not_required' => 0,
            ])
            ->assertJsonPath('data.today_status.employees.0.status', 'on_time')
            ->assertJsonPath('data.today_status.employees.0.check_in_at', '09:20')
            ->assertJsonPath('data.calendar_year_be', 2570)
            ->assertJsonPath('data.server_date_label', 'พุธ 10 มี.ค. 2570')
            ->assertJsonPath('data.companies', []);
    }

    public function test_ra3_employees_not_required_to_attend_are_listed_apart_from_not_checked_in(): void
    {
        // Work From Home และพนักงานที่ยกเว้นการลงเวลาแสดงแยก ไม่นับใน total และยังไม่ลงเวลา (23 ธ.ค. 2569 เดิมไม่แสดงเลย)
        $this->assignOrg('sa', ['work_place' => 'wfh']);
        $this->assignOrg('hr', ['require_attendance' => false]);
        $this->attend('lead', '2027-03-10 09:20:00', Attendance::ON_TIME);
        $this->attend('emp', '2027-03-10 09:35:00', Attendance::LATE);
        $this->leave('admin', '2027-03-09', '2027-03-11', LeaveRequest::APPROVED);

        $response = $this->as('admin')->getJson('/api/v1/dashboard/admin')->assertOk()
            ->assertJsonPath('data.today_status.kpi', [
                'total' => 3, 'on_time' => 1, 'late' => 1, 'absent_half_morning' => 0, 'on_leave' => 1, 'not_checked_in' => 0, 'not_required' => 2,
            ]);
        $this->assertEqualsCanonicalizing(
            [$this->employeeId('sa'), $this->employeeId('hr')],
            collect($response->json('data.today_status.employees'))->where('status', 'not_required')->pluck('id')->all(),
        );
        // หน้าแรกใช้ตัวเลขชุดเดียวกัน: total ยังเป็นเฉพาะคนที่ต้องลงเวลา
        $this->as('emp')->getJson('/api/v1/dashboard/personal')->assertOk()
            ->assertJsonPath('data.overview.total', 3)->assertJsonPath('data.overview.not_checked_in', 0);

        // แถวการลงเวลาที่มีก่อนถูกยกเว้นยังนับตามปกติ
        $this->attend('hr', '2027-03-10 09:25:00', Attendance::ON_TIME);
        $this->as('admin')->getJson('/api/v1/dashboard/admin')->assertOk()
            ->assertJsonPath('data.today_status.kpi.total', 4)
            ->assertJsonPath('data.today_status.kpi.on_time', 2)
            ->assertJsonPath('data.today_status.kpi.not_required', 1);
    }

    public function test_ue1_upcoming_items_are_sorted_by_nearest_and_scoped_to_company(): void
    {
        foreach ([$this->companyA->id => 'วันหยุดทดสอบ', $this->companyB->id => 'วันหยุดบริษัทอื่น'] as $companyId => $name) {
            $calendar = HolidayCalendar::create(['company_id' => $companyId, 'name' => 'ปฏิทินทดสอบ', 'year' => 2027, 'status' => HolidayCalendar::ACTIVE]);
            Holiday::create(['calendar_id' => $calendar->id, 'holiday_date' => '2027-03-13', 'name' => $name, 'type' => 'company', 'source' => Holiday::SOURCE_MANUAL]);
        }
        // วันนี้ 10 มี.ค.: เกิดวันนี้และปลายเดือนแสดง · ผ่านไปแล้วและเดือนถัดไปไม่แสดง
        foreach (['1998-03-31', '1995-03-10', '1996-03-09', '1997-04-01'] as $birth) {
            $this->createEmployee('hr', null, ['profile' => ['birth_date' => $birth]]);
        }

        $items = collect($this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()
            ->assertJsonPath('data.upcoming_items.1', [
                'type' => 'holiday', 'title' => 'วันหยุดทดสอบ', 'date' => '2027-03-13', 'date_label' => '13 มี.ค. 2570', 'in_days' => 3,
            ])->json('data.upcoming_items'));

        $this->assertSame([['birthday', '2027-03-10', 0], ['holiday', '2027-03-13', 3], ['birthday', '2027-03-31', 21]],
            $items->map(fn (array $i) => [$i['type'], $i['date'], $i['in_days']])->all());
    }

    /** UE2: หน้าแรกส่วนตัวแสดงวันหยุดของตนเองและวันเกิดเฉพาะคนในทีม (28 ธ.ค. 2569) */
    public function test_ue2_personal_upcoming_items_show_own_holiday_and_teammate_birthdays_only(): void
    {
        $calendar = HolidayCalendar::create(['company_id' => $this->companyA->id, 'name' => 'ปฏิทินทดสอบ', 'year' => 2027, 'status' => HolidayCalendar::ACTIVE]);
        Holiday::create(['calendar_id' => $calendar->id, 'holiday_date' => '2027-03-13', 'name' => 'วันหยุดทดสอบ', 'type' => 'company', 'source' => Holiday::SOURCE_MANUAL]);
        Employment::updateOrCreate(['employee_id' => $this->employeeId('emp')], [
            'employee_type' => 'permanent', 'employment_type' => 'monthly', 'manpower_type' => 'new',
            'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00', 'calendar_id' => $calendar->id,
        ]);

        // Lead อยู่ทีมเดียวกับ Employee · HR และ Admin ไม่มีทีม
        foreach (['lead' => '1990-03-12', 'emp' => '1995-03-11', 'hr' => '1992-03-11', 'admin' => '1991-03-20'] as $key => $birth) {
            EmployeeProfile::updateOrCreate(['employee_id' => $this->employeeId($key)], [
                'nationality_type' => 'thai', 'title_prefix' => 'นาย', 'first_name_th' => 'ทดสอบ', 'last_name_th' => $key,
                'first_name_en' => 'Test', 'last_name_en' => $key, 'birth_date' => $birth, 'gender' => 'male',
            ]);
        }
        $items = fn (string $key) => collect($this->as($key)->getJson('/api/v1/dashboard/personal')->assertOk()->json('data.upcoming_items'));

        $this->assertSame([['birthday', '2027-03-12', 2], ['holiday', '2027-03-13', 3]],
            $items('emp')->map(fn (array $i) => [$i['type'], $i['date'], $i['in_days']])->all());
        $this->assertSame($this->employeeId('lead'), $items('emp')->first()['employee_id']);
        $this->assertStringNotContainsString('1990', json_encode($items('emp')->all()));
        $this->assertSame([$this->employeeId('emp')], $items('lead')->where('type', 'birthday')->pluck('employee_id')->all());
        $this->assertSame([], $items('hr')->where('type', 'birthday')->all());
    }

    public function test_ra5_not_required_filter_leave_and_team_where_nobody_attends(): void
    {
        // ทั้งทีมไม่ต้องลงเวลา โดย emp มีใบลาอนุมัติแล้ว · HR ต้องลงเวลาแต่ยังไม่ลง
        $this->assignOrg('lead', ['team_id' => $this->teamA->id, 'work_place' => 'wfh']);
        $this->assignOrg('emp', ['team_id' => $this->teamA->id, 'require_attendance' => false]);
        $this->leave('emp', '2027-03-10', '2027-03-10', LeaveRequest::APPROVED);

        $response = $this->as('hr')->getJson('/api/v1/dashboard/admin?status_filter=not_required')->assertOk()
            ->assertJsonPath('data.today_status.kpi.total', 3)
            ->assertJsonPath('data.today_status.kpi.on_leave', 0)
            ->assertJsonPath('data.today_status.kpi.not_checked_in', 3)
            ->assertJsonPath('data.today_status.kpi.not_required', 2)
            ->assertJsonCount(2, 'data.today_status.employees');
        // รายชื่อบอกว่าใครเป็น Work From Home (อีกคนยกเว้นการลงเวลา)
        $this->assertEquals(
            [$this->employeeId('lead') => true, $this->employeeId('emp') => false],
            collect($response->json('data.today_status.employees'))->pluck('is_wfh', 'id')->all(),
        );
        $team = collect($response->json('data.today_status.teams'))->firstWhere('team_id', $this->teamA->id);
        $this->assertSame([0, 0, 2], [$team['total'], $team['not_checked_in'], $team['not_required']]);

        $waiting = $this->as('hr')->getJson('/api/v1/dashboard/admin?status_filter=not_checked_in')->assertOk()->json('data.today_status.employees');
        $this->assertEqualsCanonicalizing([$this->employeeId('hr'), $this->employeeId('admin'), $this->employeeId('sa')], array_column($waiting, 'id'));
    }

    public function test_exempted_late_counts_as_on_time_and_status_filter_limits_list(): void
    {
        $this->attend('emp', '2027-03-10 09:35:00', Attendance::LATE, 'รถไฟฟ้าขัดข้อง');
        $this->attend('lead', '2027-03-10 09:36:00', Attendance::LATE);

        $response = $this->as('hr')->getJson('/api/v1/dashboard/admin?status_filter=late')->assertOk()
            ->assertJsonPath('data.today_status.kpi.on_time', 1)
            ->assertJsonPath('data.today_status.kpi.late', 1)
            ->assertJsonCount(1, 'data.today_status.employees')
            ->assertJsonPath('data.today_status.employees.0.id', $this->employeeId('lead'));

        $team = collect($response->json('data.today_status.teams'))->firstWhere('team_id', $this->teamA->id);
        $this->assertSame(2, $team['total']);
        $this->assertSame($this->teamA->name, $team['team_name']);
    }

    public function test_resigned_employee_is_not_in_today_status(): void
    {
        Employee::whereKey($this->employeeId('emp'))->update(['status' => Employee::STATUS_RESIGNED]);

        $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()
            ->assertJsonPath('data.today_status.kpi.total', 4)
            ->assertJsonPath('data.workforce.active', 4)
            ->assertJsonPath('data.workforce.resigned', 1);
    }

    // ---------- สิทธิ์ (ADR-0006) ----------

    public function test_r1_r10_employee_cannot_open_admin_dashboard(): void
    {
        $this->as('emp')->getJson('/api/v1/dashboard/admin')->assertForbidden();
    }

    public function test_r2_hr_requesting_other_company_gets_404(): void
    {
        $this->as('hr')->getJson("/api/v1/dashboard/admin?company_id={$this->companyB->id}")->assertNotFound()
            ->assertJsonPath('code', 'COMPANY_NOT_FOUND');
        $this->as('hr')->getJson('/api/v1/dashboard/admin?team_id='.$this->org[$this->companyB->id]['team'])->assertNotFound();
    }

    public function test_super_admin_sees_both_companies_or_selected_one(): void
    {
        $this->as('sa')->getJson('/api/v1/dashboard/admin')->assertOk()
            ->assertJsonPath('data.today_status.kpi.total', 7)
            ->assertJsonCount(2, 'data.companies');

        $this->as('sa')->getJson("/api/v1/dashboard/admin?company_id={$this->companyB->id}")->assertOk()
            ->assertJsonPath('data.today_status.kpi.total', 2)
            ->assertJsonPath('data.scope.company_id', $this->companyB->id);
    }

    public function test_r7_lead_sees_only_own_team_without_workforce_or_action_center(): void
    {
        $response = $this->as('lead')->getJson('/api/v1/dashboard/admin')->assertOk()
            ->assertJsonPath('data.today_status.kpi.total', 2)
            ->assertJsonPath('data.workforce', null)
            ->assertJsonPath('data.action_center', []);

        $this->assertEqualsCanonicalizing(
            [$this->employeeId('lead'), $this->employeeId('emp')],
            collect($response->json('data.leave_quotas'))->pluck('employee_id')->all(),
        );
    }

    public function test_r6_lead_requesting_other_team_or_person_gets_404(): void
    {
        $other = Team::factory()->create(['company_id' => $this->companyA->id]);

        $this->as('lead')->getJson("/api/v1/dashboard/admin?team_id={$other->id}")->assertNotFound()
            ->assertJsonPath('code', 'TEAM_NOT_FOUND');
        $this->as('lead')->getJson('/api/v1/dashboard/admin?chart_scope=person&employee_id='.$this->employeeId('hr'))->assertNotFound();
    }

    public function test_invalid_filters_are_rejected(): void
    {
        $this->as('hr')->getJson('/api/v1/dashboard/admin?period_months=5&chart_scope=x&status_filter=y')
            ->assertStatus(422)->assertJsonValidationErrors(['period_months', 'chart_scope', 'status_filter']);
    }

    // ---------- กติกาอ่านจากฐานข้อมูล ----------

    public function test_rules_and_watchlist_follow_system_setting(): void
    {
        $this->attend('emp', '2027-02-01 09:35:00', Attendance::LATE);
        $this->attend('emp', '2027-03-01 09:36:00', Attendance::LATE);
        $this->attend('emp', '2027-03-02 09:37:00', Attendance::LATE, 'เหตุสุดวิสัย'); // ยกเว้นแล้ว ไม่นับ
        $this->attend('lead', '2027-03-03 09:31:00', Attendance::LATE);
        $this->attend('lead', '2026-12-03 09:31:00', Attendance::LATE); // ปีก่อน ไม่นับ

        // เกณฑ์ 3 ครั้ง: แสดงคนที่สายตั้งแต่ 2 ครั้ง
        $response = $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()
            // late_cutoff_time = เวลาแรกที่นับขาดครึ่งเช้าจริง (ชุดเทสต์ไม่ตั้งช่วงผ่อนผัน = เกิน 09:40:00 · 22 ธ.ค. 2569)
            ->assertJsonPath('data.rules', ['work_in_time' => '09:30', 'late_cutoff_time' => '09:40:01', 'late_threshold_count' => 3])
            ->assertJsonCount(1, 'data.watchlist')
            ->assertJsonPath('data.watchlist.0.employee_id', $this->employeeId('emp'))
            ->assertJsonPath('data.watchlist.0.late_count', 2)
            ->assertJsonCount(3, 'data.watchlist.0.records')
            ->assertJsonPath('data.watchlist.0.records.0.date_label', 'อ. 2 มี.ค. 2570')
            ->assertJsonPath('data.watchlist.0.records.0.is_exempted', true);
        $this->assertSame('09:37 น.', $response->json('data.watchlist.0.records.0.check_in_at'));

        // Super admin แก้เกณฑ์เป็น 2 ครั้ง มีผลทันที: แสดงคนที่สายตั้งแต่ 1 ครั้ง
        $this->configure($this->companyA, ['late_count_limit' => 2, 'late_threshold' => '09:45:00', 'late_grace_seconds' => 59]);
        $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()
            ->assertJsonPath('data.rules.late_threshold_count', 2)
            ->assertJsonPath('data.rules.late_cutoff_time', '09:46')
            ->assertJsonCount(2, 'data.watchlist')
            ->assertJsonPath('data.watchlist.0.late_count', 2)
            ->assertJsonPath('data.watchlist.0.converted_absences', 1);
    }

    // ---------- สรุปอันดับการเข้างาน (test-plan AR1–AR5) ----------

    /** @return list<array{0: int, 1: int|string}> คู่ [employee_id, ค่าที่ต้องการ] ของแต่ละอันดับ */
    private function ranking(array $rows, string $field): array
    {
        return array_map(fn (array $r) => [$r['employee_id'], $r[$field]], $rows);
    }

    public function test_ar1_daily_ranking_orders_by_check_in_time_and_skips_exempt_and_other_company(): void
    {
        $this->attend('sa', '2027-03-10 09:10:00', Attendance::ON_TIME);
        $this->attend('lead', '2027-03-10 09:20:00', Attendance::ON_TIME);
        $this->attend('emp', '2027-03-10 09:35:00', Attendance::LATE);
        $this->attend('admin', '2027-03-10 09:45:00', Attendance::ABSENT_HALF_MORNING);
        $this->attend('hr', '2027-03-10 09:36:00', Attendance::LATE, 'เหตุสุดวิสัย'); // ยกเว้นแล้ว ไม่นับ
        $this->attend('empB', '2027-03-10 09:00:00', Attendance::ON_TIME); // บริษัทอื่น
        $this->attend('emp', '2027-03-09 09:05:00', Attendance::ON_TIME); // เมื่อวาน ไม่อยู่ในรายวัน

        $day = $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()->json('data.attendance_ranking.day');

        $this->assertSame(['2027-03-10', '2027-03-10'], [$day['from'], $day['to']]);
        $this->assertSame([[$this->employeeId('sa'), '09:10'], [$this->employeeId('lead'), '09:20']], $this->ranking($day['early'], 'check_in_at'));
        // มาสายเรียงสายสุดก่อน และรวมขาดครึ่งเช้า
        $this->assertSame([[$this->employeeId('admin'), '09:45'], [$this->employeeId('emp'), '09:35']], $this->ranking($day['late'], 'check_in_at'));
        $this->assertSame([Attendance::ABSENT_HALF_MORNING, 1], [$day['late'][0]['status'], $day['late'][0]['count']]);
        $this->assertSame($this->teamA->name, $day['late'][1]['team_name']);
    }

    public function test_ar2_weekly_and_monthly_count_per_person_and_break_ties_by_average_time(): void
    {
        // 10 มี.ค. 2570 เป็นวันพุธ: สัปดาห์เริ่ม 8 มี.ค. · เดือนเริ่ม 1 มี.ค.
        foreach (['2027-03-08 09:35:00', '2027-03-09 09:38:00', '2027-03-10 09:32:00', '2027-03-01 09:31:00', '2027-02-26 09:33:00'] as $at) {
            $this->attend('emp', $at, Attendance::LATE);
        }
        $this->attend('lead', '2027-03-09 09:50:00', Attendance::ABSENT_HALF_MORNING);
        $this->attend('lead', '2027-03-02 09:34:00', Attendance::LATE, 'ยกเว้น'); // ยกเว้นแล้ว ไม่นับ
        $this->attend('sa', '2027-03-08 09:10:00', Attendance::ON_TIME);
        $this->attend('sa', '2027-03-09 09:20:00', Attendance::ON_TIME);
        $this->attend('admin', '2027-03-08 09:00:00', Attendance::ON_TIME);
        $this->attend('admin', '2027-03-10 09:10:00', Attendance::ON_TIME);
        $this->attend('admin', '2027-03-01 09:00:00', Attendance::ON_TIME);
        $this->attend('hr', '2027-03-07 09:00:00', Attendance::ON_TIME); // วันอาทิตย์ของสัปดาห์ก่อน นับเฉพาะรายเดือน

        $ranking = $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()->json('data.attendance_ranking');

        $this->assertSame('2027-03-08', $ranking['week']['from']);
        // admin กับ sa มา 2 ครั้งเท่ากัน · admin เฉลี่ย 09:05 เช้ากว่า sa 09:15 จึงขึ้นก่อน
        $this->assertSame([[$this->employeeId('admin'), 2], [$this->employeeId('sa'), 2]], $this->ranking($ranking['week']['early'], 'count'));
        $this->assertSame(['09:05', '09:15'], array_column($ranking['week']['early'], 'avg_check_in'));
        $this->assertSame([[$this->employeeId('emp'), 3], [$this->employeeId('lead'), 1]], $this->ranking($ranking['week']['late'], 'count'));
        $this->assertSame('09:35', $ranking['week']['late'][0]['avg_check_in']);

        $this->assertSame('2027-03-01', $ranking['month']['from']);
        $this->assertSame([[$this->employeeId('admin'), 3], [$this->employeeId('sa'), 2], [$this->employeeId('hr'), 1]], $this->ranking($ranking['month']['early'], 'count'));
        $this->assertSame([[$this->employeeId('emp'), 4], [$this->employeeId('lead'), 1]], $this->ranking($ranking['month']['late'], 'count'));
        $this->assertSame('09:34', $ranking['month']['late'][0]['avg_check_in']);
    }

    public function test_ar3_ranking_shows_at_most_ten_people(): void
    {
        $ids = array_map(fn (string $key) => $this->employeeId($key), ['sa', 'admin', 'hr', 'lead', 'emp', 'hrB', 'empB']);
        for ($i = 0; $i < 5; $i++) {
            $ids[] = $this->createEmployee()->id;
        }
        foreach ($ids as $i => $id) {
            Attendance::create([
                'employee_id' => $id, 'work_date' => '2027-03-10', 'status' => Attendance::ON_TIME,
                'check_in' => Carbon::parse(sprintf('2027-03-10 09:%02d:00', $i + 1), 'Asia/Bangkok'),
            ]);
        }

        $early = $this->as('sa')->getJson('/api/v1/dashboard/admin')->assertOk()->json('data.attendance_ranking.day.early');

        $this->assertSame(array_slice($ids, 0, 10), array_column($early, 'employee_id'));
    }

    public function test_ar4_ranking_ends_on_selected_past_date_and_week_can_cross_month_and_year(): void
    {
        $this->attend('emp', '2027-03-08 09:35:00', Attendance::LATE);
        $this->attend('emp', '2027-03-09 09:36:00', Attendance::LATE); // หลังวันที่เลือก ไม่นับ
        $this->attend('emp', '2027-03-01 09:31:00', Attendance::LATE);

        $ranking = $this->as('hr')->getJson('/api/v1/dashboard/admin?date=2027-03-08')->assertOk()->json('data.attendance_ranking');
        $this->assertSame([[$this->employeeId('emp'), '09:35']], $this->ranking($ranking['day']['late'], 'check_in_at'));
        $this->assertSame(['2027-03-08', '2027-03-08', 1], [$ranking['week']['from'], $ranking['week']['to'], $ranking['week']['late'][0]['count']]);
        $this->assertSame(2, $ranking['month']['late'][0]['count']);

        // 1 ม.ค. 2570 เป็นวันศุกร์: สัปดาห์เริ่ม 28 ธ.ค. 2569 จึงนับวันของปีก่อน แต่รายเดือนเริ่ม 1 ม.ค.
        $this->attend('emp', '2026-12-29 09:33:00', Attendance::LATE);
        $ranking = $this->as('hr')->getJson('/api/v1/dashboard/admin?date=2027-01-01')->assertOk()->json('data.attendance_ranking');
        $this->assertSame(['2026-12-28', 1], [$ranking['week']['from'], $ranking['week']['late'][0]['count']]);
        $this->assertSame(['2027-01-01', []], [$ranking['month']['from'], $ranking['month']['late']]);
    }

    public function test_ar5_lead_ranking_covers_only_own_team(): void
    {
        $this->attend('sa', '2027-03-10 09:00:00', Attendance::ON_TIME);
        $this->attend('hr', '2027-03-10 09:39:00', Attendance::LATE);
        $this->attend('lead', '2027-03-10 09:20:00', Attendance::ON_TIME);
        $this->attend('emp', '2027-03-10 09:35:00', Attendance::LATE);

        $day = $this->as('lead')->getJson('/api/v1/dashboard/admin')->assertOk()->json('data.attendance_ranking.day');

        $this->assertSame([$this->employeeId('lead')], array_column($day['early'], 'employee_id'));
        $this->assertSame([$this->employeeId('emp')], array_column($day['late'], 'employee_id'));
    }

    // ---------- ดูย้อนหลัง ----------

    public function test_history_on_time_rate_per_month(): void
    {
        $this->attend('emp', '2027-02-01 09:20:00', Attendance::ON_TIME);
        $this->attend('emp', '2027-02-02 09:35:00', Attendance::LATE);
        $this->attend('lead', '2027-03-01 09:35:00', Attendance::LATE, 'ยกเว้น');
        $this->attend('lead', '2026-12-01 09:20:00', Attendance::ON_TIME); // นอกช่วง 3 เดือน

        $this->as('hr')->getJson('/api/v1/dashboard/admin?period_months=3')->assertOk()
            ->assertJsonCount(3, 'data.history')
            ->assertJsonPath('data.history.0', ['month' => '2027-01', 'month_label' => 'ม.ค.', 'attendance_rate' => 0, 'records' => 0])
            ->assertJsonPath('data.history.1.attendance_rate', 50)
            ->assertJsonPath('data.history.2.attendance_rate', 100);

        // รายบุคคลของตนเอง (HR ไม่มีการลงเวลา)
        $this->as('hr')->getJson('/api/v1/dashboard/admin?period_months=3&chart_scope=person')->assertOk()
            ->assertJsonPath('data.history.1.records', 0);
        // รายบุคคลของพนักงานที่เลือก
        $this->as('hr')->getJson('/api/v1/dashboard/admin?period_months=3&chart_scope=person&employee_id='.$this->employeeId('emp'))
            ->assertOk()->assertJsonPath('data.history.1.records', 2);
    }

    public function test_hd1_one_month_history_is_daily_and_skips_days_without_records(): void
    {
        $this->attend('emp', '2027-02-26 09:20:00', Attendance::ON_TIME); // เดือนก่อน ไม่นับ
        $this->attend('lead', '2027-03-10 09:35:00', Attendance::LATE);
        $this->attend('emp', '2027-03-01 09:20:00', Attendance::ON_TIME);
        $this->attend('lead', '2027-03-01 09:35:00', Attendance::LATE);
        $this->attend('emp', '2027-03-03 09:35:00', Attendance::LATE, 'ยกเว้น');

        $this->as('hr')->getJson('/api/v1/dashboard/admin?period_months=1')->assertOk()
            ->assertJsonPath('data.scope.period_months', 1)
            ->assertJsonPath('data.history', [
                ['month' => '2027-03', 'date' => '2027-03-01', 'month_label' => '1 มี.ค.', 'attendance_rate' => 50, 'records' => 2],
                ['month' => '2027-03', 'date' => '2027-03-03', 'month_label' => '3 มี.ค.', 'attendance_rate' => 100, 'records' => 1],
                ['month' => '2027-03', 'date' => '2027-03-10', 'month_label' => '10 มี.ค.', 'attendance_rate' => 0, 'records' => 1],
            ]);
    }

    public function test_hd2_one_month_history_is_empty_without_records_this_month(): void
    {
        $this->attend('emp', '2027-02-26 09:20:00', Attendance::ON_TIME);

        $this->as('hr')->getJson('/api/v1/dashboard/admin?period_months=1')->assertOk()->assertJsonPath('data.history', []);
    }

    public function test_hd3_chart_and_watchlist_end_on_selected_date(): void
    {
        foreach (['2027-02-08', '2027-02-09', '2027-02-10', '2027-03-10'] as $day) {
            $this->attend('emp', "{$day} 09:35:00", Attendance::LATE);
        }

        $past = $this->as('hr')->getJson('/api/v1/dashboard/admin?date=2027-02-09')->assertOk()
            ->assertJsonPath('data.watchlist.0.late_count', 2);
        $this->assertSame(['2027-02-08', '2027-02-09'], array_column($past->json('data.history'), 'date'));

        $this->as('hr')->getJson('/api/v1/dashboard/admin?date=2027-02-09&period_months=3')
            ->assertJsonPath('data.history.2.month', '2027-02')->assertJsonPath('data.history.2.records', 2);
        // ไม่ส่งช่วงเวลา = 1 เดือน
        $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertJsonPath('data.watchlist.0.late_count', 4)
            ->assertJsonPath('data.scope.period_months', 1);
    }

    public function test_hd4_chart_team_filters_only_the_chart(): void
    {
        foreach (['2027-03-08', '2027-03-09', '2027-03-10'] as $day) {
            $this->attend('hr', "{$day} 09:35:00", Attendance::LATE); // HR อยู่นอกทีม A
            $this->attend('emp', "{$day} 09:35:00", Attendance::LATE);
        }
        $url = '/api/v1/dashboard/admin?chart_scope=all';

        $all = $this->as('hr')->getJson($url)->assertOk()->assertJsonPath('data.history.0.records', 2);
        $team = $this->as('hr')->getJson("{$url}&chart_team_id={$this->teamA->id}")->assertOk()
            ->assertJsonPath('data.history.0.records', 1);
        foreach (['today_status', 'watchlist', 'leave_quotas', 'workforce'] as $section) {
            $this->assertSame($all->json("data.{$section}"), $team->json("data.{$section}"));
        }

        // ทีมนอกบริษัทที่เลือก หรือทีมที่ Lead ไม่ได้ดูแล ขอไม่ได้
        $same = Team::factory()->create(['company_id' => $this->companyA->id]);
        $other = Team::factory()->create(['company_id' => $this->companyB->id]);
        $this->as('hr')->getJson("{$url}&chart_team_id={$other->id}")->assertNotFound()->assertJsonPath('code', 'TEAM_NOT_FOUND');
        $this->as('sa')->getJson("{$url}&company_ids[]={$this->companyA->id}&chart_team_id={$other->id}")->assertNotFound();
        $this->as('lead')->getJson("{$url}&chart_team_id={$same->id}")->assertNotFound();
    }

    public function test_history_excludes_resigned_by_default(): void
    {
        $this->attend('emp', '2027-02-02 09:35:00', Attendance::LATE);
        $this->attend('lead', '2027-02-01 09:20:00', Attendance::ON_TIME);
        Employee::whereKey($this->employeeId('emp'))->update(['status' => Employee::STATUS_RESIGNED]);

        $this->as('hr')->getJson('/api/v1/dashboard/admin?period_months=3')->assertJsonPath('data.history.1.attendance_rate', 100);
        $this->as('hr')->getJson('/api/v1/dashboard/admin?period_months=3&include_resigned=1')->assertJsonPath('data.history.1.attendance_rate', 50);
    }

    // ---------- โควตา และสิ่งที่ต้องจัดการ ----------

    public function test_leave_quota_table_uses_feature6_quota(): void
    {
        $response = $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk();
        $row = collect($response->json('data.leave_quotas'))->firstWhere('employee_id', $this->employeeId('emp'));

        $this->assertSame('EMP', $row['role']);
        $this->assertSame('active', $row['eligibility_status']);
        // entitled / used / remaining = วันรับค่าจ้าง · max / max_remaining รวมลาไม่รับค่าจ้าง (null = ไม่จำกัด)
        $this->assertEquals(['entitled' => 3, 'used' => 0, 'remaining' => 3, 'max' => null, 'unpaid_used' => 0, 'max_remaining' => null, 'allows_unpaid' => true], $row['personal']);
        $this->assertEquals([60, 120, true], [$row['maternity']['entitled'], $row['maternity']['max'], $row['maternity']['allows_unpaid']]);
        // ไม่ได้อยู่ระหว่างทดลองงาน: พักร้อนได้เต็มจำนวนทันที (กติกา 18 ธ.ค. 2569) · max_days = default_days จึงไม่มีลาไม่รับค่าจ้าง
        $this->assertEquals([6, 6, false], [$row['annual']['entitled'], $row['annual']['max'], $row['annual']['allows_unpaid']]);
        $this->assertCount(4, $row['quotas']);
        // เรียงตามสิทธิ์ role จากสูงไปต่ำ
        $this->assertSame('SA', $response->json('data.leave_quotas.0.role'));
    }

    /** DP1 รายการรายคนของ Dashboard ส่งชื่อตำแหน่งให้คอลัมน์ "ตำแหน่ง · Role" (ไม่มีตำแหน่ง = null) */
    public function test_dp1_person_rows_send_position_name(): void
    {
        $position = Position::create(['company_id' => $this->companyA->id, 'name' => 'นักพัฒนาระบบ']);
        Employee::findOrFail($this->employeeId('emp'))->org->update(['position_id' => $position->id]);

        $rows = collect($this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()->json('data.leave_quotas'));
        $this->assertSame('นักพัฒนาระบบ', $rows->firstWhere('employee_id', $this->employeeId('emp'))['position_name']);
        $this->assertNull($rows->firstWhere('employee_id', $this->employeeId('lead'))['position_name']);
    }

    public function test_action_center_shows_pending_approvals_only_to_super_admin(): void
    {
        $this->leave('emp', '2027-03-15', '2027-03-15', LeaveRequest::PENDING);
        $attendance = $this->attend('lead', '2027-03-09 09:35:00', Attendance::LATE);
        TimeCorrection::create(['attendance_id' => $attendance->id, 'new_check_in' => '2027-03-09 09:25:00', 'reason' => '[ลืม] ทดสอบ', 'status' => TimeCorrection::PENDING]);

        $this->as('sa')->getJson('/api/v1/dashboard/admin')->assertOk()
            ->assertJsonPath('data.action_center.0.id', 'pending-leaves')
            ->assertJsonPath('data.action_center.0.count', 1)
            ->assertJsonPath('data.action_center.1.id', 'pending-time-corrections')
            ->assertJsonPath('data.action_center.1.count', 1);

        $ids = collect($this->as('hr')->getJson('/api/v1/dashboard/admin')->json('data.action_center'))->pluck('id');
        $this->assertNotContains('pending-leaves', $ids);
        $this->assertNotContains('pending-time-corrections', $ids);
    }

    // ---------- ดูวันย้อนหลังและหลายบริษัท ----------

    public function test_past_date_shows_status_of_that_day_and_data_date(): void
    {
        $this->attend('emp', '2027-03-08 09:35:00', Attendance::LATE);
        $this->attend('emp', '2027-03-10 09:20:00', Attendance::ON_TIME);

        $this->as('hr')->getJson('/api/v1/dashboard/admin?date=2027-03-08')->assertOk()
            ->assertJsonPath('data.as_of_date', '2027-03-08')
            ->assertJsonPath('data.as_of_date_label', 'จันทร์ 8 มี.ค. 2570')
            ->assertJsonPath('data.is_today', false)
            ->assertJsonPath('data.generated_at', now()->toIso8601String())
            ->assertJsonPath('data.today_status.kpi.late', 1)
            ->assertJsonPath('data.today_status.kpi.on_time', 0);

        $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()
            ->assertJsonPath('data.as_of_date', '2027-03-10')
            ->assertJsonPath('data.is_today', true)
            ->assertJsonPath('data.today_status.kpi.on_time', 1);
    }

    public function test_future_date_is_rejected(): void
    {
        $this->as('hr')->getJson('/api/v1/dashboard/admin?date=2027-03-11')
            ->assertStatus(422)->assertJsonValidationErrors(['date' => 'ดูข้อมูลได้ถึงวันนี้เท่านั้น']);
    }

    public function test_past_date_counts_employee_who_resigned_later(): void
    {
        $id = $this->employeeId('emp');
        EmploymentPeriod::create(['employee_id' => $id, 'company_id' => $this->companyA->id, 'start_date' => '2026-01-05', 'end_date' => '2027-03-09', 'end_reason' => 'resigned']);
        Employee::whereKey($id)->update(['status' => Employee::STATUS_RESIGNED]);

        $this->as('hr')->getJson('/api/v1/dashboard/admin?date=2027-03-08')->assertJsonPath('data.today_status.kpi.total', 5);
        $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertJsonPath('data.today_status.kpi.total', 4);
    }

    public function test_super_admin_can_select_several_companies(): void
    {
        Company::factory()->create(['name' => 'บริษัท ซี จำกัด']); // บริษัทที่ไม่ได้เลือกต้องไม่ถูกนับ
        $ids = [$this->companyA->id, $this->companyB->id];

        $this->as('sa')->getJson('/api/v1/dashboard/admin?'.http_build_query(['company_ids' => $ids]))->assertOk()
            ->assertJsonPath('data.today_status.kpi.total', 7)
            ->assertJsonPath('data.scope.company_ids', $ids)
            ->assertJsonPath('data.scope.all_companies', false)
            ->assertJsonCount(3, 'data.companies');

        $this->as('sa')->getJson('/api/v1/dashboard/admin?'.http_build_query(['company_ids' => [$this->companyB->id]]))
            ->assertJsonPath('data.today_status.kpi.total', 2)
            ->assertJsonPath('data.scope.company_id', $this->companyB->id);
    }

    public function test_r2_hr_cannot_add_other_company_to_company_ids(): void
    {
        $this->as('hr')->getJson('/api/v1/dashboard/admin?'.http_build_query(['company_ids' => [$this->companyA->id, $this->companyB->id]]))
            ->assertNotFound()->assertJsonPath('code', 'COMPANY_NOT_FOUND');
    }

    // ---------- เครื่องมือทดสอบตอนพัฒนา ----------

    public function test_dashboard_routes_follow_dev_time_like_attendance_routes(): void
    {
        // ตอนพัฒนา Dashboard ต้องใช้เวลาทดสอบเดียวกับหน้าลงเวลา มิฉะนั้นการลงเวลาที่ทำด้วยเวลาทดสอบจะไม่ขึ้นใน Dashboard
        foreach (['api.v1.dashboard.personal', 'api.v1.dashboard.admin', 'api.v1.attendances.check-in'] as $name) {
            $this->assertContains(DevTimeTravel::class, Route::getRoutes()->getByName($name)->gatherMiddleware(), $name);
        }
    }

    public function test_dev_time_header_is_ignored_outside_local(): void
    {
        $this->attend('emp', '2027-03-10 09:35:00', Attendance::LATE);

        $this->as('hr')->withHeader('X-Dev-Now', '2027-03-11 10:00:00')->getJson('/api/v1/dashboard/admin')->assertOk()
            ->assertJsonPath('data.server_date', '2027-03-10')
            ->assertJsonPath('data.today_status.kpi.late', 1);
    }

    public function test_workforce_includes_asset_overview_and_pending_asset_requests(): void
    {
        $base = ['company_id' => $this->companyA->id, 'type' => 'laptop', 'condition' => 'ดี'];
        $free = Asset::create($base + ['asset_code' => 'D-1', 'name' => 'A', 'status' => Asset::AVAILABLE]);
        Asset::create($base + ['asset_code' => 'D-2', 'name' => 'B', 'status' => Asset::IN_USE, 'holder_id' => $this->employeeId('emp'), 'warranty_end' => '2027-03-20']);
        Asset::create($base + ['asset_code' => 'D-3', 'name' => 'C', 'status' => Asset::RETIRED]);
        Asset::create(['company_id' => $this->companyB->id] + $base + ['asset_code' => 'D-4', 'name' => 'D', 'status' => Asset::AVAILABLE]);
        AssetRequest::create(['asset_id' => $free->id, 'employee_id' => $this->employeeId('lead'), 'type' => AssetRequest::BORROW, 'reason' => 'ใช้งาน', 'status' => AssetRequest::PENDING]);

        $response = $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk()
            ->assertJsonPath('data.workforce.assets', ['total' => 3, 'available' => 1, 'in_use' => 1, 'repair' => 0, 'retired' => 1, 'warranty_soon' => 1]);
        $item = collect($response->json('data.action_center'))->firstWhere('id', 'pending-asset-requests');
        $this->assertSame(1, $item['count']);
        $this->assertStringContainsString('ขอยืม 1', $item['subtitle']);

        $this->as('sa')->getJson('/api/v1/dashboard/admin')->assertJsonPath('data.workforce.assets.total', 4);
    }

    // ---------- หน้าแรก (มุมมองส่วนตัว) ----------

    public function test_personal_dashboard_shows_company_overview_for_employee(): void
    {
        $this->attend('hr', '2027-03-10 09:20:00', Attendance::ON_TIME);
        $this->leave('emp', '2027-03-20', '2027-03-20', LeaveRequest::NEED_REASON);

        $this->as('emp')->getJson('/api/v1/dashboard/personal')->assertOk()
            ->assertJsonPath('data.company_name', $this->companyA->name)
            ->assertJsonPath('data.overview.scope_type', 'company')
            ->assertJsonPath('data.overview.total', 5)
            ->assertJsonPath('data.overview.on_time', 1)
            ->assertJsonMissingPath('data.overview.employees')
            ->assertJsonPath('data.pending_actions.0.title', 'ใบลาถูกขอเหตุผลเพิ่มเติม')
            ->assertJsonPath('data.pending_actions.0.subtitle', 'ลากิจ 20 มี.ค. 2570 · แก้ไขเหตุผลได้อีก 1 ครั้ง');
    }

    public function test_personal_pending_items_open_own_history_for_every_role(): void
    {
        foreach (['sa', 'admin', 'hr', 'lead', 'emp'] as $key) {
            $this->leave($key, '2027-03-20', '2027-03-20', LeaveRequest::PENDING);
            $this->leave($key, '2027-03-22', '2027-03-22', LeaveRequest::NEED_REASON);
            $attendance = Attendance::forceCreate(['employee_id' => $this->employeeId($key), 'work_date' => '2027-03-09', 'check_in' => null, 'status' => null]);
            TimeCorrection::create(['attendance_id' => $attendance->id, 'new_check_in' => '2027-03-09 09:25:00', 'reason' => '[ลืม] ทดสอบ', 'status' => TimeCorrection::PENDING]);

            $to = collect($this->as($key)->getJson('/api/v1/dashboard/personal')->assertOk()->json('data.pending_actions'))->pluck('to', 'type')->all();
            $this->assertSame([
                'leave_need_reason' => '/leave#leave-history',
                'leave_pending' => '/leave#leave-history',
                'time_correction_pending' => '/attendance#time-corrections',
            ], $to, $key);
        }
    }

    public function test_hp1_personal_dashboard_counts_requests_awaiting_the_viewer(): void
    {
        $this->leave('emp', '2027-03-20', '2027-03-20', LeaveRequest::PENDING);
        $this->leave('emp', '2027-03-22', '2027-03-22', LeaveRequest::NEED_REASON);
        $this->leave('emp', '2027-03-23', '2027-03-23', LeaveRequest::APPROVED);
        // ใบลา Intern: รอหัวหน้าทีม 1 ใบ ถึงขั้น HR 1 ใบ
        $this->leave('emp', '2027-03-24', '2027-03-24', LeaveRequest::PENDING)->forceFill(['approval_step' => LeaveRequest::STEP_LEAD])->save();
        $this->leave('emp', '2027-03-25', '2027-03-25', LeaveRequest::PENDING)->forceFill(['approval_step' => LeaveRequest::STEP_HR])->save();

        $attendance = Attendance::forceCreate(['employee_id' => $this->employeeId('emp'), 'work_date' => '2027-03-09', 'check_in' => null, 'status' => null]);
        TimeCorrection::create(['attendance_id' => $attendance->id, 'new_check_in' => '2027-03-09 09:25:00', 'reason' => '[ลืม] ทดสอบ', 'status' => TimeCorrection::PENDING, 'approval_step' => TimeCorrection::STEP_SA]);
        $this->earlyLeave('emp');
        ResignationRequest::create(['employee_id' => $this->employeeId('emp'), 'end_date' => '2027-04-30', 'end_reason' => 'resigned',
            'status' => ResignationRequest::PENDING, 'requested_by' => $this->users['hr']->id]);
        $this->assetRequest('emp', $this->companyA->id, 'HP-A');
        $this->assetRequest('emp', $this->companyB->id, 'HP-B');

        $counts = fn (string $key) => collect($this->as($key)->getJson('/api/v1/dashboard/personal')->assertOk()
            ->json('data.awaiting_approvals'))->pluck('count', 'type')->all();

        $this->assertSame(['leave' => 4, 'time_correction' => 1, 'early_leave' => 1, 'asset' => 2, 'resignation' => 1], $counts('sa'));
        $this->assertSame(['intern_leave' => 1, 'early_leave' => 1, 'asset' => 1], $counts('hr'));
        $this->assertSame(['intern_leave' => 1, 'early_leave' => 1, 'asset' => 1], $counts('admin'));
        $this->assertSame([], $counts('lead'));
        $this->assertSame([], $counts('emp'));

        // ตัวเลขต้องตรงกับ API ที่หน้ารออนุมัติใช้
        $this->as('sa')->getJson('/api/v1/approvals')->assertOk()
            ->assertJsonPath('meta.gate.leave', 4)->assertJsonPath('meta.gate.time_correction', 1)->assertJsonPath('meta.gate.early_leave', 1);
        $this->as('hr')->getJson('/api/v1/approvals/intern-leaves')->assertOk()->assertJsonPath('meta.awaiting_me_count', 1);
        $this->as('hr')->getJson('/api/v1/approvals/early-leave')->assertOk()->assertJsonPath('meta.pending_count', 1);
        $this->as('hr')->getJson('/api/v1/asset-requests')->assertOk()->assertJsonPath('meta.pending', 1);
    }

    public function test_hp2_personal_pending_items_include_own_early_leave_and_asset_requests(): void
    {
        foreach (['sa', 'admin', 'hr', 'lead', 'emp'] as $key) {
            $this->earlyLeave($key);
            $this->assetRequest($key, $this->companyA->id, "HP-{$key}");

            $to = collect($this->as($key)->getJson('/api/v1/dashboard/personal')->assertOk()->json('data.pending_actions'))->pluck('to', 'type')->all();
            $this->assertSame([
                'early_leave_pending' => '/attendance#early-leave',
                'asset_pending' => '/my-assets#asset-requests',
            ], $to, $key);
        }
    }

    public function test_hp3_personal_items_announce_recently_approved_own_requests(): void
    {
        // อนุมัติผ่าน API จริงทุกประเภท เพื่อให้ตรวจบันทึกการอนุมัติที่ระบบสร้างเอง
        $leave = $this->leave('lead', '2027-03-20', '2027-03-20', LeaveRequest::PENDING);
        $attendance = Attendance::forceCreate(['employee_id' => $this->employeeId('lead'), 'work_date' => '2027-03-09', 'check_in' => null, 'status' => null]);
        $correction = TimeCorrection::create(['attendance_id' => $attendance->id, 'new_check_in' => '2027-03-09 09:25:00', 'reason' => '[ลืม] ทดสอบ', 'status' => TimeCorrection::PENDING, 'approval_step' => TimeCorrection::STEP_SA]);
        $early = $this->earlyLeave('lead');
        $asset = $this->assetRequest('lead', $this->companyA->id, 'HP-OK');
        $rejected = $this->leave('lead', '2027-03-22', '2027-03-22', LeaveRequest::PENDING);

        $this->as('sa')->postJson("/api/v1/approvals/leave/{$leave->id}/approve")->assertOk();
        $this->as('sa')->postJson("/api/v1/approvals/time_correction/{$correction->id}/approve")->assertOk();
        $this->as('sa')->postJson("/api/v1/approvals/early-leave/{$early->id}/approve")->assertOk();
        $this->as('sa')->postJson("/api/v1/approvals/asset/{$asset->id}/approve")->assertOk();
        $this->as('sa')->postJson("/api/v1/approvals/leave/{$rejected->id}/reject", ['comment' => 'งานเร่ง'])->assertOk();
        // ใบลา Intern ที่ผ่านเฉพาะขั้นหัวหน้าทีมยังไม่ถือว่าได้รับอนุมัติ
        $halfway = $this->leave('lead', '2027-03-24', '2027-03-24', LeaveRequest::PENDING);
        ApprovalLog::create(['actor_id' => $this->users['sa']->id, 'request_type' => ApprovalLog::TYPE_LEAVE, 'request_id' => $halfway->id, 'action' => ApprovalLog::APPROVE, 'acted_at' => now()]);

        $items = fn (string $key) => collect($this->as($key)->getJson('/api/v1/dashboard/personal')->assertOk()->json('data.pending_actions'))
            ->filter(fn (array $i) => str_ends_with($i['type'], '_approved'))->values();
        $this->assertEqualsCanonicalizing([
            ["leave-approved-{$leave->id}", '/leave#leave-history'],
            ["time_correction-approved-{$correction->id}", '/attendance#time-corrections'],
            ["early_leave-approved-{$early->id}", '/attendance#early-leave'],
            ["asset-approved-{$asset->id}", '/my-assets#asset-requests'],
        ], $items('lead')->map(fn (array $i) => [$i['id'], $i['to']])->all());
        $this->assertCount(0, $items('emp'));

        // แสดง 24 ชั่วโมงหลังอนุมัติ แล้วเหลืออยู่ในประวัติของผู้ยื่นเท่านั้น
        $this->travelTo(now()->addHours(23));
        $this->assertCount(4, $items('lead'));
        $this->travelTo(now()->addHours(2));
        $this->assertCount(0, $items('lead'));
        $this->assertContains($leave->id, collect($this->as('lead')->getJson('/api/v1/me/leaves?status=approved')->assertOk()->json('data'))->pluck('id')->all());
    }

    private function earlyLeave(string $key): EarlyLeaveRequest
    {
        return EarlyLeaveRequest::create(['employee_id' => $this->employeeId($key), 'work_date' => '2027-03-11', 'leave_time' => '16:00:00',
            'reason' => 'พบแพทย์', 'status' => EarlyLeaveRequest::PENDING]);
    }

    private function assetRequest(string $key, int $companyId, string $code): AssetRequest
    {
        $asset = Asset::create(['company_id' => $companyId, 'type' => 'laptop', 'condition' => 'ดี', 'asset_code' => $code, 'name' => 'จอภาพ', 'status' => Asset::AVAILABLE]);

        return AssetRequest::create(['asset_id' => $asset->id, 'employee_id' => $this->employeeId($key), 'type' => AssetRequest::BORROW,
            'reason' => 'ใช้งาน', 'status' => AssetRequest::PENDING]);
    }

    public function test_personal_dashboard_shows_team_overview_for_lead(): void
    {
        $this->as('lead')->getJson('/api/v1/dashboard/personal')->assertOk()
            ->assertJsonPath('data.overview.scope_type', 'team')
            ->assertJsonPath('data.overview.team_id', $this->teamA->id)
            ->assertJsonPath('data.overview.total', 2)
            ->assertJsonPath('data.pending_actions', []);
    }
}
