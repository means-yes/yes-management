<?php

namespace Tests\Feature\Holidays;

use App\Models\Employee;
use App\Models\Employment;
use App\Models\HolidayCalendar;
use App\Support\Attendance\AttendanceRecorder;
use App\Support\Holidays\CalendarRollover;
use Illuminate\Support\Carbon;

/** Feature 9 · ปฏิทินหลายฉบับ: คัดลอกจากฉบับเดิม และใช้ฉบับที่เลือกกับทั้งบริษัท (test-plan H18–H21) */
class CalendarVersionsTest extends HolidayTestCase
{
    private HolidayCalendar $old;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2027-03-01 10:00'));
        $this->old = $this->calendar(['status' => HolidayCalendar::ACTIVE]);
        $this->old->holidays()->createMany([
            ['holiday_date' => '2027-04-13', 'name' => 'วันสงกรานต์', 'type' => 'public', 'source' => 'google'],
            ['holiday_date' => '2027-05-20', 'name' => 'วันก่อตั้งบริษัท', 'type' => 'company', 'source' => 'manual'],
            ['holiday_date' => '2027-06-03', 'name' => 'วันหยุดราชการที่แก้เอง', 'type' => 'public', 'source' => 'manual'],
        ]);
        foreach (['emp', 'hr'] as $who) {
            $this->employ($this->employeeId($who), $this->old->id);
        }
    }

    private function employ(int $employeeId, ?int $calendarId): Employment
    {
        return Employment::forceCreate(['employee_id' => $employeeId, 'calendar_id' => $calendarId, 'employee_type' => 'permanent',
            'employment_type' => 'monthly', 'manpower_type' => 'new', 'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00']);
    }

    private function create(array $payload)
    {
        return $this->as('hr')->postJson('/api/v1/holiday-calendars', $payload + ['company_id' => $this->companyA->id, 'name' => 'ฉบับใหม่', 'year' => 2027]);
    }

    private function calendarOf(string $who): ?int
    {
        return Employment::where('employee_id', $this->employeeId($who))->sole()->calendar_id;
    }

    public function test_h18_copy_in_same_year_copies_every_holiday(): void
    {
        $id = $this->create(['copy_from_id' => $this->old->id])->assertCreated()->assertJsonPath('data.status', 'draft')->json('data.id');

        $columns = fn (HolidayCalendar $c) => $c->holidays()->get()->map(fn ($h) => [$h->holiday_date->toDateString(), $h->name, $h->type, $h->source])->all();
        $this->assertSame($columns($this->old), $columns(HolidayCalendar::find($id)));
        $this->assertSame(3, $this->old->holidays()->count());
    }

    public function test_h18_copy_to_another_year_keeps_company_days_and_imports_public_holidays(): void
    {
        $this->old->update(['year' => 2024]);
        $this->old->holidays()->create(['holiday_date' => '2024-02-29', 'name' => 'วันอธิกสุรทิน', 'type' => 'company', 'source' => 'manual']);

        $id = $this->create(['copy_from_id' => $this->old->id])->assertCreated()->json('data.id');
        $holidays = HolidayCalendar::find($id)->holidays()->get();

        $this->assertSame(['วันก่อตั้งบริษัท'], $holidays->where('source', 'manual')->pluck('name')->values()->all());
        $this->assertSame('2027-05-20', $holidays->firstWhere('source', 'manual')->holiday_date->toDateString());
        $this->assertCount(7, $holidays->where('source', 'google'));
    }

    public function test_h18_feed_down_still_creates_the_copy_and_reports_it(): void
    {
        $this->old->update(['year' => 2026]);
        $this->fakeFeed('down', 503);

        $response = $this->create(['copy_from_id' => $this->old->id])->assertCreated();
        $this->assertStringContainsString('นำเข้าวันหยุดราชการไทยไม่สำเร็จ', $response->json('message'));
        $this->assertSame(1, HolidayCalendar::find($response->json('data.id'))->holidays()->count());
    }

    public function test_h18_cannot_copy_from_another_company(): void
    {
        $foreign = $this->calendar(['company_id' => $this->companyB->id]);
        $this->create(['copy_from_id' => $foreign->id])->assertUnprocessable()->assertJsonValidationErrors('copy_from_id');
        $this->assertSame(0, HolidayCalendar::where('name', 'ฉบับใหม่')->count());
    }

    public function test_h19_use_for_company_switches_everyone_and_can_switch_back(): void
    {
        $new = HolidayCalendar::find($this->create(['copy_from_id' => $this->old->id])->json('data.id'));
        $new->holidays()->where('name', 'วันก่อตั้งบริษัท')->delete();
        $oldNext = $this->calendar(['year' => 2028]);
        $employee = Employee::find($this->employeeId('emp'));
        $founding = Carbon::parse('2027-05-20');
        $this->assertTrue(AttendanceRecorder::isHoliday($employee->fresh(), $founding));

        $this->as('hr')->getJson("/api/v1/holiday-calendars/{$new->id}")->assertJsonPath('meta.other_employees', 2);
        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$new->id}/use-for-company")->assertOk()->assertJsonPath('meta.changed_employees', 2);

        $this->assertSame([$new->id, $new->id], [$this->calendarOf('emp'), $this->calendarOf('hr')]);
        $this->assertFalse(AttendanceRecorder::isHoliday($employee->fresh(), $founding));
        $this->assertSame(['active', 'archived', 'archived'], [$new->fresh()->status, $this->old->fresh()->status, $oldNext->fresh()->status]);
        $this->assertSame(3, $this->old->holidays()->count());

        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$this->old->id}/use-for-company")->assertOk();
        $this->assertSame($this->old->id, $this->calendarOf('emp'));
        $this->assertSame(['archived', 'active', 'draft'], [$new->fresh()->status, $this->old->fresh()->status, $oldNext->fresh()->status]);
        $this->assertTrue(AttendanceRecorder::isHoliday($employee->fresh(), $founding));
    }

    public function test_h19_other_companies_and_resigned_employees_are_not_changed(): void
    {
        $foreign = $this->calendar(['company_id' => $this->companyB->id, 'status' => HolidayCalendar::ACTIVE]);
        Employee::find($this->employeeId('emp'))->update(['status' => Employee::STATUS_RESIGNED]);
        $new = HolidayCalendar::find($this->create(['copy_from_id' => $this->old->id])->json('data.id'));

        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$new->id}/use-for-company")->assertOk()->assertJsonPath('meta.changed_employees', 1);
        $this->assertSame($this->old->id, $this->calendarOf('emp'));
        $this->assertSame(HolidayCalendar::ACTIVE, $foreign->fresh()->status);
    }

    public function test_h20_only_a_filled_calendar_of_this_year_and_company_can_be_used(): void
    {
        $url = fn (HolidayCalendar $c) => "/api/v1/holiday-calendars/{$c->id}/use-for-company";
        $empty = $this->calendar(['name' => 'ว่าง']);
        $next = $this->calendar(['year' => 2028]);
        $foreign = $this->calendar(['company_id' => $this->companyB->id]);

        $this->as('hr')->postJson($url($empty))->assertUnprocessable()->assertJsonPath('code', 'CALENDAR_EMPTY');
        $this->as('hr')->postJson($url($next))->assertUnprocessable()->assertJsonPath('code', 'CALENDAR_NOT_CURRENT_YEAR');
        $this->as('hr')->postJson($url($foreign))->assertNotFound();
        $this->as('emp')->postJson($url($empty))->assertForbidden();
        $this->assertSame($this->old->id, $this->calendarOf('emp'));
    }

    public function test_h21_version_chosen_in_december_continues_into_the_new_year(): void
    {
        $this->old->update(['year' => 2026]);
        $this->old->holidays()->delete();
        $this->old->holidays()->create(['holiday_date' => '2026-12-10', 'name' => 'วันรัฐธรรมนูญ', 'type' => 'public', 'source' => 'google']);
        $this->travelTo(Carbon::parse('2026-12-28 10:00'));
        app(CalendarRollover::class)->prepareNextYear(now());
        $new = HolidayCalendar::find($this->create(['year' => 2026, 'copy_from_id' => $this->old->id])->json('data.id'));
        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$new->id}/use-for-company")->assertOk();

        $employee = Employee::find($this->employeeId('emp'));
        $this->assertTrue(AttendanceRecorder::isHoliday($employee, Carbon::parse('2027-01-01')));

        $this->travelTo(Carbon::parse('2027-01-01 00:05'));
        app(CalendarRollover::class)->rollover(now());
        $current = HolidayCalendar::find($this->calendarOf('emp'));
        $this->assertSame(['ฉบับใหม่', 2027, 'active'], [$current->name, $current->year, $current->status]);
        $this->assertSame(1, HolidayCalendar::where('status', HolidayCalendar::ACTIVE)->count());
    }
}
