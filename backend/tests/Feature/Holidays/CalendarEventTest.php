<?php

namespace Tests\Feature\Holidays;

use App\Models\Employee;
use App\Models\EmployeeProfile;
use App\Models\Employment;
use App\Models\Holiday;
use App\Models\HolidayCalendar;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Team;
use Illuminate\Support\Carbon;
use Tests\Feature\Employees\EmployeeTestCase;

/**
 * Feature 9 · ปฏิทินรวม (test-plan CAL1–CAL13)
 * หน้าลงเวลา: วันหยุดของตนเท่านั้น หัวหน้าทีมเห็นวันหยุดเพิ่มเติมและวันลาของสมาชิกทีม
 * หน้าจัดการวันหยุด: วันเกิดและวันลาทั้งบริษัท ชื่อจริง ทีม และหัวหน้าทีม (SA, ADMIN, HR)
 */
class CalendarEventTest extends EmployeeTestCase
{
    private HolidayCalendar $office;

    private HolidayCalendar $factory;

    private Team $team;

    protected function setUp(): void
    {
        parent::setUp();
        $this->office = $this->calendarWith('ปฏิทินสำนักงาน', ['2027-03-06' => 'วันหยุดบริษัท', '2027-03-20' => 'วันหยุดปลายเดือน']);
        // ปฏิทินโรงงาน: 6 มี.ค. ตรงกับสำนักงาน และ 13 มี.ค. หยุดเพิ่ม
        $this->factory = $this->calendarWith('ปฏิทินโรงงาน', ['2027-03-06' => 'วันหยุดบริษัท', '2027-03-13' => 'วันหยุดโรงงาน']);

        foreach (['lead', 'hr', 'admin', 'sa'] as $key) {
            $this->useCalendar($key, $this->office->id);
        }
        $this->useCalendar('emp', $this->factory->id);

        // lead เป็นหัวหน้าทีม และ emp เป็นสมาชิก
        $this->team = Team::findOrFail($this->org[$this->companyA->id]['team']);
        $this->team->update(['lead_employee_id' => $this->employeeId('lead'), 'name' => 'ทีมพัฒนา']);
        $this->assignOrg('emp', ['team_id' => $this->team->id]);
        $this->assignOrg('lead', ['team_id' => $this->team->id]);

        $this->setProfile('emp', 'สมชาย', 'ใจดี', '1995-03-08');
        $this->setProfile('lead', 'สมหญิง', 'หัวหน้า', '1990-03-15');
        $this->setProfile('empB', 'บริษัท', 'อื่น', '1990-03-10');
        $this->travelTo(Carbon::parse('2027-03-01 09:00:00', 'Asia/Bangkok'));
    }

    private function calendarWith(string $name, array $holidays): HolidayCalendar
    {
        $calendar = HolidayCalendar::create(['company_id' => $this->companyA->id, 'name' => $name, 'year' => 2027, 'status' => HolidayCalendar::ACTIVE]);
        foreach ($holidays as $date => $title) {
            Holiday::create(['calendar_id' => $calendar->id, 'holiday_date' => $date, 'name' => $title, 'type' => 'company', 'source' => Holiday::SOURCE_MANUAL]);
        }

        return $calendar;
    }

    private function useCalendar(string $key, ?int $calendarId): void
    {
        Employment::updateOrCreate(['employee_id' => $this->employeeId($key)], [
            'employee_type' => 'permanent', 'employment_type' => 'monthly', 'manpower_type' => 'new',
            'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00', 'calendar_id' => $calendarId,
        ]);
    }

    private function setProfile(string $key, string $first, string $last, string $birth): void
    {
        EmployeeProfile::updateOrCreate(['employee_id' => $this->employeeId($key)], [
            'nationality_type' => 'thai', 'title_prefix' => 'นาย', 'first_name_th' => $first, 'last_name_th' => $last,
            'first_name_en' => 'Test', 'last_name_en' => $key, 'birth_date' => $birth, 'gender' => 'male',
        ]);
    }

    // ---------- หน้าลงเวลา ----------

    public function test_cal1_employee_sees_only_own_synced_holidays(): void
    {
        $res = $this->as('emp')->getJson('/api/v1/calendar/events?year=2027&month=3')->assertOk()
            ->assertJsonPath('meta.is_team_lead', false)
            ->assertJsonPath('data', [
                ['date' => '2027-03-06', 'type' => 'holiday', 'name' => 'วันหยุดบริษัท', 'holiday_type' => 'company'],
                ['date' => '2027-03-13', 'type' => 'holiday', 'name' => 'วันหยุดโรงงาน', 'holiday_type' => 'company'],
            ]);
        // ไม่มีวันเกิดและวันหยุดของคนอื่น
        $this->assertStringNotContainsString('birthday', $res->getContent());
        $this->assertStringNotContainsString('วันหยุดปลายเดือน', $res->getContent());

        // วันที่ปฏิทินแสดงเป็นวันหยุดคือวันที่หน้าลงเวลาปิด check in (แหล่งข้อมูลเดียวกัน)
        $this->travelTo(Carbon::parse('2027-03-13 09:00:00', 'Asia/Bangkok'));
        $this->as('emp')->getJson('/api/v1/attendances/today')->assertJsonPath('meta.is_holiday', true);
    }

    public function test_cal2_team_lead_sees_extra_holidays_of_team_members(): void
    {
        // 6 มี.ค. หัวหน้าหยุดอยู่แล้วจึงไม่ซ้ำ · 13 มี.ค. เป็นวันหยุดเพิ่มเติมของ emp
        $this->as('lead')->getJson('/api/v1/calendar/events?year=2027&month=3')->assertOk()
            ->assertJsonPath('meta.is_team_lead', true)
            ->assertJsonPath('data', [
                ['date' => '2027-03-06', 'type' => 'holiday', 'name' => 'วันหยุดบริษัท', 'holiday_type' => 'company'],
                ['date' => '2027-03-13', 'type' => 'team_holiday', 'name' => 'วันหยุดโรงงาน', 'holiday_type' => 'company', 'members' => ['สมชาย ใจดี']],
                ['date' => '2027-03-20', 'type' => 'holiday', 'name' => 'วันหยุดปลายเดือน', 'holiday_type' => 'company'],
            ]);
    }

    public function test_cal3_non_lead_of_same_team_does_not_see_team_holidays(): void
    {
        // hr อยู่ทีมเดียวกันแต่ไม่ใช่หัวหน้าทีม
        $this->assignOrg('hr', ['team_id' => $this->team->id]);
        $this->as('hr')->getJson('/api/v1/calendar/events?year=2027&month=3')->assertOk()
            ->assertJsonPath('meta.is_team_lead', false)
            ->assertJsonCount(2, 'data');
    }

    public function test_cal4_upcoming_window_is_read_from_settings(): void
    {
        $this->as('emp')->getJson('/api/v1/calendar/events')->assertOk()
            ->assertJsonPath('meta.upcoming_alert_days', 7)
            ->assertJsonPath('meta.upcoming', [
                ['date' => '2027-03-06', 'type' => 'holiday', 'name' => 'วันหยุดบริษัท', 'holiday_type' => 'company', 'days_until' => 5],
            ]);

        $this->configure($this->companyA, ['upcoming_alert_days' => 12]);
        $this->as('emp')->getJson('/api/v1/calendar/events')
            ->assertJsonCount(2, 'meta.upcoming')->assertJsonPath('meta.upcoming.1.days_until', 12);
    }

    // ---------- หน้าจัดการวันหยุด ----------

    public function test_cal5_company_birthdays_with_real_name_team_and_lead(): void
    {
        $res = $this->as('hr')->getJson('/api/v1/calendar/company-events?year=2027&month=3')->assertOk()
            ->assertJsonPath('meta.company_id', $this->companyA->id)
            ->assertJsonPath('data.0', [
                'date' => '2027-03-08', 'type' => 'birthday', 'name' => 'สมชาย ใจดี', 'employee_id' => $this->employeeId('emp'),
                'team_name' => 'ทีมพัฒนา', 'is_team_lead' => false, 'team_lead_name' => 'สมหญิง หัวหน้า',
            ])
            ->assertJsonPath('data.1.name', 'สมหญิง หัวหน้า')
            ->assertJsonPath('data.1.is_team_lead', true)
            ->assertJsonCount(2, 'data');

        // ไม่ส่งปีเกิด และไม่มีพนักงานบริษัทอื่น
        $this->assertStringNotContainsString('1995', $res->getContent());
        $this->assertStringNotContainsString('บริษัท อื่น', $res->getContent());
    }

    public function test_cal6_company_events_permissions(): void
    {
        foreach (['emp', 'lead'] as $key) {
            $this->as($key)->getJson('/api/v1/calendar/company-events')->assertForbidden();
        }
        // HR บริษัทอื่นและปฏิทินของบริษัทอื่นได้ 404
        $this->as('hrB')->getJson("/api/v1/calendar/company-events?company_id={$this->companyA->id}")->assertNotFound();
        $this->as('hrB')->getJson("/api/v1/calendar/company-events?calendar_id={$this->office->id}")->assertNotFound();

        // Super admin เลือกบริษัทได้
        $this->as('sa')->getJson("/api/v1/calendar/company-events?company_id={$this->companyB->id}&year=2027&month=3")->assertOk()
            ->assertJsonPath('data.0.name', 'บริษัท อื่น');
    }

    public function test_cal7_company_upcoming_includes_selected_calendar_and_birthdays(): void
    {
        $this->as('hr')->getJson("/api/v1/calendar/company-events?calendar_id={$this->office->id}")->assertOk()
            ->assertJsonPath('meta.upcoming.0.type', 'holiday')
            ->assertJsonPath('meta.upcoming.0.days_until', 5)
            ->assertJsonPath('meta.upcoming.1.type', 'birthday')
            ->assertJsonPath('meta.upcoming.1.days_until', 7)
            ->assertJsonCount(2, 'meta.upcoming');
    }

    public function test_cal8_feb_29_and_resigned_employees(): void
    {
        $this->setProfile('emp', 'สมชาย', 'ใจดี', '1996-02-29');
        $this->as('hr')->getJson('/api/v1/calendar/company-events?year=2027&month=2')->assertJsonPath('data.0.date', '2027-02-28');
        $this->as('hr')->getJson('/api/v1/calendar/company-events?year=2028&month=2')->assertJsonPath('data.0.date', '2028-02-29');

        Employee::whereKey($this->employeeId('emp'))->update(['status' => Employee::STATUS_RESIGNED]);
        $this->as('hr')->getJson('/api/v1/calendar/company-events?year=2027&month=2')->assertJsonCount(0, 'data');
    }

    public function test_cal9_birthdays_sync_with_employee_data_entered_by_hr(): void
    {
        // HR เพิ่มพนักงานผ่านหน้า Add Employee (POST /employees) วันเกิดแสดงในปฏิทินทันที
        $created = $this->createEmployee('hr', null, ['profile' => ['first_name_th' => 'พนักงาน', 'last_name_th' => 'ใหม่', 'birth_date' => '1999-03-25']]);
        $birthdays = fn () => collect($this->as('hr')->getJson('/api/v1/calendar/company-events?year=2027&month=3')->assertOk()->json('data'))
            ->where('employee_id', $created->id)->values();
        // ชื่อต่อท้ายด้วยชื่อเล่นจาก payload (มุด) ตาม test-plan NK1
        $this->assertSame([['2027-03-25', 'พนักงาน ใหม่ (มุด)']], $birthdays()->map(fn ($e) => [$e['date'], $e['name']])->all());

        // HR แก้วันเกิดในข้อมูลพนักงาน ปฏิทินเปลี่ยนตาม
        $profile = $this->payload()['profile'];
        unset($profile['national_id']);
        $profile = ['first_name_th' => 'พนักงาน', 'last_name_th' => 'ใหม่', 'birth_date' => '1999-03-28'] + $profile;
        $this->as('hr')->putJson("/api/v1/employees/{$created->id}", ['profile' => $profile])->assertOk();
        $this->assertSame(['2027-03-28'], $birthdays()->pluck('date')->all());
    }

    public function test_cal10_company_leaves_follow_chargeable_days_and_status(): void
    {
        $personal = LeaveType::create(['name' => 'ลากิจ', 'default_days' => 3, 'max_days' => null, 'team_overlap_ok' => false]);
        $maternity = LeaveType::create(['name' => 'ลาคลอด', 'default_days' => 60, 'max_days' => 120, 'team_overlap_ok' => true, 'probation_exempt' => true, 'counts_holidays' => true]);
        $leave = fn (string $key, LeaveType $type, string $start, string $end, string $status, string $period = 'full') => LeaveRequest::create([
            'employee_id' => $this->employeeId($key), 'leave_type_id' => $type->id, 'start_date' => $start, 'end_date' => $end,
            'period' => $period, 'days' => 1, 'reason' => 'เหตุผลส่วนตัวห้ามแสดง', 'status' => $status,
        ]);
        // emp ใช้ปฏิทินโรงงาน: 12 (ศุกร์) – 15 (จันทร์) มี.ค. · 13 เป็นวันหยุดโรงงาน 14 เป็นวันอาทิตย์ จึงนับ 12 และ 15
        $leave('emp', $personal, '2027-03-12', '2027-03-15', LeaveRequest::APPROVED);
        // ลาคลอดนับทุกวัน (counts_holidays) · ใบรออนุมัติแสดงพร้อมสถานะ
        $leave('lead', $maternity, '2027-03-27', '2027-03-28', LeaveRequest::PENDING);
        $leave('hr', $personal, '2027-03-02', '2027-03-02', LeaveRequest::APPROVED, 'am');
        // ใบที่ถูกปฏิเสธ ยกเลิก และของบริษัทอื่นไม่แสดง
        $leave('emp', $personal, '2027-03-03', '2027-03-03', LeaveRequest::REJECTED);
        $leave('emp', $personal, '2027-03-04', '2027-03-04', LeaveRequest::CANCELLED);
        $leave('empB', $personal, '2027-03-05', '2027-03-05', LeaveRequest::APPROVED);

        $res = $this->as('hr')->getJson('/api/v1/calendar/company-events?year=2027&month=3')->assertOk();
        $leaves = collect($res->json('data'))->where('type', 'leave')->values();

        $this->assertSame(
            [['2027-03-02', 'hr', 'am', 'approved'], ['2027-03-12', 'emp', 'full', 'approved'], ['2027-03-15', 'emp', 'full', 'approved'],
                ['2027-03-27', 'lead', 'full', 'pending'], ['2027-03-28', 'lead', 'full', 'pending']],
            $leaves->map(fn ($e) => [$e['date'], array_search($e['employee_id'], $this->employeeIds(), true), $e['period'], $e['status']])->all(),
        );
        $this->assertSame(['สมชาย ใจดี', 'ลากิจ', 'ทีมพัฒนา', 'สมหญิง หัวหน้า'], [
            $leaves[1]['name'], $leaves[1]['leave_type'], $leaves[1]['team_name'], $leaves[1]['team_lead_name'],
        ]);
        $this->assertStringNotContainsString('เหตุผลส่วนตัวห้ามแสดง', $res->getContent());
    }

    public function test_cal11_year_scope_returns_whole_year(): void
    {
        $this->setProfile('hr', 'ฝ่าย', 'บุคคล', '1992-12-24');
        $data = collect($this->as('hr')->getJson('/api/v1/calendar/company-events?year=2027&scope=year')->assertOk()
            ->assertJsonPath('meta.scope', 'year')->json('data'));
        // วันเกิดครบทั้งปีในการเรียกครั้งเดียว (มี.ค. และ ธ.ค.)
        $this->assertSame(['2027-03-08', '2027-03-15', '2027-12-24'], $data->pluck('date')->all());

        $this->as('hr')->getJson('/api/v1/calendar/company-events?scope=week')->assertStatus(422)->assertJsonValidationErrors(['scope']);
    }

    public function test_cal12_upcoming_includes_leaves(): void
    {
        $personal = LeaveType::create(['name' => 'ลากิจ', 'default_days' => 3, 'max_days' => null, 'team_overlap_ok' => false]);
        LeaveRequest::create([
            'employee_id' => $this->employeeId('emp'), 'leave_type_id' => $personal->id, 'start_date' => '2027-03-03', 'end_date' => '2027-03-03',
            'period' => 'full', 'days' => 1, 'reason' => 'ธุระ', 'status' => LeaveRequest::APPROVED,
        ]);
        $this->as('hr')->getJson('/api/v1/calendar/company-events')->assertOk()
            ->assertJsonPath('meta.upcoming.0.type', 'leave')
            ->assertJsonPath('meta.upcoming.0.days_until', 2);
    }

    public function test_cal13_team_lead_sees_leaves_of_own_team_only(): void
    {
        $personal = LeaveType::create(['name' => 'ลากิจ', 'default_days' => 3, 'max_days' => null, 'team_overlap_ok' => false]);
        $leave = fn (string $key, string $date, string $status) => LeaveRequest::create([
            'employee_id' => $this->employeeId($key), 'leave_type_id' => $personal->id, 'start_date' => $date, 'end_date' => $date,
            'period' => 'am', 'days' => 0.5, 'reason' => 'เหตุผลส่วนตัวห้ามแสดง', 'status' => $status,
        ]);
        $leave('emp', '2027-03-02', LeaveRequest::APPROVED);
        $leave('emp', '2027-03-03', LeaveRequest::PENDING);
        $leave('emp', '2027-03-04', LeaveRequest::REJECTED);
        // วันลาของหัวหน้าเองแสดงจากข้อมูลลงเวลาอยู่แล้ว · hr อยู่นอกทีม · empB คนละบริษัท
        foreach (['lead', 'hr', 'empB'] as $key) {
            $leave($key, '2027-03-05', LeaveRequest::APPROVED);
        }

        $res = $this->as('lead')->getJson('/api/v1/calendar/events?year=2027&month=3')->assertOk();
        $this->assertSame(
            [['2027-03-02', 'สมชาย ใจดี', 'ลากิจ', 'am', 'approved'], ['2027-03-03', 'สมชาย ใจดี', 'ลากิจ', 'am', 'pending']],
            collect($res->json('data'))->where('type', 'leave')
                ->map(fn ($e) => [$e['date'], $e['name'], $e['leave_type'], $e['period'], $e['status']])->values()->all(),
        );
        $this->assertStringNotContainsString('เหตุผลส่วนตัวห้ามแสดง', $res->getContent());

        // ชื่อสั้นในช่องปฏิทิน: ไม่มีชื่อเล่นใช้ชื่อจริง มีแล้วใช้ชื่อเล่น
        $nickname = fn () => collect($this->as('lead')->getJson('/api/v1/calendar/events?year=2027&month=3')->json('data'))->firstWhere('type', 'leave')['nickname'];
        $this->assertSame('สมชาย', $nickname());
        EmployeeProfile::where('employee_id', $this->employeeId('emp'))->update(['nickname_th' => 'ชาย']);
        $this->assertSame('ชาย', $nickname());

        // สมาชิกทีมและผู้ที่อยู่ทีมเดียวกันแต่ไม่ใช่หัวหน้าไม่เห็นวันลาของใคร
        $this->assignOrg('hr', ['team_id' => $this->team->id]);
        foreach (['emp', 'hr'] as $key) {
            $this->assertStringNotContainsString('"leave"', $this->as($key)->getJson('/api/v1/calendar/events?year=2027&month=3')->assertOk()->getContent());
        }
    }

    /** @return array<string, int> key ของผู้ใช้ทดสอบ → employee_id */
    private function employeeIds(): array
    {
        return collect(['emp', 'lead', 'hr', 'admin', 'sa'])->mapWithKeys(fn ($k) => [$k => $this->employeeId($k)])->all();
    }

    public function test_invalid_month_is_rejected(): void
    {
        $this->as('emp')->getJson('/api/v1/calendar/events?month=13')->assertStatus(422)->assertJsonValidationErrors(['month']);
    }
}
