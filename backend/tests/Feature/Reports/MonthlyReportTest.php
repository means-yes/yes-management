<?php

namespace Tests\Feature\Reports;

use App\Models\Attendance;
use App\Models\AttendancePurgeRange;
use App\Models\AuditLog;
use App\Models\EmployeeProfile;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\Holiday;
use App\Models\HolidayCalendar;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\ReportIssue;
use App\Models\SystemSetting;
use App\Models\TimeCorrection;
use App\Support\Approvals\ApprovalSteps;
use App\Support\Reports\PerformanceScore;
use Illuminate\Support\Carbon;
use Tests\Feature\Employees\EmployeeTestCase;

/**
 * Feature 13 · รายงานรายเดือน (ผู้ใช้กำหนด 28 ธ.ค. 2569 · test-plan MR1–MR21)
 * เดือนหลักคือ ก.พ. 2027 ซึ่งมีวันจันทร์–ศุกร์ 20 วัน และไม่มีวันหยุดในปฏิทินทดสอบ
 */
class MonthlyReportTest extends EmployeeTestCase
{
    private const RULES = [
        'performance_weight_on_time' => 50, 'performance_weight_presence' => 30, 'performance_weight_punch' => 20,
        'performance_level_excellent' => 98, 'performance_level_good' => 95,
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->configure($this->companyA, self::RULES);
        $this->at('2027-03-05 10:00:00');
    }

    private function at(string $datetime): void
    {
        $this->travelTo(Carbon::parse($datetime, 'Asia/Bangkok'));
    }

    private function punch(string $key, string $date, ?string $in = '09:00', ?string $out = '18:30', ?string $status = 'on_time', ?string $note = null): Attendance
    {
        return Attendance::updateOrCreate(['employee_id' => $this->employeeId($key), 'work_date' => $date], [
            'check_in' => $in ? "{$date} {$in}:00" : null, 'check_out' => $out ? "{$date} {$out}:00" : null, 'status' => $status, 'exception_note' => $note,
        ]);
    }

    /**
     * มาตรงเวลาทุกวันจันทร์–ศุกร์ของช่วง ยกเว้นวันที่ระบุ
     *
     * @param  list<string>  $except
     */
    private function fill(string $key, array $except = [], string $from = '2027-02-01', string $to = '2027-02-28'): void
    {
        for ($day = Carbon::parse($from); $day->toDateString() <= $to; $day->addDay()) {
            if (! $day->isWeekend() && ! in_array($day->toDateString(), $except, true)) {
                $this->punch($key, $day->toDateString());
            }
        }
    }

    private function leave(string $key, string $start, string $end, array $values = []): LeaveRequest
    {
        $type = LeaveType::firstOrCreate(['name' => 'ลากิจ'], ['default_days' => 3, 'max_days' => null, 'team_overlap_ok' => false]);

        return LeaveRequest::create([
            'employee_id' => $this->employeeId($key), 'leave_type_id' => $type->id, 'start_date' => $start, 'end_date' => $end,
            'period' => 'full', 'reason' => 'เหตุผลลับของใบลา', 'status' => LeaveRequest::APPROVED, ...$values,
        ]);
    }

    private function report(string $actor = 'hr', array $query = []): array
    {
        return $this->as($actor)->getJson('/api/v1/reports/monthly?'.http_build_query(['month' => '2027-02', ...$query]))->assertOk()->json('data');
    }

    private function person(array $report, string $key): array
    {
        return collect($report['people'])->firstWhere('id', $this->employeeId($key));
    }

    private function issue(string $actor = 'hr', array $body = [])
    {
        return $this->as($actor)->postJson('/api/v1/reports/monthly/issues', ['month' => '2027-02', 'sections' => ['summary', 'people'], ...$body]);
    }

    // ---------- คะแนน Performance ----------

    public function test_mr1_score_example_and_levels(): void
    {
        $this->fill('emp', ['2027-02-26']);
        foreach (['2027-02-01', '2027-02-02', '2027-02-03'] as $date) {
            $this->punch('emp', $date, '09:35', status: 'late');
        }
        $this->fill('lead');

        $report = $this->report();
        $emp = $this->person($report, 'emp');
        $this->assertSame([20, 19, 16, 3, 0, 1], [$emp['workdays'], $emp['came'], $emp['ok'], $emp['late'], $emp['half'], $emp['absent']]);
        $this->assertSame(90.6, $emp['score']);
        $this->assertEquals(['on_time' => 42.1, 'presence' => 28.5, 'punch' => 20], $emp['points']);
        $this->assertSame('watch', $emp['level']);
        $this->assertSame([3, 1], [$emp['late_ytd'], $emp['late_converted']]);
        $this->assertEquals(100, $this->person($report, 'lead')['score']);
        $this->assertSame('excellent', $this->person($report, 'lead')['level']);

        $levels = ['excellent' => 98.0, 'good' => 95.0];
        foreach (['98.0' => 'excellent', '97.9' => 'good', '95.0' => 'good', '94.9' => 'watch'] as $score => $level) {
            $this->assertSame($level, PerformanceScore::level((float) $score, $levels));
        }
    }

    public function test_mr2_missing_punch_is_deducted_until_correction_is_approved(): void
    {
        $this->fill('emp');
        $row = $this->punch('emp', '2027-02-10', '09:00', null);
        $correction = TimeCorrection::create(['attendance_id' => $row->id, 'new_check_out' => '2027-02-10 18:35:00', 'reason' => 'ลืม', 'status' => TimeCorrection::PENDING]);
        ApprovalSteps::start($correction);

        $before = $this->person($this->report(), 'emp');
        $this->assertSame(1, $before['missing_punch']);
        $this->assertEquals(99, $before['score']);
        $this->assertTrue($before['days']['2027-02-10']['missing']);

        $this->as('hr')->postJson("/api/v1/approvals/time-corrections/{$correction->id}/approve")->assertOk();
        $this->as('sa')->postJson("/api/v1/approvals/time-corrections/{$correction->id}/approve")->assertOk();

        $report = $this->report();
        $this->assertSame(0, $this->person($report, 'emp')['missing_punch']);
        $this->assertEquals(100, $this->person($report, 'emp')['score']);
        // เวลาเดิมถูกเขียนทับตอนอนุมัติ จึงบอกว่าไม่ทราบ ไม่ใช่ไม่มี
        $this->assertSame(['09:00', null, true, '18:35', 'approved'], [
            $report['corrections'][0]['old_in'], $report['corrections'][0]['old_out'], $report['corrections'][0]['old_out_unknown'],
            $report['corrections'][0]['new_out'], $report['corrections'][0]['status'],
        ]);
    }

    public function test_mr3_exempted_late_counts_as_on_time(): void
    {
        $this->fill('emp');
        $row = $this->punch('emp', '2027-02-08', '09:52', status: 'absent_half_morning');
        $this->as('hr')->postJson("/api/v1/attendances/{$row->id}/exempt", ['reason' => 'เหตุผลลับของการยกเว้น'])->assertOk();

        $report = $this->report();
        $emp = $this->person($report, 'emp');
        $this->assertEquals(100, $emp['score']);
        $this->assertSame([20, 0, 0], [$emp['ok'], $emp['late'], $emp['half']]);
        $this->assertSame('09:52', $report['exemptions'][0]['check_in']);
        $this->assertNotNull($report['exemptions'][0]['exempted_by']);
    }

    public function test_mr4_approved_leave_is_not_deducted_and_half_day_counts_half(): void
    {
        $this->fill('emp', ['2027-02-15', '2027-02-16', '2027-02-18']);
        $this->leave('emp', '2027-02-15', '2027-02-15');
        // ลาครึ่งเช้าแล้วมาทำงานบ่าย
        $this->leave('emp', '2027-02-16', '2027-02-16', ['period' => 'am', 'days' => 0.5]);
        $this->punch('emp', '2027-02-16', '13:00', status: 'leave_half_morning');
        // ลาครึ่งบ่ายแต่ไม่มีการลงเวลา: ไม่นับขาดงาน เกณฑ์เดียวกับหน้าลงเวลา
        $this->leave('emp', '2027-02-18', '2027-02-18', ['period' => 'pm', 'days' => 0.5]);

        $emp = $this->person($this->report(), 'emp');
        $this->assertEquals([19.5, 18, 2, 0, 17.5, 100], [$emp['workdays'], $emp['came'], $emp['leave'], $emp['absent'], $emp['ok'], $emp['score']]);
        $this->assertSame('leave', $emp['days']['2027-02-16']['code']);
        $this->assertEquals([['name' => 'ลากิจ', 'name_en' => null, 'days' => 2]], $emp['leave_by_type']);
    }

    // ---------- การลาและวันขาดงาน ----------

    public function test_mr5_cross_month_leave_is_split_by_month(): void
    {
        $this->fill('emp', ['2027-02-25', '2027-02-26']);
        // พฤ. 25 ก.พ. – อ. 2 มี.ค. รับค่าจ้าง 3 วัน ไม่รับค่าจ้าง 1 วัน
        $this->leave('emp', '2027-02-25', '2027-03-02', ['days' => 4, 'paid_days' => 3, 'unpaid_days' => 1]);

        $feb = $this->report();
        $this->assertEquals(['2027-02-25', '2027-02-28', 2], [$feb['leaves'][0]['start'], $feb['leaves'][0]['end'], $feb['leaves'][0]['days']]);
        $this->assertEquals([1, 2, 0], [$feb['leave_types'][0]['employees'], $feb['leave_types'][0]['paid_days'], $feb['leave_types'][0]['unpaid_days']]);

        $mar = $this->report(query: ['month' => '2027-03']);
        $this->assertEquals(['2027-03-01', '2027-03-02', 2], [$mar['leaves'][0]['start'], $mar['leaves'][0]['end'], $mar['leaves'][0]['days']]);
        $this->assertEquals([1, 1], [$mar['leave_types'][0]['paid_days'], $mar['leave_types'][0]['unpaid_days']]);
    }

    /** ใบที่คร่อมเสาร์-อาทิตย์และคร่อมเดือน (28 ธ.ค. 2569) · MR5 เป็นใบเดิมที่หักไว้ 4 วันจึงคงเดิม */
    public function test_mr20_spanned_weekend_counts_as_leave_without_moving_score(): void
    {
        $this->fill('emp', ['2027-02-25', '2027-02-26']);
        // พฤ. 25 ก.พ. – อ. 2 มี.ค. = 6 วัน · 27–28 ก.พ. เป็นเสาร์-อาทิตย์
        $this->leave('emp', '2027-02-25', '2027-03-02', ['days' => 6, 'paid_days' => 3, 'unpaid_days' => 3]);

        $feb = $this->report();
        $emp = $this->person($feb, 'emp');
        $this->assertEquals([4, 3, 1], [$feb['leaves'][0]['days'], $feb['leave_types'][0]['paid_days'], $feb['leave_types'][0]['unpaid_days']]);
        $this->assertEquals([20, 18, 4, 18, 0, 100], [$emp['workdays'], $emp['came'], $emp['leave'], $emp['ok'], $emp['absent'], $emp['score']]);
        $this->assertEquals(4, $emp['leave_by_type'][0]['days']);
        $this->assertSame('leave', $emp['days']['2027-02-27']['code']);
        $this->assertArrayNotHasKey('2027-02-20', $emp['days']);

        $mar = $this->report(query: ['month' => '2027-03']);
        $this->assertEquals([2, 0, 2], [$mar['leaves'][0]['days'], $mar['leave_types'][0]['paid_days'], $mar['leave_types'][0]['unpaid_days']]);
    }

    public function test_mr6_absences_match_attendance_page(): void
    {
        $this->fill('emp', ['2027-02-03', '2027-02-04', '2027-02-05', '2027-02-09']);
        $this->punch('emp', '2027-02-09', null, '18:00', null);
        $this->leave('emp', '2027-02-04', '2027-02-04');
        $calendar = HolidayCalendar::create(['company_id' => $this->companyA->id, 'name' => 'ปฏิทินทดสอบ', 'year' => 2027, 'status' => HolidayCalendar::ACTIVE]);
        Holiday::create(['calendar_id' => $calendar->id, 'holiday_date' => '2027-02-05', 'name' => 'วันหยุดทดสอบ', 'type' => 'company', 'source' => Holiday::SOURCE_MANUAL]);
        foreach (['emp', 'lead'] as $key) {
            Employment::updateOrCreate(['employee_id' => $this->employeeId($key)], ['calendar_id' => $calendar->id, 'employee_type' => 'permanent',
                'employment_type' => 'monthly', 'manpower_type' => 'new', 'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00']);
        }
        // lead ถูกล้างข้อมูลช่วงหนึ่ง · admin ทำงานจากบ้าน
        AttendancePurgeRange::create(['company_id' => $this->companyA->id, 'employee_ids' => [$this->employeeId('lead')], 'date_from' => '2027-02-08', 'date_to' => '2027-02-12', 'purged_at' => now()]);
        $this->users['admin']->employee->org->update(['work_place' => 'wfh']);

        $report = $this->report();
        $actual = collect($report['late_absent'])->where('status', 'absent')->map(fn (array $r) => $r['employee']['id'].'|'.$r['date'])->sort()->values()->all();
        $expected = collect($this->as('hr')->getJson('/api/v1/attendances?date_from=2027-02-01&date_to=2027-02-28')->assertOk()->json('meta.absences'))
            ->map(fn (array $r) => $r['employee']['id'].'|'.$r['work_date'])->sort()->values()->all();
        $this->assertNotEmpty($expected);
        $this->assertSame($expected, $actual);

        $this->assertSame([1, 1], [$this->person($report, 'emp')['absent'], $this->person($report, 'emp')['missing_punch']]);
        $this->assertSame([false, null, 0], [$this->person($report, 'admin')['must_attend'], $this->person($report, 'admin')['score'], $this->person($report, 'admin')['absent']]);
        $this->assertSame(19, $report['working_days']);
        $this->assertSame('วันหยุดทดสอบ', $report['holidays'][0]['name']);
    }

    public function test_mr7_days_before_first_attendance_are_not_judged(): void
    {
        $this->fill('emp', from: '2027-02-15');

        $report = $this->report();
        $emp = $this->person($report, 'emp');
        $this->assertEquals([10, 0, 100], [$emp['workdays'], $emp['absent'], $emp['score']]);
        $this->assertSame('none', $emp['days']['2027-02-12']['code']);
        $this->assertNull($report['summary']['previous']);
        $this->assertNull($emp['previous_score']);
        $this->assertCount(6, $report['trend']);
        $this->assertSame([false, null, '2027-01'], [$report['trend'][4]['judged'], $report['trend'][4]['score'], $report['trend'][4]['month']]);
        $this->assertSame([true, '2027-02'], [$report['trend'][5]['judged'], $report['trend'][5]['month']]);
    }

    /** ขึ้นปีใหม่: รายงานปีใหม่ใช้ได้เอง และรายงานเดือนของปีก่อนยังมีวันหยุดครบแม้ปฏิทินปีก่อนถูกเก็บแล้ว */
    public function test_mr21_reports_work_across_new_year_rollover(): void
    {
        $this->at('2026-12-20 10:00:00');
        $calendar = fn (string $name, int $year, string $status) => HolidayCalendar::create(['company_id' => $this->companyA->id, 'name' => $name, 'year' => $year, 'status' => $status]);
        $holiday = fn (HolidayCalendar $c, string $date, string $name) => Holiday::create(['calendar_id' => $c->id, 'holiday_date' => $date, 'name' => $name, 'type' => 'company', 'source' => Holiday::SOURCE_MANUAL]);
        $old = $calendar('ปฏิทินทดสอบ', 2026, HolidayCalendar::ACTIVE);
        $holiday($old, '2026-12-31', 'วันสิ้นปี');
        $holiday($calendar('ปฏิทินทดสอบ', 2027, HolidayCalendar::DRAFT), '2027-01-01', 'วันขึ้นปีใหม่');
        // ฉบับที่บริษัทเลิกใช้ไม่นับ
        $holiday($calendar('ฉบับที่เลิกใช้', 2026, HolidayCalendar::ARCHIVED), '2026-12-30', 'วันหยุดที่ไม่ใช้');
        Employment::updateOrCreate(['employee_id' => $this->employeeId('emp')], ['calendar_id' => $old->id, 'employee_type' => 'permanent',
            'employment_type' => 'monthly', 'manpower_type' => 'new', 'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00']);
        $this->fill('emp', ['2026-12-31'], '2026-12-01', '2026-12-31');
        foreach (['2026-12-01', '2026-12-02'] as $date) {
            $this->punch('emp', $date, '09:35', status: 'late');
        }
        $this->fill('emp', ['2027-01-01'], '2027-01-01', '2027-01-14');
        $this->punch('emp', '2027-01-04', '09:35', status: 'late');

        $this->at('2027-01-01 00:05:00');
        $this->artisan('holidays:rollover')->assertSuccessful();
        $this->assertSame(HolidayCalendar::ARCHIVED, $old->refresh()->status);

        $this->at('2027-01-15 10:00:00');
        $dec = $this->report(query: ['month' => '2026-12']);
        $this->assertSame([['2026-12-31', 'วันสิ้นปี']], array_map(fn (array $h) => [$h['date'], $h['name']], $dec['holidays']));
        $this->assertSame([22, false], [$dec['working_days'], $dec['is_draft']]);
        $this->assertSame([0, 2], [$this->person($dec, 'emp')['absent'], $this->person($dec, 'emp')['late_ytd']]);

        $jan = $this->report(query: ['month' => '2027-01']);
        $this->assertSame(['2027-01-01', 20, true], [$jan['holidays'][0]['date'], $jan['working_days'], $jan['is_draft']]);
        $this->assertSame([0, 1], [$this->person($jan, 'emp')['absent'], $this->person($jan, 'emp')['late_ytd']]);
    }

    /** ย้อนหลังหลายปี: ใช้ข้อมูลของปีนั้น ไม่ปนกับปีอื่น */
    public function test_mr22_report_of_a_year_long_past(): void
    {
        $this->fill('emp');
        $this->punch('emp', '2027-02-03', '09:35', status: 'late');
        $this->at('2028-02-10 19:00:00');
        $this->punch('emp', '2028-02-03', '09:35', status: 'late');

        $this->at('2029-03-05 10:00:00');
        $old = $this->report(query: ['month' => '2027-02']);
        $emp = $this->person($old, 'emp');
        $this->assertSame(['2027-02', false], [$old['month'], $old['is_draft']]);
        $this->assertSame([0, 1, 1], [$emp['absent'], $emp['late'], $emp['late_ytd']]);
    }

    // ---------- ฉบับร่างและประวัติการออก ----------

    public function test_mr8_unfinished_month_is_draft_and_today_counts_after_work_end(): void
    {
        $this->fill('emp', from: '2027-03-01', to: '2027-03-04');

        $report = $this->report(query: ['month' => '2027-03']);
        $this->assertTrue($report['is_draft']);
        $this->assertTrue($report['draft_reasons']['month_open']);
        $this->assertSame('2027-03-04', $report['evaluated_to']);
        $this->assertSame(0, $this->person($report, 'emp')['absent']);

        $this->at('2027-03-05 18:30:00');
        $report = $this->report(query: ['month' => '2027-03']);
        $this->assertSame('2027-03-05', $report['evaluated_to']);
        $this->assertSame(1, $this->person($report, 'emp')['absent']);
        $this->assertFalse($this->report()['is_draft']);
    }

    public function test_mr9_future_month_and_bad_sections_are_rejected(): void
    {
        $this->as('hr')->getJson('/api/v1/reports/monthly?month=2027-04')->assertStatus(422)->assertJsonValidationErrors(['month']);
        $this->as('hr')->getJson('/api/v1/reports/monthly?month=2027-13')->assertStatus(422)->assertJsonValidationErrors(['month']);
        $this->issue(body: ['month' => '2027-04'])->assertStatus(422);
        $this->issue(body: ['sections' => []])->assertStatus(422)->assertJsonValidationErrors(['sections']);
        $this->issue(body: ['sections' => ['salary']])->assertStatus(422)->assertJsonValidationErrors(['sections.0']);
        $this->assertSame(0, ReportIssue::count());
    }

    public function test_mr10_pending_request_is_issued_as_draft_with_history_and_audit(): void
    {
        $this->fill('emp');
        // คร่อมเดือน นับเป็นคำขอค้างของทั้ง 2 เดือน
        $leave = $this->leave('emp', '2027-02-26', '2027-03-01', ['status' => LeaveRequest::PENDING]);

        $this->issue()->assertCreated()
            ->assertJsonPath('data.is_draft', true)
            ->assertJsonPath('data.draft_reasons.pending', ['leave' => 1, 'time_correction' => 0, 'early_leave' => 0, 'total' => 1])
            ->assertJsonPath('data.draft_reasons.month_open', false)
            ->assertJsonPath('data.issue.id', ReportIssue::sole()->id);

        $row = ReportIssue::sole();
        $this->assertSame([$this->companyA->id, '2027-02', ['summary', 'people'], true, $this->users['hr']->id],
            [$row->company_id, $row->month, $row->sections, $row->is_draft, $row->issued_by]);
        $log = AuditLog::where('target_table', 'REPORT_ISSUE')->sole();
        $this->assertSame([$row->id, 'create', $this->companyA->id], [$log->target_id, $log->action, $log->company_id]);

        $leave->update(['status' => LeaveRequest::REJECTED]);
        $this->assertFalse($this->report()['is_draft']);
    }

    public function test_mr11_reissue_keeps_every_history_row(): void
    {
        $this->issue()->assertCreated()->assertJsonPath('data.is_draft', false);
        $this->issue('sa', ['company_id' => $this->companyA->id, 'team_id' => $this->org[$this->companyA->id]['team'], 'sections' => ['leaves']])->assertCreated();

        $rows = ReportIssue::orderBy('id')->get();
        $this->assertSame([['summary', 'people'], ['leaves']], $rows->pluck('sections')->all());
        $this->assertSame([null, $this->org[$this->companyA->id]['team']], $rows->pluck('team_id')->all());
        $this->assertSame([$this->users['hr']->id, $this->users['sa']->id], $rows->pluck('issued_by')->all());
    }

    public function test_mr19_selected_employees_are_validated_and_recorded(): void
    {
        $emp = $this->employeeId('emp');
        $this->issue(body: ['sections' => ['performance_people', 'performance_sheets'], 'employee_ids' => [$emp]])->assertCreated();
        $this->issue(body: ['sections' => ['performance_sheets']])->assertCreated();
        // ไม่ได้เลือกชุดรายบุคคล จึงไม่เก็บรายชื่อ
        $this->issue(body: ['sections' => ['summary'], 'employee_ids' => [$emp]])->assertCreated();
        $this->assertSame([[$emp], null, null], ReportIssue::orderBy('id')->get()->pluck('employee_ids')->all());
        $this->assertSame([$emp], AuditLog::where('target_table', 'REPORT_ISSUE')->orderBy('id')->first()->new_values['employee_ids']);

        foreach ([[$this->employeeId('empB')], [], [$emp, $emp], ['x']] as $ids) {
            $this->issue(body: ['sections' => ['performance_sheets'], 'employee_ids' => $ids])->assertUnprocessable();
        }
        $this->assertSame(3, ReportIssue::count());
    }

    // ---------- บุคลากร ----------

    public function test_mr12_resigned_during_month_is_included_until_last_day(): void
    {
        $this->fill('lead');
        $this->fill('emp', to: '2027-02-12');
        $id = $this->employeeId('emp');
        EmploymentPeriod::create(['employee_id' => $id, 'company_id' => $this->companyA->id, 'start_date' => '2026-01-05', 'end_date' => '2027-02-12', 'end_reason' => 'resigned']);
        $this->users['emp']->employee->update(['status' => 'resigned']);

        $report = $this->report();
        $emp = $this->person($report, 'emp');
        $this->assertEquals([10, 0, 100], [$emp['workdays'], $emp['absent'], $emp['score']]);
        $this->assertSame(['resigned', '2027-02-12'], [$report['staff']['changes'][0]['kind'], $report['staff']['changes'][0]['date']]);
        $this->assertSame([5, 0, 1, 4], [$report['staff']['opening'], $report['staff']['joined'], $report['staff']['resigned'], $report['staff']['closing']]);
        $this->assertNotContains($id, array_column($this->report(query: ['month' => '2027-03'])['people'], 'id'));
    }

    // ---------- สิทธิ์ ----------

    public function test_mr13_hr_and_admin_see_only_own_company(): void
    {
        foreach (['hr', 'admin'] as $key) {
            $this->as($key)->getJson("/api/v1/reports/monthly?month=2027-02&company_id={$this->companyB->id}")->assertNotFound()->assertJsonPath('code', 'COMPANY_NOT_FOUND');
            $this->issue($key, ['company_id' => $this->companyB->id])->assertNotFound();
        }
        $own = array_column($this->report()['people'], 'id');
        $this->assertContains($this->employeeId('emp'), $own);
        $this->assertNotContains($this->employeeId('empB'), $own);

        $this->assertSame($this->companyB->id, $this->report('sa', ['company_id' => $this->companyB->id])['company']['id']);
        $this->assertSame(0, ReportIssue::count());
    }

    public function test_mr14_team_filter_must_belong_to_company(): void
    {
        $teamA = $this->org[$this->companyA->id]['team'];
        $this->assignOrg('emp', ['team_id' => $teamA]);
        $report = $this->report(query: ['team_id' => $teamA]);
        $this->assertSame([$this->employeeId('emp')], array_column($report['people'], 'id'));
        $this->assertSame($teamA, $report['team']['id']);

        foreach (['hr', 'sa'] as $key) {
            $this->as($key)->getJson('/api/v1/reports/monthly?'.http_build_query(['month' => '2027-02', 'team_id' => $this->org[$this->companyB->id]['team']]))
                ->assertNotFound()->assertJsonPath('code', 'TEAM_NOT_FOUND');
        }
    }

    public function test_mr15_lead_and_employee_are_forbidden(): void
    {
        foreach (['lead', 'emp'] as $key) {
            $this->as($key)->getJson('/api/v1/reports/monthly?month=2027-02')->assertForbidden();
            $this->issue($key)->assertForbidden();
        }
    }

    // ---------- กติกาในตั้งค่าระบบ ----------

    public function test_mr16_performance_rules_are_validated_and_take_effect_immediately(): void
    {
        $this->fill('emp', ['2027-02-26']);
        $url = "/api/v1/system-settings/{$this->companyA->id}";
        $body = [
            'checkin_open_time' => '08:30', 'work_start' => '09:30', 'late_threshold' => '09:40', 'half_day_split' => '12:30', 'work_end' => '18:30',
            'late_count_limit' => 3, 'reminder_minutes' => 10, 'approval_deadline_days' => 3, 'pre_probation_days' => 15, 'pre_probation_alert_days' => 5,
            'probation_days' => 119, 'probation_alert_days' => 20, 'leave_hours_per_day' => 8, 'upcoming_alert_days' => 7,
        ];
        $this->assertSame(98.5, $this->person($this->report(), 'emp')['score']);

        // น้ำหนักรวมไม่เท่ากับ 100 · ระดับดีไม่ต่ำกว่าดีเยี่ยม · เกิน 100 · ส่งไม่ครบชุด
        $this->as('sa')->putJson($url, [...$body, ...self::RULES, 'performance_weight_punch' => 30])->assertStatus(422)->assertJsonValidationErrors(['performance_weight_on_time']);
        $this->as('sa')->putJson($url, [...$body, ...self::RULES, 'performance_level_good' => 98])->assertStatus(422)->assertJsonValidationErrors(['performance_level_good']);
        $this->as('sa')->putJson($url, [...$body, ...self::RULES, 'performance_level_excellent' => 101])->assertStatus(422)->assertJsonValidationErrors(['performance_level_excellent']);
        $this->as('sa')->putJson($url, [...$body, 'performance_weight_on_time' => 100])->assertStatus(422)->assertJsonValidationErrors(['performance_weight_punch', 'performance_level_good']);
        // ไม่ส่งมา = คงค่าเดิม
        $this->as('sa')->putJson($url, $body)->assertOk()->assertJsonPath('data.performance_weight_on_time', 50);

        $this->as('sa')->putJson($url, [...$body, 'performance_weight_on_time' => 0, 'performance_weight_presence' => 100, 'performance_weight_punch' => 0,
            'performance_level_excellent' => 95.5, 'performance_level_good' => 90])->assertOk()->assertJsonPath('data.performance_level_excellent', 95.5);
        $report = $this->report();
        $this->assertEquals([95, 'good'], [$this->person($report, 'emp')['score'], $this->person($report, 'emp')['level']]);
        $this->assertSame(95.5, $report['performance_rules']['levels']['excellent']);
    }

    public function test_mr17_missing_rules_give_no_score(): void
    {
        $this->fill('emp');
        SystemSetting::forCompany($this->companyA->id)->update(['performance_weight_punch' => null]);

        $report = $this->report();
        $this->assertNull($report['performance_rules']);
        $emp = $this->person($report, 'emp');
        $this->assertSame([null, null, null, 20], [$emp['score'], $emp['points'], $emp['level'], $emp['came']]);
    }

    // ---------- ข้อมูลส่วนบุคคล ----------

    public function test_mr18_payload_has_no_sensitive_data(): void
    {
        $this->setGender('emp', 'male');
        EmployeeProfile::where('employee_id', $this->employeeId('emp'))->update(['birth_date' => '1987-02-14']);
        $this->fill('emp', ['2027-02-25']);
        $this->leave('emp', '2027-02-25', '2027-02-25');
        $this->punch('emp', '2027-02-08', '09:52', status: 'late', note: 'เหตุผลลับของการยกเว้น')->update(['ip_address' => '203.0.113.77']);
        $row = $this->punch('emp', '2027-02-09');
        TimeCorrection::create(['attendance_id' => $row->id, 'new_check_out' => '2027-02-09 19:00:00', 'reason' => 'เหตุผลลับของการแก้เวลา', 'status' => TimeCorrection::REJECTED]);

        $report = $this->report();
        $this->assertSame([14, 2, ['day', 'month', 'employee']], [$report['birthdays'][0]['day'], $report['birthdays'][0]['month'], array_keys($report['birthdays'][0])]);
        $this->assertCount(1, $report['leaves']);
        $this->assertCount(1, $report['exemptions']);
        $this->assertCount(1, $report['corrections']);

        $json = json_encode($report, JSON_UNESCAPED_UNICODE);
        foreach (['เหตุผลลับ', '1987', '203.0.113.77'] as $secret) {
            $this->assertStringNotContainsString($secret, $json);
        }
        foreach (['reason', 'exception_note', 'national_id', 'passport', 'birth_date', 'ip_address', 'latitude', 'longitude', 'attachments'] as $key) {
            $this->assertStringNotContainsString("\"{$key}\"", $json);
        }
    }
}
