<?php

namespace Tests\Feature\Leave;

use App\Models\Attachment;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\Holiday;
use App\Models\HolidayCalendar;
use App\Models\LeaveQuota;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Probation;
use App\Models\Role;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Tests\Feature\Employees\EmployeeTestCase;

/** Feature 5 · ใบลา (test-plan Q6–Q14 และสิทธิ์) · 2027-03-01 เป็นวันจันทร์ */
class LeaveRequestTest extends EmployeeTestCase
{
    /** @var array<string, int> */
    private array $types = [];

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        foreach ([
            // ค่าตาม SettingsSeeder · default_days = วันรับค่าจ้าง · max_days = วันสูงสุดรวมไม่รับค่าจ้าง (null = ไม่จำกัด)
            ['name' => 'พักร้อน', 'default_days' => 6, 'max_days' => 6, 'team_overlap_ok' => false],
            ['name' => 'ลากิจ', 'default_days' => 3, 'max_days' => null, 'team_overlap_ok' => false],
            ['name' => 'ลาป่วย', 'default_days' => 30, 'max_days' => 30, 'team_overlap_ok' => true, 'cert_required_days' => 3],
            ['name' => 'ลาคลอด', 'default_days' => 60, 'max_days' => 120, 'team_overlap_ok' => true, 'probation_exempt' => true, 'counts_holidays' => true],
        ] as $type) {
            $this->types[$type['name']] = LeaveType::create($type)->id;
        }
        $this->travelTo(Carbon::parse('2027-03-01 10:00:00', 'Asia/Bangkok'));

        // emp และ lead อยู่ทีมเดียวกัน ทำงานมาเกิน 1 ปี
        foreach (['emp', 'lead', 'hr'] as $key) {
            $this->prepare($key);
        }
        // ลาคลอดใช้ได้เฉพาะพนักงานหญิง เทสต์ที่ยื่นลาคลอดใช้ emp และ lead
        $this->setGender('emp', 'female');
        $this->setGender('lead', 'female');
    }

    private function prepare(string $key, string $start = '2026-01-05', ?int $calendarId = null): void
    {
        $employeeId = $this->employeeId($key);
        Employment::updateOrCreate(['employee_id' => $employeeId], [
            'employee_type' => 'permanent', 'employment_type' => 'monthly', 'manpower_type' => 'new',
            'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00', 'calendar_id' => $calendarId,
        ]);
        EmploymentPeriod::updateOrCreate(['employee_id' => $employeeId], ['company_id' => $this->companyA->id, 'start_date' => $start]);
        $this->assignOrg($key, ['team_id' => $this->org[$this->companyA->id]['team']]);
    }

    private function submit(string $key, array $body)
    {
        return $this->as($key)->postJson('/api/v1/leaves', array_merge(['period' => 'full', 'reason' => 'ธุระส่วนตัว'], $body));
    }

    public function test_employee_submits_and_lists_own_leave(): void
    {
        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-02', 'end_date' => '2027-03-03', 'total_days' => 99])
            ->assertCreated()
            ->assertJsonPath('data.status', 'pending')
            ->assertJsonPath('data.total_days', 2) // ไม่เชื่อ total_days ที่ส่งมา
            ->assertJsonPath('data.leave_type_name', 'ลากิจ');

        $this->as('emp')->getJson('/api/v1/me/leaves?year=2027')->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('meta.reason_edit_limit', 1)
            ->assertJsonPath('meta.server_date', '2027-03-01');
        $this->as('lead')->getJson('/api/v1/me/leaves')->assertJsonCount(0, 'data');
    }

    public function test_all_roles_can_read_leave_types_but_only_sa_edits(): void
    {
        $this->as('emp')->getJson('/api/v1/leave-types')->assertOk()->assertJsonCount(4, 'data');
        $this->as('hr')->postJson('/api/v1/leave-types', ['name' => 'ลาบวช', 'default_days' => 15, 'team_overlap_ok' => true])->assertForbidden();
    }

    /** ลาคลอดแสดงและยื่นได้เฉพาะพนักงานหญิง · HR ขึ้นไปขอ scope=all เห็นทุกประเภท */
    public function test_maternity_is_female_only(): void
    {
        $this->setGender('emp', 'male');
        $names = fn (string $who, string $q = '') => collect($this->as($who)->getJson("/api/v1/leave-types{$q}")->assertOk()->json('data'))->pluck('name');

        $this->assertNotContains('ลาคลอด', $names('emp'));
        $this->assertNotContains('ลาคลอด', $names('emp', '?scope=all')); // Employee ขอ scope=all ไม่มีผล
        $this->assertNotContains('ลาคลอด', $this->as('emp')->getJson('/api/v1/me/leave-quotas')->json('data.quotas.*.leave_type_name'));
        $this->assertContains('ลาคลอด', $names('lead'));
        $this->assertContains('ลาคลอด', $names('hr', '?scope=all'));
        // แถวโควตาของพนักงานชายไม่มีลาคลอดแม้ HR เปิดดู (ผู้ใช้สั่ง 21 ธ.ค. 2569)
        $this->assertNotContains('ลาคลอด', $this->as('hr')->getJson('/api/v1/employees/'.$this->employeeId('emp').'/leave-quotas')->json('data.quotas.*.leave_type_name'));

        $this->submit('emp', ['leave_type_id' => $this->types['ลาคลอด'], 'start_date' => '2027-03-02', 'end_date' => '2027-03-03'])
            ->assertStatus(422)->assertJsonPath('code', 'LEAVE_TYPE_NOT_ALLOWED');
        $this->submit('lead', ['leave_type_id' => $this->types['ลาคลอด'], 'start_date' => '2027-03-02', 'end_date' => '2027-03-03'])
            ->assertCreated();
    }

    public function test_q6_half_day_and_q7_holiday_not_charged(): void
    {
        $calendar = HolidayCalendar::create(['company_id' => $this->companyA->id, 'name' => 'ปฏิทิน', 'year' => 2027, 'status' => HolidayCalendar::ACTIVE]);
        Holiday::create(['calendar_id' => $calendar->id, 'holiday_date' => '2027-03-08', 'name' => 'วันหยุดทดสอบ', 'type' => 'company', 'source' => Holiday::SOURCE_MANUAL]);
        $this->prepare('emp', calendarId: $calendar->id);

        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'period' => 'am', 'start_date' => '2027-03-02', 'end_date' => '2027-03-05'])
            ->assertCreated()->assertJsonPath('data.total_days', 0.5)->assertJsonPath('data.end_date', '2027-03-02');
        // ศุกร์ 5 – จันทร์ 8 (วันหยุด) = 1 วัน
        $this->submit('emp', ['leave_type_id' => $this->types['พักร้อน'], 'start_date' => '2027-03-05', 'end_date' => '2027-03-08'])
            ->assertCreated()->assertJsonPath('data.total_days', 1);
        // Q23: ศุกร์ 19 – จันทร์ 22 คร่อมเสาร์-อาทิตย์ = 4 วัน
        $this->submit('emp', ['leave_type_id' => $this->types['พักร้อน'], 'start_date' => '2027-03-19', 'end_date' => '2027-03-22'])
            ->assertCreated()->assertJsonPath('data.total_days', 4)->assertJsonPath('data.paid_days', 4);
        // Q14:ลาคลอดนับวันหยุดด้วย
        $this->submit('emp', ['leave_type_id' => $this->types['ลาคลอด'], 'start_date' => '2027-03-12', 'end_date' => '2027-03-15'])
            ->assertCreated()->assertJsonPath('data.total_days', 4);
    }

    public function test_q8_quota_exceeded_counts_pending_requests(): void
    {
        // พักร้อนไม่มีลาไม่รับค่าจ้าง (max_days = วันรับค่าจ้าง 6)
        $this->submit('emp', ['leave_type_id' => $this->types['พักร้อน'], 'start_date' => '2027-03-02', 'end_date' => '2027-03-05'])->assertCreated();
        // เหลือ 2 วัน (6 - 4 ที่รออนุมัติ)
        $this->submit('emp', ['leave_type_id' => $this->types['พักร้อน'], 'start_date' => '2027-03-09', 'end_date' => '2027-03-11'])
            ->assertStatus(422)->assertJsonPath('code', 'LEAVE_QUOTA_EXCEEDED');
        $this->submit('emp', ['leave_type_id' => $this->types['พักร้อน'], 'start_date' => '2027-03-09', 'end_date' => '2027-03-10'])->assertCreated();
    }

    public function test_q9_team_overlap_blocked_except_sick_and_maternity(): void
    {
        $this->submit('lead', ['leave_type_id' => $this->types['พักร้อน'], 'start_date' => '2027-03-02', 'end_date' => '2027-03-03'])->assertCreated();

        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-03'])
            ->assertStatus(422)->assertJsonPath('code', 'LEAVE_TEAM_OVERLAP');
        $this->submit('emp', ['leave_type_id' => $this->types['ลาป่วย'], 'start_date' => '2027-03-03'])->assertCreated();
        // ทีมอื่นลาซ้อนได้
        $this->assignOrg('hr', ['team_id' => null]);
        $this->submit('hr', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-03'])->assertCreated();
    }

    public function test_own_overlap_is_rejected_but_am_and_pm_can_coexist(): void
    {
        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'period' => 'am', 'start_date' => '2027-03-02'])->assertCreated();
        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'period' => 'pm', 'start_date' => '2027-03-02'])->assertCreated();
        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-02'])
            ->assertStatus(422)->assertJsonPath('code', 'LEAVE_DATE_INVALID');
    }

    // ---------- ลารายชั่วโมง และรับ/ไม่รับค่าจ้าง (ทีมตกลง 11 ธ.ค. 2569) ----------

    private function hourly(string $key, string $from, string $to, string $date = '2027-03-02', string $type = 'ลากิจ')
    {
        return $this->submit($key, ['leave_type_id' => $this->types[$type], 'period' => 'hourly', 'start_date' => $date,
            'end_date' => '2027-03-09', 'start_time' => $from, 'end_time' => $to]);
    }

    public function test_hourly_leave_is_charged_by_hours_per_day_from_settings(): void
    {
        // 2 ชั่วโมง ÷ 8 = 0.25 วัน · วันสิ้นสุดเป็นวันเดียวกับวันเริ่มเสมอ
        $this->hourly('emp', '10:30', '12:30')->assertCreated()
            ->assertJsonPath('data.period', 'hourly')
            ->assertJsonPath('data.end_date', '2027-03-02')
            ->assertJsonPath('data.start_time', '10:30')
            ->assertJsonPath('data.end_time', '12:30')
            ->assertJsonPath('data.hours', 2)
            ->assertJsonPath('data.total_days', 0.25);

        // CEO แก้ชั่วโมงทำงานต่อวันแล้วมีผลทันที: 3 ชั่วโมง ÷ 6 = 0.5 วัน
        $this->configure($this->companyA, ['leave_hours_per_day' => 6]);
        $this->hourly('emp', '14:30', '17:30')->assertCreated()->assertJsonPath('data.total_days', 0.5);

        $this->as('emp')->getJson('/api/v1/me/leaves')->assertOk()->assertJsonPath('meta.leave_time_rules', [
            'work_start' => '09:30', 'work_end' => '18:30', 'half_day_split' => '12:30', 'hours_per_day' => 6,
        ]);
    }

    public function test_hourly_leave_time_rules(): void
    {
        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'period' => 'hourly', 'start_date' => '2027-03-02'])
            ->assertStatus(422)->assertJsonValidationErrors(['start_time', 'end_time']);
        // นอกเวลางาน 09:30–18:30
        $this->hourly('emp', '08:30', '10:30')->assertStatus(422)->assertJsonPath('code', 'LEAVE_TIME_INVALID');
        $this->hourly('emp', '17:30', '19:30')->assertStatus(422)->assertJsonPath('code', 'LEAVE_TIME_INVALID');
        // ไม่เต็มชั่วโมง และเวลาสิ้นสุดไม่หลังเวลาเริ่ม
        $this->hourly('emp', '10:30', '11:00')->assertStatus(422)->assertJsonPath('code', 'LEAVE_TIME_INVALID');
        $this->hourly('emp', '11:30', '10:30')->assertStatus(422)->assertJsonPath('code', 'LEAVE_TIME_INVALID');
        // 8 ชั่วโมงขึ้นไปเท่ากับ 1 วัน ต้องเลือกเต็มวัน
        $this->hourly('emp', '09:30', '17:30')->assertStatus(422)->assertJsonPath('code', 'LEAVE_TIME_INVALID');
        // วันหยุดไม่ต้องลา
        $this->hourly('emp', '10:30', '11:30', '2027-03-06')->assertStatus(422)->assertJsonPath('code', 'LEAVE_DATE_INVALID');
        $this->assertSame(0, LeaveRequest::count());
    }

    public function test_hourly_overlap_uses_time_ranges(): void
    {
        // ครึ่งเช้า 09:30–12:30 (half_day_split)
        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'period' => 'am', 'start_date' => '2027-03-02'])->assertCreated();
        $this->hourly('emp', '11:30', '13:30')->assertStatus(422)->assertJsonPath('code', 'LEAVE_DATE_INVALID');
        $this->hourly('emp', '12:30', '14:30')->assertCreated();
        $this->hourly('emp', '13:30', '15:30')->assertStatus(422)->assertJsonPath('code', 'LEAVE_DATE_INVALID');
        $this->hourly('emp', '15:30', '16:30')->assertCreated();

        // ทีมเดียวกันลารายชั่วโมงคนละช่วงเวลาได้ ช่วงเดียวกันไม่ได้
        $this->hourly('lead', '16:30', '18:30')->assertCreated();
        $this->hourly('lead', '15:30', '16:30', '2027-03-02')->assertStatus(422);
    }

    public function test_days_beyond_paid_quota_become_unpaid_up_to_max_days(): void
    {
        // ลากิจรับค่าจ้าง 3 วัน ลาไม่รับค่าจ้างได้ไม่จำกัด: 5 วัน = รับ 3 + ไม่รับ 2
        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-08', 'end_date' => '2027-03-12'])
            ->assertCreated()->assertJsonPath('data.total_days', 5)->assertJsonPath('data.paid_days', 3)->assertJsonPath('data.unpaid_days', 2);
        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-15'])
            ->assertCreated()->assertJsonPath('data.paid_days', 0)->assertJsonPath('data.unpaid_days', 1);

        // ลาคลอดรับค่าจ้าง 60 วัน ลาได้สูงสุด 120 วัน (นับวันหยุด)
        $this->submit('lead', ['leave_type_id' => $this->types['ลาคลอด'], 'start_date' => '2027-03-02', 'end_date' => '2027-06-30'])
            ->assertStatus(422)->assertJsonPath('code', 'LEAVE_QUOTA_EXCEEDED');
        $this->submit('lead', ['leave_type_id' => $this->types['ลาคลอด'], 'start_date' => '2027-03-02', 'end_date' => '2027-06-29'])
            ->assertCreated()->assertJsonPath('data.total_days', 120)->assertJsonPath('data.paid_days', 60)->assertJsonPath('data.unpaid_days', 60);

        // พักร้อนไม่มีลาไม่รับค่าจ้าง (max_days = 6)
        $this->submit('hr', ['leave_type_id' => $this->types['พักร้อน'], 'start_date' => '2027-03-01', 'end_date' => '2027-03-09'])
            ->assertStatus(422)->assertJsonPath('code', 'LEAVE_QUOTA_EXCEEDED');
    }

    public function test_q10_three_sick_days_require_certificate(): void
    {
        $body = ['leave_type_id' => $this->types['ลาป่วย'], 'start_date' => '2027-03-02', 'end_date' => '2027-03-04'];
        $this->submit('emp', $body)->assertStatus(422)->assertJsonPath('code', 'MEDICAL_CERT_REQUIRED');

        $this->as('emp')->post('/api/v1/leaves', array_merge($body, [
            'period' => 'full', 'reason' => 'ไข้หวัดใหญ่', 'medical_cert' => UploadedFile::fake()->create('cert.pdf', 100, 'application/pdf'),
        ]), ['Accept' => 'application/json'])->assertCreated()->assertJsonPath('data.medical_cert_name', 'cert.pdf');

        $attachment = Attachment::sole();
        Storage::disk('local')->assertExists($attachment->file_url);
        // เนื้อไฟล์ถูกเข้ารหัส ไม่ใช่ไฟล์ PDF เดิม
        $this->assertStringNotContainsString('%PDF', Storage::disk('local')->get($attachment->file_url));
        $this->as('emp')->getJson('/api/v1/me/leaves')->assertJsonMissingPath('data.0.file_url');
    }

    /** แนบใบรับรองแพทย์ย้อนหลัง (24 ธ.ค. 2569 · test-plan MC1–MC3) */
    private function attach(string $key, int $id, ?UploadedFile $file = null)
    {
        return $this->as($key)->post("/api/v1/leaves/{$id}/attachments", [
            'medical_cert' => $file ?? UploadedFile::fake()->createWithContent('cert.pdf', '%PDF-1.4 test'),
        ], ['Accept' => 'application/json']);
    }

    private function sickLeave(): int
    {
        return $this->submit('emp', ['leave_type_id' => $this->types['ลาป่วย'], 'start_date' => '2027-03-02'])->assertCreated()->json('data.id');
    }

    public function test_mc1_certificate_can_be_attached_after_submitting(): void
    {
        $id = $this->sickLeave();
        $this->as('emp')->getJson('/api/v1/me/leaves')->assertJsonPath('data.0.has_attachment', false);
        // อนุมัติแล้วยังแนบย้อนหลังได้
        $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/approve")->assertOk();

        $this->attach('emp', $id)->assertSuccessful()->assertJsonPath('data.has_attachment', true)->assertJsonPath('data.status', 'approved');
        $attachment = Attachment::sole();
        $this->assertStringNotContainsString('%PDF', Storage::disk('local')->get($attachment->file_url));
        $this->as('sa')->getJson("/api/v1/approvals/leave/{$id}")->assertJsonPath('data.detail.attachments.0.id', $attachment->id);
        $this->assertSame('%PDF-1.4 test', $this->as('sa')->get("/api/v1/approvals/attachments/{$attachment->id}")->assertOk()->getContent());
    }

    public function test_mc2_certificate_attach_is_refused_when_not_allowed(): void
    {
        $id = $this->sickLeave();
        $this->attach('lead', $id)->assertNotFound()->assertJsonPath('code', 'LEAVE_NOT_FOUND');
        $this->attach('emp', $id)->assertSuccessful();
        $this->attach('emp', $id)->assertStatus(409)->assertJsonPath('code', 'LEAVE_CANNOT_ATTACH');

        foreach ([LeaveRequest::REJECTED, LeaveRequest::CANCELLED] as $status) {
            Attachment::query()->delete();
            LeaveRequest::whereKey($id)->update(['status' => $status]);
            $this->attach('emp', $id)->assertStatus(409)->assertJsonPath('code', 'LEAVE_CANNOT_ATTACH');
        }
        $this->assertCount(1, Storage::disk('local')->allFiles());
    }

    public function test_mc3_certificate_file_is_validated(): void
    {
        $id = $this->sickLeave();
        $this->attach('emp', $id, UploadedFile::fake()->create('cert.exe', 10, 'application/x-msdownload'))->assertStatus(422)->assertJsonValidationErrors('medical_cert');
        $this->attach('emp', $id, UploadedFile::fake()->create('cert.pdf', 5121, 'application/pdf'))->assertStatus(422)->assertJsonValidationErrors('medical_cert');
        $this->as('emp')->postJson("/api/v1/leaves/{$id}/attachments")->assertStatus(422)->assertJsonValidationErrors('medical_cert');
        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    public function test_q11_reason_can_be_edited_once_after_need_reason(): void
    {
        $id = $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-02'])->json('data.id');
        $this->as('emp')->patchJson("/api/v1/leaves/{$id}/reason", ['reason' => 'x'])->assertStatus(409)->assertJsonPath('code', 'LEAVE_NOT_EDITABLE');

        // Feature 7 ขอเหตุผลเพิ่ม
        LeaveRequest::whereKey($id)->update(['status' => LeaveRequest::NEED_REASON]);
        $this->as('emp')->patchJson("/api/v1/leaves/{$id}/reason", ['reason' => 'พาบุตรไปฉีดวัคซีน'])->assertOk()
            ->assertJsonPath('data.status', 'pending')->assertJsonPath('data.edit_count', 1);

        LeaveRequest::whereKey($id)->update(['status' => LeaveRequest::NEED_REASON]);
        $this->as('emp')->patchJson("/api/v1/leaves/{$id}/reason", ['reason' => 'ครั้งที่สอง'])
            ->assertStatus(422)->assertJsonPath('code', 'LEAVE_REASON_EDIT_LIMIT_EXCEEDED');
        $this->as('lead')->patchJson("/api/v1/leaves/{$id}/reason", ['reason' => 'x'])->assertNotFound()->assertJsonPath('code', 'LEAVE_NOT_FOUND');
    }

    public function test_q12_q13_maternity_during_probation_up_to_quota(): void
    {
        $period = EmploymentPeriod::where('employee_id', $this->employeeId('emp'))->sole();
        Probation::create(['employee_id' => $this->employeeId('emp'), 'period_id' => $period->id, 'stage' => Probation::STAGE_MAIN,
            'status' => Probation::STATUS_IN, 'days' => 119, 'start_date' => '2027-01-04', 'end_date' => '2027-05-02', 'alert_date' => '2027-04-12']);

        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-02'])
            ->assertStatus(422)->assertJsonPath('code', 'LEAVE_QUOTA_EXCEEDED');
        // Q13: 121 วันเกินวันลาสูงสุด 120 วัน (รับค่าจ้าง 60 + ไม่รับค่าจ้าง 60)
        $this->submit('emp', ['leave_type_id' => $this->types['ลาคลอด'], 'start_date' => '2027-03-02', 'end_date' => '2027-06-30'])
            ->assertStatus(422)->assertJsonPath('code', 'LEAVE_QUOTA_EXCEEDED');
        $this->submit('emp', ['leave_type_id' => $this->types['ลาคลอด'], 'start_date' => '2027-03-02', 'end_date' => '2027-06-29'])
            ->assertCreated()->assertJsonPath('data.total_days', 120);
    }

    public function test_a12_next_year_allowed_but_not_beyond_or_across_years(): void
    {
        // ปีหน้าใช้โควตาของปีหน้า จึงไม่ถูกหักจากปีนี้
        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-02', 'end_date' => '2027-03-04'])->assertCreated();
        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2028-01-04', 'end_date' => '2028-01-06'])
            ->assertCreated()->assertJsonPath('data.total_days', 3);

        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2029-01-03'])
            ->assertStatus(422)->assertJsonPath('code', 'LEAVE_DATE_INVALID');
        $this->submit('emp', ['leave_type_id' => $this->types['พักร้อน'], 'start_date' => '2027-12-30', 'end_date' => '2028-01-04'])
            ->assertStatus(422)->assertJsonPath('code', 'LEAVE_DATE_INVALID');
        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2026-12-28'])
            ->assertStatus(422)->assertJsonPath('code', 'LEAVE_DATE_INVALID');
        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-06']) // วันเสาร์
            ->assertStatus(422)->assertJsonPath('code', 'LEAVE_DATE_INVALID');
    }

    public function test_a3_days_are_stored_at_submission(): void
    {
        $id = $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-02', 'end_date' => '2027-03-03'])->json('data.id');
        $this->assertSame(2.0, LeaveRequest::find($id)->days);
    }

    public function test_a3_employee_cancels_pending_leave_and_quota_is_freed(): void
    {
        $id = $this->submit('emp', ['leave_type_id' => $this->types['พักร้อน'], 'start_date' => '2027-03-02', 'end_date' => '2027-03-05'])->json('data.id');
        $this->submit('emp', ['leave_type_id' => $this->types['พักร้อน'], 'start_date' => '2027-03-09', 'end_date' => '2027-03-11'])->assertStatus(422); // เหลือ 2 วัน

        $this->as('lead')->postJson("/api/v1/leaves/{$id}/cancel")->assertNotFound();
        $this->as('emp')->postJson("/api/v1/leaves/{$id}/cancel")->assertOk()
            ->assertJsonPath('data.status', 'cancelled')->assertJsonPath('message', 'ยกเลิกคำขอใบลาเรียบร้อยแล้ว');
        $this->as('emp')->postJson("/api/v1/leaves/{$id}/cancel")->assertStatus(422)->assertJsonPath('code', 'LEAVE_CANNOT_CANCEL');

        // ใบที่ยกเลิกไม่กันโควตาและไม่นับลาซ้อน
        $this->submit('emp', ['leave_type_id' => $this->types['พักร้อน'], 'start_date' => '2027-03-02', 'end_date' => '2027-03-05'])->assertCreated();
        $this->submit('emp', ['leave_type_id' => $this->types['พักร้อน'], 'start_date' => '2027-03-09', 'end_date' => '2027-03-10'])->assertCreated();
        $this->as('emp')->getJson('/api/v1/me/leaves?status=cancelled')->assertJsonCount(1, 'data');
        // ใบที่ยกเลิกไม่ขึ้นในกล่องรออนุมัติ
        $this->as('sa')->getJson('/api/v1/approvals?type=leave')->assertJsonPath('meta.total', 2);
    }

    public function test_approved_leave_cannot_be_cancelled_by_employee(): void
    {
        $id = $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-02'])->json('data.id');
        $this->as('sa')->postJson("/api/v1/approvals/leave/{$id}/approve")->assertOk();
        $this->as('emp')->postJson("/api/v1/leaves/{$id}/cancel")->assertStatus(422)->assertJsonPath('code', 'LEAVE_CANNOT_CANCEL');
    }

    public function test_half_day_return_rule_replaces_approved_half_day_and_refunds_quota(): void
    {
        $half = $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'period' => 'am', 'start_date' => '2027-03-02'])->json('data.id');
        $this->as('sa')->postJson("/api/v1/approvals/leave/{$half}/approve")->assertOk();
        $quota = fn () => LeaveQuota::where('employee_id', $this->employeeId('emp'))->where('leave_type_id', $this->types['ลากิจ'])->where('year', 2027)->sole();
        $this->assertSame(0.5, $quota()->used_days);

        // ไม่ระบุเหตุผลการเปลี่ยน
        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-02', 'replaces_leave_id' => $half])
            ->assertStatus(422)->assertJsonValidationErrors(['period_change_reason']);

        $this->submit('emp', [
            'leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-02', 'replaces_leave_id' => $half,
            'period_change_reason' => 'ไข้ขึ้นช่วงบ่าย กลับมาทำงานไม่ทัน',
        ])->assertCreated()
            ->assertJsonPath('data.original_period', 'am')
            ->assertJsonPath('data.period_change_reason', 'ไข้ขึ้นช่วงบ่าย กลับมาทำงานไม่ทัน')
            ->assertJsonPath('data.total_days', 1);

        $this->assertSame(LeaveRequest::CANCELLED, LeaveRequest::find($half)->status);
        $this->assertSame(0.0, $quota()->used_days); // คืน 0.5 วัน รออนุมัติใบเต็มวันใหม่
    }

    public function test_half_day_replacement_rules(): void
    {
        $full = $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-02'])->json('data.id');
        $half = $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'period' => 'pm', 'start_date' => '2027-03-04'])->json('data.id');
        $body = ['leave_type_id' => $this->types['ลากิจ'], 'period_change_reason' => 'กลับไม่ทัน'];

        $this->submit('emp', $body + ['start_date' => '2027-03-02', 'replaces_leave_id' => $full])
            ->assertStatus(422)->assertJsonPath('code', 'LEAVE_REPLACE_INVALID');
        $this->submit('emp', $body + ['start_date' => '2027-03-05', 'replaces_leave_id' => $half])
            ->assertStatus(422)->assertJsonPath('code', 'LEAVE_REPLACE_INVALID');
        $this->submit('lead', $body + ['start_date' => '2027-03-04', 'replaces_leave_id' => $half])->assertNotFound();
        // ล้มเหลวแล้วใบเดิมยังอยู่ (ทำใน transaction เดียว)
        $this->assertSame(LeaveRequest::PENDING, LeaveRequest::find($half)->status);

        // ใบเดิมยังรออนุมัติ ก็ยื่นแทนได้
        $this->submit('emp', $body + ['start_date' => '2027-03-04', 'replaces_leave_id' => $half])->assertCreated();
        $this->assertSame(LeaveRequest::CANCELLED, LeaveRequest::find($half)->status);
    }

    public function test_team_leaves_show_only_teammates(): void
    {
        $this->submit('lead', ['leave_type_id' => $this->types['พักร้อน'], 'start_date' => '2027-03-02'])->assertCreated();
        $this->assignOrg('hr', ['team_id' => null]);
        $this->submit('hr', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-04'])->assertCreated();

        // Employee และ Intern ได้แค่ข้อมูลสำหรับแสดงรูปโปรไฟล์ (25 ธ.ค. 2569 · Q21)
        $this->users['intern'] = User::factory()->withRole(Role::INTERN)->forCompany($this->companyA)->create(['email' => 'intern@example.com']);
        $this->prepare('intern');
        foreach (['emp', 'intern'] as $key) {
            $row = $this->as($key)->getJson('/api/v1/team/leaves?year=2027&month=3')->assertOk()
                ->assertJsonCount(1, 'data')
                ->assertJsonPath('data.0.start_date', '2027-03-02')
                ->assertJsonPath('data.0.employee_id', $this->users['lead']->employee_id)
                ->json('data.0');
            $this->assertEqualsCanonicalizing(['id', 'employee_id', 'start_date', 'end_date'], array_keys($row));
        }
        $this->as('lead')->getJson('/api/v1/team/leaves')->assertJsonCount(0, 'data');

        // Lead เห็นชื่อ ประเภท ช่วงเวลา และสถานะ แต่ไม่เห็นเหตุผล
        $this->submit('emp', ['leave_type_id' => $this->types['ลาป่วย'], 'start_date' => '2027-03-08'])->assertCreated();
        $profile = $this->users['emp']->employee->profile;
        $profile->update(['first_name_th' => 'สมมติ', 'nickname_th' => null, 'nickname_en' => null]);
        $this->as('lead')->getJson('/api/v1/team/leaves?year=2027&month=3')->assertOk()
            ->assertJsonPath('data.0.nickname', 'สมมติ');
        $profile->update(['nickname_th' => 'มีน']);
        $this->as('lead')->getJson('/api/v1/team/leaves?year=2027&month=3')->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.nickname', 'มีน')
            ->assertJsonPath('data.0.leave_type_name', 'ลาป่วย')
            ->assertJsonPath('data.0.period', 'full')
            ->assertJsonPath('data.0.status', 'pending')
            ->assertJsonStructure(['data' => [['employee_label']]])
            ->assertJsonMissingPath('data.0.reason');
    }

    /** Q22: HR และ Admin เห็นใบลาทั้งบริษัทของตน Super admin เห็นทุกบริษัท (25 ธ.ค. 2569) */
    public function test_q22_hr_and_above_see_company_wide_leaves(): void
    {
        $this->assignOrg('hr', ['team_id' => null]);
        $this->submit('emp', ['leave_type_id' => $this->types['ลากิจ'], 'start_date' => '2027-03-02'])->assertCreated();
        LeaveRequest::create([
            'employee_id' => $this->employeeId('empB'), 'leave_type_id' => $this->types['ลากิจ'], 'period' => 'full',
            'start_date' => '2027-03-03', 'end_date' => '2027-03-03', 'total_days' => 1, 'reason' => 'ธุระส่วนตัว', 'status' => LeaveRequest::PENDING,
        ]);
        $rows = fn (string $key) => collect($this->as($key)->getJson('/api/v1/team/leaves?year=2027&month=3')->assertOk()->json('data'));

        foreach (['hr', 'admin'] as $key) {
            $this->assertSame([$this->employeeId('emp')], $rows($key)->pluck('employee_id')->all(), $key);
        }
        $this->assertSame([$this->employeeId('emp'), $this->employeeId('empB')], $rows('sa')->pluck('employee_id')->all());

        // ได้รายละเอียดแต่ไม่มีเหตุผล · คนนอกทีมไม่นับเป็นเพื่อนร่วมทีม ฟอร์มจึงไม่เตือนลาซ้อน
        $row = $rows('hr')->first();
        $this->assertSame(['ลากิจ', 'pending', false], [$row['leave_type_name'], $row['status'], $row['is_teammate']]);
        $this->assertArrayNotHasKey('reason', $row);
        $this->assertTrue($rows('lead')->first()['is_teammate']);
    }
}
