<?php

namespace Tests\Feature\Holidays;

use App\Models\AuditLog;
use App\Models\Employment;
use App\Models\HolidayCalendar;
use App\Support\Holidays\CalendarRollover;
use Illuminate\Support\Carbon;

/** Feature 9 · ปฏิทินวันหยุด สิทธิ์ และการขึ้นปีใหม่อัตโนมัติ */
class HolidayCalendarTest extends HolidayTestCase
{
    public function test_hr_manages_calendars_and_holidays_of_own_company(): void
    {
        $id = $this->as('hr')->postJson('/api/v1/holiday-calendars', ['company_id' => $this->companyA->id, 'name' => 'ปฏิทินสำนักงาน', 'year' => 2027])
            ->assertCreated()->assertJsonPath('data.status', 'draft')->json('data.id');
        $this->as('hr')->postJson('/api/v1/holiday-calendars', ['company_id' => $this->companyA->id, 'name' => 'ปฏิทินสำนักงาน', 'year' => 2027])
            ->assertStatus(422)->assertJsonValidationErrors(['name']);
        $this->as('hr')->postJson('/api/v1/holiday-calendars', ['company_id' => $this->companyB->id, 'name' => 'X', 'year' => 2027])
            ->assertStatus(422)->assertJsonValidationErrors(['company_id']);

        $holidayId = $this->as('hr')->postJson("/api/v1/holiday-calendars/{$id}/holidays", ['holiday_date' => '2027-06-01', 'name' => 'วันก่อตั้งบริษัท', 'type' => 'company'])
            ->assertCreated()->assertJsonPath('data.source', 'manual')->json('data.id');
        $this->as('hr')->postJson("/api/v1/holiday-calendars/{$id}/holidays", ['holiday_date' => '2028-01-01', 'name' => 'ผิดปี', 'type' => 'company'])
            ->assertStatus(422)->assertJsonValidationErrors(['holiday_date']);
        $this->as('hr')->putJson("/api/v1/holidays/{$holidayId}", ['holiday_date' => '2027-06-02', 'name' => 'วันก่อตั้งบริษัท', 'type' => 'company'])->assertOk();
        $this->as('hr')->putJson("/api/v1/holiday-calendars/{$id}", ['name' => 'ปฏิทินสำนักงาน', 'status' => 'archived'])->assertOk();
        $this->as('hr')->deleteJson("/api/v1/holidays/{$holidayId}")->assertStatus(409)->assertJsonPath('code', 'CALENDAR_ARCHIVED');

        $this->assertSame(['create', 'create', 'update', 'update'], AuditLog::whereIn('target_table', ['HOLIDAY_CALENDAR', 'HOLIDAY'])->orderBy('id')->pluck('action')->all());
    }

    public function test_everyone_views_own_company_calendars_only(): void
    {
        $mine = $this->calendar(['status' => HolidayCalendar::ACTIVE]);
        $other = $this->calendar(['company_id' => $this->companyB->id]);

        $this->as('emp')->getJson('/api/v1/holiday-calendars')->assertOk()->assertJsonCount(1, 'data');
        $this->as('emp')->getJson("/api/v1/holiday-calendars/{$mine->id}")->assertOk();
        $this->as('emp')->getJson("/api/v1/holiday-calendars/{$other->id}")->assertNotFound();
        $this->as('emp')->postJson('/api/v1/holiday-calendars', [])->assertForbidden();
        $this->as('hr')->putJson("/api/v1/holiday-calendars/{$other->id}", ['name' => 'X', 'status' => 'draft'])->assertNotFound();
        $this->as('sa')->getJson('/api/v1/holiday-calendars')->assertJsonCount(2, 'data');
    }

    public function test_active_or_used_calendar_cannot_be_deleted(): void
    {
        $active = $this->calendar(['status' => HolidayCalendar::ACTIVE]);
        $used = $this->calendar(['year' => 2028]);
        Employment::forceCreate(['employee_id' => $this->employeeId('emp'), 'calendar_id' => $used->id, 'employee_type' => 'permanent',
            'employment_type' => 'monthly', 'manpower_type' => 'new', 'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00']);

        $this->as('hr')->deleteJson("/api/v1/holiday-calendars/{$active->id}")->assertStatus(409)->assertJsonPath('code', 'CALENDAR_ACTIVE');
        $this->as('hr')->deleteJson("/api/v1/holiday-calendars/{$used->id}")->assertStatus(409)->assertJsonPath('code', 'CALENDAR_IN_USE');
        $this->as('hr')->deleteJson('/api/v1/holiday-calendars/'.$this->calendar(['year' => 2029])->id)->assertOk();
    }

    public function test_december_job_prepares_next_year_draft_once_and_retries_failed_import(): void
    {
        $this->calendar(['year' => 2026, 'status' => HolidayCalendar::ACTIVE]);
        $rollover = app(CalendarRollover::class);

        $this->fakeFeed('down', 503);
        $rollover->prepareNextYear(Carbon::parse('2026-12-01'));
        $draft = HolidayCalendar::where('year', 2027)->sole();
        $this->assertSame([HolidayCalendar::DRAFT, 0], [$draft->status, $draft->holidays()->count()]);

        $this->fakeFeed();
        $rollover->prepareNextYear(Carbon::parse('2026-12-02'));
        $rollover->prepareNextYear(Carbon::parse('2026-12-03'));
        $this->assertSame(1, HolidayCalendar::where('year', 2027)->count());
        $this->assertSame(7, $draft->holidays()->count());
    }

    public function test_new_year_rollover_activates_draft_archives_old_and_moves_employees(): void
    {
        $old = $this->calendar(['year' => 2026, 'status' => HolidayCalendar::ACTIVE]);
        $next = $this->calendar(['year' => 2027]);
        $employment = Employment::forceCreate(['employee_id' => $this->employeeId('emp'), 'calendar_id' => $old->id, 'employee_type' => 'permanent',
            'employment_type' => 'monthly', 'manpower_type' => 'new', 'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00']);

        $this->artisan('holidays:rollover')->assertSuccessful(); // วันนี้ในเทสต์คือปี 2026 จึงไม่มี draft ปีปัจจุบันให้เปิด
        $this->assertSame(HolidayCalendar::ACTIVE, $old->fresh()->status);

        app(CalendarRollover::class)->rollover(Carbon::parse('2027-01-01'));
        $this->assertSame(HolidayCalendar::ARCHIVED, $old->fresh()->status);
        $this->assertSame(HolidayCalendar::ACTIVE, $next->fresh()->status);
        $this->assertSame($next->id, $employment->fresh()->calendar_id);
    }
}
