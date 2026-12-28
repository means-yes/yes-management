<?php

namespace Tests\Feature\Holidays;

use App\Models\Employee;
use App\Models\Employment;
use App\Models\HolidayCalendar;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\ThaiHoliday;
use App\Support\Attendance\AttendanceRecorder;
use App\Support\Holidays\CalendarEvents;
use App\Support\Holidays\CalendarRollover;
use App\Support\Holidays\ThaiHolidayCatalog;
use App\Support\Leave\LeaveService;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Carbon;

/** Feature 9 · ขึ้นปีใหม่อัตโนมัติเมื่อมีรอบที่พลาด และวันหยุดข้ามปี (test-plan H12–H17) */
class CalendarRolloverTest extends HolidayTestCase
{
    private HolidayCalendar $old;

    private Employment $employment;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-12-01 02:00'));
        $this->old = $this->calendar(['year' => 2026, 'status' => HolidayCalendar::ACTIVE]);
        $this->employment = Employment::forceCreate(['employee_id' => $this->employeeId('emp'), 'calendar_id' => $this->old->id, 'employee_type' => 'permanent',
            'employment_type' => 'monthly', 'manpower_type' => 'new', 'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00']);
    }

    private function prepare(): void
    {
        app(CalendarRollover::class)->prepareNextYear(now());
    }

    /** @return list<string> */
    private function rolloverAt(string $time): array
    {
        $this->travelTo(Carbon::parse($time));

        return app(CalendarRollover::class)->rollover(now());
    }

    private function assertEmployeeUses(int $year, int $holidays): void
    {
        $calendar = $this->employment->fresh()->calendar;
        $this->assertSame([$year, HolidayCalendar::ACTIVE, $holidays], [$calendar->year, $calendar->status, $calendar->holidays()->count()]);
    }

    public function test_h12_draft_activated_early_still_moves_employees(): void
    {
        $this->prepare();
        $next = HolidayCalendar::where('year', 2027)->sole();
        $this->as('hr')->putJson("/api/v1/holiday-calendars/{$next->id}", ['name' => $next->name, 'status' => 'active'])->assertOk();

        $this->assertSame([], $this->rolloverAt('2026-12-31 23:05'));
        $this->assertSame(HolidayCalendar::ACTIVE, $this->old->fresh()->status);

        $this->rolloverAt('2027-01-01 00:05');
        $this->assertEmployeeUses(2027, 7);
        $this->assertSame(HolidayCalendar::ARCHIVED, $this->old->fresh()->status);
    }

    public function test_h13_missed_december_and_new_year_are_recovered_and_the_chain_continues(): void
    {
        $this->rolloverAt('2027-01-04 09:05');
        $this->assertEmployeeUses(2027, 7);
        $this->assertSame([], $this->rolloverAt('2027-01-04 10:05'));

        $this->travelTo(Carbon::parse('2027-12-01 02:00'));
        $this->prepare();
        $this->rolloverAt('2028-01-01 00:05');
        $this->assertEmployeeUses(2028, 1);
        $this->assertSame(3, HolidayCalendar::count());
    }

    public function test_h13_employee_left_on_archived_calendar_is_moved(): void
    {
        $this->travelTo(Carbon::parse('2027-02-01'));
        $this->old->update(['status' => HolidayCalendar::ARCHIVED]);
        $this->rolloverAt('2027-02-01 08:05');
        $this->assertEmployeeUses(2027, 7);
    }

    public function test_h13_calendars_managed_by_hr_during_the_year_are_left_alone(): void
    {
        $this->prepare();
        $this->rolloverAt('2027-01-01 00:05');
        $this->travelTo(Carbon::parse('2027-03-01'));
        $draft = $this->calendar(['name' => 'โรงงาน']);
        $this->old->fresh()->update(['status' => HolidayCalendar::ACTIVE]);

        $this->assertSame([], $this->rolloverAt('2027-03-01 09:05'));
        $this->assertSame(HolidayCalendar::DRAFT, $draft->fresh()->status);
        $this->assertSame(HolidayCalendar::ACTIVE, $this->old->fresh()->status);
    }

    public function test_h13_schedule_checks_every_hour(): void
    {
        $event = collect(app(Schedule::class)->events())->sole(fn ($e) => str_contains((string) $e->command, 'holidays:rollover'));
        $this->assertSame('5 * * * *', $event->expression);
    }

    public function test_h14_empty_calendar_is_not_activated_until_import_succeeds(): void
    {
        $this->fakeFeed('down', 503);
        $this->prepare();
        $this->rolloverAt('2027-01-01 00:05');
        $this->assertSame(HolidayCalendar::DRAFT, HolidayCalendar::where('year', 2027)->sole()->status);
        $this->assertSame($this->old->id, $this->employment->fresh()->calendar_id);

        $this->fakeFeed();
        $this->rolloverAt('2027-01-01 01:05');
        $this->assertEmployeeUses(2027, 7);
    }

    public function test_h15_holidays_of_next_and_previous_year_are_used(): void
    {
        $this->old->holidays()->create(['holiday_date' => '2026-12-10', 'name' => 'วันรัฐธรรมนูญ', 'type' => 'public', 'source' => 'google']);
        $this->calendar(['name' => 'โรงงาน'])->holidays()->create(['holiday_date' => '2027-04-16', 'name' => 'ของปฏิทินอื่น', 'type' => 'company', 'source' => 'manual']);
        $this->prepare();
        $type = LeaveType::forceCreate(['name' => 'ลาทดสอบ', 'default_days' => 30, 'counts_holidays' => false, 'team_overlap_ok' => true]);

        $check = function () use ($type) {
            $employee = Employee::findOrFail($this->employeeId('emp'));
            // 12–16 เม.ย. 2027 (จันทร์–ศุกร์) มีสงกรานต์ 3 วัน จึงหัก 2 วัน
            $leave = (new LeaveRequest)->forceFill(['start_date' => '2027-04-12', 'end_date' => '2027-04-16', 'period' => 'full']);
            $leave->setRelation('employee', $employee)->setRelation('leaveType', $type);
            $this->assertSame(2.0, LeaveService::daysOf($leave));
            $this->assertTrue(AttendanceRecorder::isHoliday($employee, Carbon::parse('2026-12-10')));
            $this->assertTrue(AttendanceRecorder::isHoliday($employee, Carbon::parse('2027-01-01')));
            foreach ([2026 => 1, 2027 => 7] as $year => $count) {
                $this->assertCount($count, CalendarEvents::forEmployee($employee, Carbon::create($year), Carbon::create($year, 12, 31), now())['events']);
            }
        };
        $check();
        $this->rolloverAt('2027-01-01 00:05');
        $check();

        // ปฏิทินวันลาทั้งบริษัทใช้วันหยุดชุดเดียวกัน
        LeaveRequest::forceCreate(['employee_id' => $this->employeeId('emp'), 'leave_type_id' => $type->id, 'start_date' => '2027-04-12', 'end_date' => '2027-04-16',
            'period' => 'full', 'days' => 2, 'reason' => 'ทดสอบ', 'status' => LeaveRequest::APPROVED]);
        $this->employment->update(['calendar_id' => $this->old->id]);
        $events = CalendarEvents::forCompany($this->companyA->id, null, Carbon::parse('2027-04-01'), Carbon::parse('2027-04-30'), now())['events'];
        $this->assertSame(['2027-04-12', '2027-04-16'], array_column(array_filter($events, fn ($e) => $e['type'] === 'leave'), 'date'));
    }

    public function test_h16_import_before_december_is_refreshed_once(): void
    {
        $this->travelTo(Carbon::parse('2026-10-01'));
        $next = $this->calendar();
        $full = self::ics();
        $this->fakeFeed((string) preg_replace('/BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:2027022[12].*?END:VEVENT\r\n/s', '', $full));
        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$next->id}/import-thai")->assertOk();
        $this->assertSame(5, $next->holidays()->count());

        $this->fakeFeed($full);
        $this->travelTo(Carbon::parse('2026-12-01 02:00'));
        $this->prepare();
        $this->assertSame(7, $next->holidays()->count());

        // หลังนำเข้าใหม่แล้ว วันที่ HR ลบไม่กลับมาในวันถัดไป
        $next->holidays()->where('holiday_date', '2027-12-10')->delete();
        $this->travelTo(Carbon::parse('2026-12-02 02:00'));
        $this->prepare();
        $this->assertSame(6, $next->holidays()->count());
    }

    public function test_h17_short_substitute_prefix_follows_main_day(): void
    {
        $this->assertSame(['วันรัฐธรรมนูญ', true], ThaiHolidayCatalog::baseName('ชดเชยวันรัฐธรรมนูญ'));
        ThaiHoliday::create(['name' => 'ชดเชยวันรัฐธรรมนูญ', 'kind' => ThaiHoliday::PUBLIC]);
        $this->fakeFeed(str_replace('วันหยุดชดเชยวันมาฆบูชา', 'ชดเชยวันมาฆบูชา', self::ics()));
        $next = $this->calendar();
        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$next->id}/import-thai")->assertOk();

        $this->assertSame('substitute', $next->holidays()->where('holiday_date', '2027-02-22')->value('type'));
        $this->assertSame(0, ThaiHoliday::where('name', 'like', 'ชดเชย%')->count());
    }
}
