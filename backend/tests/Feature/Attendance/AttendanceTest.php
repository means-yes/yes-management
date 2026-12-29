<?php

namespace Tests\Feature\Attendance;

use App\Http\Middleware\DevTimeTravel;
use App\Models\Attendance;
use App\Models\AuditLog;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\Holiday;
use App\Models\HolidayCalendar;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\OfficeLocation;
use App\Models\SystemSetting;
use App\Models\Team;
use App\Models\TimeCorrection;
use App\Support\Attendance\AttendanceRecorder;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Feature\Employees\EmployeeTestCase;

/** Feature 4 · ลงเวลาและแก้เวลา (test-plan L5, L7–L9, L13, L14, L16, C1–C6, R1, R2, R6, R7, RA1, RA2) */
class AttendanceTest extends EmployeeTestCase
{
    private const OFFICE_IP = '203.0.113.10';

    private const LAT = 13.7563;

    private const LNG = 100.5018;

    private OfficeLocation $office;

    protected function setUp(): void
    {
        parent::setUp();
        $this->office = OfficeLocation::findOrFail($this->org[$this->companyA->id]['location']);
        $this->office->update(['wifi_ip' => self::OFFICE_IP, 'latitude' => self::LAT, 'longitude' => self::LNG, 'radius_m' => 100]);

        foreach (['emp', 'lead', 'hr', 'admin', 'sa'] as $key) {
            $this->prepare($key);
        }
    }

    /** ให้ผู้ใช้ทดสอบมีเวลาเข้างานรายคนและจุด check in (ปกติกรอกในฟอร์มหน้า 3 ของ Feature 3) */
    private function prepare(string $key, string $workIn = '09:30:00', ?int $calendarId = null): void
    {
        Employment::updateOrCreate(['employee_id' => $this->employeeId($key)], [
            'employee_type' => 'permanent', 'employment_type' => 'monthly', 'manpower_type' => 'new',
            'work_in_time' => $workIn, 'work_out_time' => '18:30:00', 'calendar_id' => $calendarId,
        ]);
        $this->assignOrg($key, ['location_id' => $this->office->id]);
    }

    private function at(string $datetime): void
    {
        $this->travelTo(Carbon::parse($datetime, 'Asia/Bangkok'));
    }

    private function checkIn(string $key = 'emp', array $body = [], string $ip = self::OFFICE_IP)
    {
        return $this->as($key)->withServerVariables(['REMOTE_ADDR' => $ip])
            ->postJson('/api/v1/attendances/check-in', array_merge(['latitude' => self::LAT, 'longitude' => self::LNG], $body));
    }

    // ---------- จุด check in ----------

    public function test_c1_matching_ip_within_radius_checks_in(): void
    {
        $this->at('2027-03-01 09:20:00');

        $this->checkIn(body: ['latitude' => self::LAT + 0.00034])->assertCreated()
            ->assertJsonPath('data.status', 'on_time')
            ->assertJsonPath('data.location.id', $this->office->id)
            ->assertJsonPath('data.ip_address', self::OFFICE_IP);
    }

    public function test_c2_wrong_ip_is_rejected(): void
    {
        $this->at('2027-03-01 09:20:00');
        $this->checkIn(ip: '198.51.100.7')->assertStatus(422)->assertJsonPath('code', 'OUTSIDE_NETWORK');
        $this->assertSame(0, Attendance::count());
    }

    public function test_c3_matching_ip_outside_radius_is_rejected(): void
    {
        $this->at('2027-03-01 09:20:00');
        $this->checkIn(body: ['latitude' => self::LAT + 0.0018])->assertStatus(422)->assertJsonPath('code', 'OUTSIDE_RADIUS');
    }

    public function test_c4_missing_coordinates_is_rejected_with_explanation(): void
    {
        $this->at('2027-03-01 09:20:00');
        $this->checkIn(body: ['latitude' => null, 'longitude' => null])->assertStatus(422)
            ->assertJsonPath('code', 'LOCATION_REQUIRED')
            ->assertJsonStructure(['message', 'errors' => ['latitude']]);
    }

    public function test_c5_reads_real_client_ip_behind_proxy(): void
    {
        $this->at('2027-03-01 09:20:00');
        $this->as('emp')->withServerVariables(['REMOTE_ADDR' => '10.0.0.2'])
            ->withHeader('X-Forwarded-For', self::OFFICE_IP)
            ->postJson('/api/v1/attendances/check-in', ['latitude' => self::LAT, 'longitude' => self::LNG])
            ->assertCreated()->assertJsonPath('data.ip_address', self::OFFICE_IP);
    }

    public function test_c6_new_radius_applies_immediately(): void
    {
        $this->at('2027-03-01 09:20:00');
        // Super admin แก้รัศมีจาก 100 เป็น 50 ผ่าน API ของ Feature 2
        $this->as('sa')->putJson("/api/v1/office-locations/{$this->office->id}", [
            'company_id' => $this->companyA->id, 'name' => $this->office->name, 'wifi_name' => $this->office->wifi_name,
            'wifi_ip' => self::OFFICE_IP, 'latitude' => self::LAT, 'longitude' => self::LNG, 'radius_m' => 50,
        ])->assertOk();

        // ห่างประมาณ 80 เมตร
        $this->checkIn(body: ['latitude' => self::LAT + 0.00072])->assertStatus(422)->assertJsonPath('code', 'OUTSIDE_RADIUS');
    }

    private function checkOut(string $key = 'emp', array $body = [], string $ip = self::OFFICE_IP)
    {
        return $this->as($key)->withServerVariables(['REMOTE_ADDR' => $ip])
            ->postJson('/api/v1/attendances/check-out', array_merge(['latitude' => self::LAT, 'longitude' => self::LNG], $body));
    }

    public function test_l18_early_check_out_is_recorded_without_reason_and_flagged(): void
    {
        // check out ได้ทุกเวลาหลัง check in ไม่บังคับเหตุผล (16 ธ.ค. 2569) · ก่อน work_end ติดป้ายออกก่อนเวลา
        $this->at('2027-03-01 09:00:00');
        $this->checkIn()->assertCreated();

        $this->at('2027-03-01 15:00:00');
        $this->checkOut()->assertOk()
            ->assertJsonPath('data.check_out', now()->toIso8601String())
            ->assertJsonPath('data.is_early_leave', true)
            ->assertJsonPath('data.early_leave_reason', null)
            ->assertJsonPath('message', 'check out สำเร็จ (ออกก่อนเวลา)')
            // ออกก่อนเวลาไม่เปลี่ยนสถานะสายหรือขาด
            ->assertJsonPath('data.status', 'on_time');
        $this->assertTrue(Attendance::sole()->is_early_leave);
    }

    public function test_l18_optional_reason_is_kept_only_for_early_leave(): void
    {
        $this->at('2027-03-01 09:00:00');
        $this->checkIn('emp')->assertCreated();
        $this->checkIn('lead')->assertCreated();

        // 18:29:59 ยังก่อนเวลา · 18:30:00 ไม่ก่อนเวลา (เทียบระดับวินาที)
        $this->at('2027-03-01 18:29:59');
        $this->checkOut('lead', body: ['reason' => '  ไปโรงพยาบาล  '])->assertOk()
            ->assertJsonPath('data.is_early_leave', true)
            ->assertJsonPath('data.early_leave_reason', 'ไปโรงพยาบาล');

        $this->at('2027-03-01 18:30:00');
        $this->checkOut(body: ['reason' => 'ไม่ควรถูกเก็บ'])->assertOk()
            ->assertJsonPath('data.is_early_leave', false)
            ->assertJsonPath('data.early_leave_reason', null);
    }

    public function test_early_leave_time_is_read_from_settings(): void
    {
        $this->configure($this->companyA, ['work_end' => '17:30:00']);
        $this->at('2027-03-01 09:00:00');
        $this->checkIn()->assertCreated();

        $this->at('2027-03-01 17:30:00');
        $this->as('emp')->getJson('/api/v1/attendances/today')->assertJsonPath('meta.work_out_time', '17:30');
        $this->checkOut()->assertOk()->assertJsonPath('data.is_early_leave', false);
    }

    // ---------- สวิตช์ตรวจ IP / GPS รายจุด (15 ธ.ค. 2569) ----------

    public function test_location_with_ip_check_off_accepts_any_network_within_radius(): void
    {
        $this->office->update(['require_ip' => false]);
        $this->at('2027-03-01 09:20:00');

        $this->checkIn(ip: '198.51.100.7')->assertCreated()->assertJsonPath('data.location.id', $this->office->id);
        // GPS ยังตรวจ: นอกรัศมีถูกปฏิเสธ
        $this->checkIn('lead', ['latitude' => self::LAT + 0.0018], '198.51.100.7')->assertStatus(422)->assertJsonPath('code', 'OUTSIDE_RADIUS');
    }

    public function test_location_with_gps_check_off_accepts_office_network_without_coordinates(): void
    {
        $this->office->update(['require_gps' => false]);
        $this->at('2027-03-01 09:20:00');

        $this->checkIn(body: ['latitude' => null, 'longitude' => null])->assertCreated()->assertJsonPath('data.location.id', $this->office->id);
        $this->checkIn('lead', ['latitude' => self::LAT + 0.05])->assertCreated();
        // IP ยังตรวจ
        $this->checkIn('hr', ip: '198.51.100.7')->assertStatus(422)->assertJsonPath('code', 'OUTSIDE_NETWORK');
    }

    public function test_location_with_both_checks_off_accepts_check_in_from_anywhere(): void
    {
        $this->office->update(['require_ip' => false, 'require_gps' => false]);
        $this->at('2027-03-01 09:35:00');

        $this->checkIn(body: ['latitude' => null, 'longitude' => null], ip: '198.51.100.7')->assertCreated()
            ->assertJsonPath('data.location.id', $this->office->id)
            ->assertJsonPath('data.status', 'late'); // ยังคิดสายตามกติกา
    }

    public function test_check_in_passes_when_any_location_satisfies_its_own_switches(): void
    {
        // จุดหลักตรวจทั้งคู่ (IP ไม่ตรง) · จุดสาขาตรวจเฉพาะ GPS และอยู่ในรัศมี → ผ่านที่จุดสาขา
        $branch = OfficeLocation::factory()->create([
            'company_id' => $this->companyA->id, 'require_ip' => false, 'wifi_ip' => null,
            'latitude' => self::LAT + 0.01, 'longitude' => self::LNG, 'radius_m' => 100,
        ]);
        $this->at('2027-03-01 09:20:00');

        $this->checkIn(body: ['latitude' => self::LAT + 0.01], ip: '198.51.100.7')->assertCreated()->assertJsonPath('data.location.id', $branch->id);
    }

    public function test_today_exposes_location_switches(): void
    {
        $this->office->update(['require_ip' => false]);
        $this->at('2027-03-01 08:00:00');

        $this->as('emp')->getJson('/api/v1/attendances/today')->assertOk()
            ->assertJsonPath('meta.checkin_locations.0.require_ip', false)
            ->assertJsonPath('meta.checkin_locations.0.require_gps', true)
            ->assertJsonMissingPath('meta.checkout_open_time');
    }

    // ---------- เครื่องมือทดสอบแบบไม่บันทึก (15 ธ.ค. 2569) ----------

    private function runCheckTool(string $key, array $body = [], string $ip = self::OFFICE_IP)
    {
        return $this->as($key)->withServerVariables(['REMOTE_ADDR' => $ip])
            ->postJson('/api/v1/attendances/test', array_merge(['latitude' => self::LAT, 'longitude' => self::LNG], $body));
    }

    public function test_check_tool_reports_result_without_recording(): void
    {
        $this->at('2027-03-01 09:35:00');

        $this->runCheckTool('hr')->assertOk()
            ->assertJsonPath('data.ip', self::OFFICE_IP)
            ->assertJsonPath('data.company_id', $this->companyA->id)
            ->assertJsonPath('data.locations.0.id', $this->office->id)
            ->assertJsonPath('data.locations.0.ip_match', true)
            ->assertJsonPath('data.locations.0.distance_m', 0)
            ->assertJsonPath('data.locations.0.inside_radius', true)
            ->assertJsonPath('data.location.pass', true)
            ->assertJsonPath('data.check_in.pass', true)
            ->assertJsonPath('data.check_in.status_if_now', 'late')
            ->assertJsonPath('data.check_out.pass', false)
            ->assertJsonPath('data.check_out.code', 'NOT_CHECKED_IN');

        $this->assertSame(0, Attendance::count());
    }

    public function test_check_tool_reports_same_failure_as_real_check_in(): void
    {
        $this->at('2027-03-01 09:20:00');

        $this->runCheckTool('hr', ['latitude' => self::LAT + 0.0018])->assertOk()
            ->assertJsonPath('data.locations.0.inside_radius', false)
            ->assertJsonPath('data.location.code', 'OUTSIDE_RADIUS')
            ->assertJsonPath('data.check_in.code', 'OUTSIDE_RADIUS');
        $this->runCheckTool('hr', ip: '198.51.100.7')->assertOk()
            ->assertJsonPath('data.locations.0.ip_match', false)
            ->assertJsonPath('data.check_in.code', 'OUTSIDE_NETWORK');
    }

    public function test_check_tool_reports_early_leave_for_check_out(): void
    {
        $this->at('2027-03-01 09:00:00');
        $this->checkIn('hr')->assertCreated();

        $this->at('2027-03-01 15:00:00');
        $this->runCheckTool('hr')->assertOk()
            ->assertJsonPath('data.check_in.code', 'ALREADY_CHECKED_IN')
            ->assertJsonPath('data.check_out.pass', true)
            ->assertJsonPath('data.check_out.early_leave', true)
            ->assertJsonPath('data.check_out.work_end', '18:30');
        $this->assertNull(Attendance::sole()->check_out);
    }

    public function test_check_tool_permissions(): void
    {
        $this->at('2027-03-01 09:20:00');
        $this->runCheckTool('emp')->assertForbidden();
        $this->runCheckTool('lead')->assertForbidden();
        // HR ทดสอบจุดของบริษัทอื่นไม่ได้ · Super admin เลือกบริษัทได้
        $this->runCheckTool('hr', ['company_id' => $this->companyB->id])->assertForbidden();
        $this->runCheckTool('sa', ['company_id' => $this->companyB->id])->assertOk()->assertJsonPath('data.company_id', $this->companyB->id);
    }

    public function test_check_out_does_not_require_being_at_office(): void
    {
        $this->at('2027-03-01 09:00:00');
        $this->checkIn()->assertCreated();
        $this->at('2027-03-01 18:35:00');

        // IP นอกบริษัทและไม่ส่งพิกัด ยัง check out ได้
        $this->as('emp')->withServerVariables(['REMOTE_ADDR' => '198.51.100.7'])
            ->postJson('/api/v1/attendances/check-out')->assertOk();
    }

    // ---------- เวลาและการสาย ----------

    public function test_l16_checkin_is_not_locked_by_open_time(): void
    {
        // ไม่ล็อก check in ด้วย checkin_open_time แล้ว (16 ธ.ค. 2569) · เข้าเช้ากว่าเวลาเข้างานนับตรงเวลา
        $this->at('2027-03-01 07:00:00');
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'on_time');

        $this->at('2027-03-01 00:00:01');
        $this->checkIn('lead')->assertCreated()->assertJsonPath('data.status', 'on_time');
    }

    public function test_l9_server_time_is_used_not_client_time(): void
    {
        $this->at('2027-03-01 09:35:00');
        $this->checkIn(body: ['check_in' => '2027-03-01 09:00:00', 'time' => '09:00:00'])->assertCreated()
            ->assertJsonPath('data.status', 'late')
            ->assertJsonPath('data.check_in', Carbon::parse('2027-03-01 09:35:00', 'Asia/Bangkok')->toIso8601String());
    }

    public function test_status_follows_company_work_start_not_individual_work_in_time(): void
    {
        // เวลาเข้างานรายคนที่บันทึกไว้ไม่มีผลต่อการคิดสาย ทุกคนใช้เวลาเข้างานของบริษัท (ตัดสินใจ 10 ธ.ค. 2569)
        $this->prepare('emp', '08:30:00');
        $this->at('2027-03-01 08:45:00');
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'on_time');

        // ชุดเทสต์ไม่ตั้งช่วงผ่อนผัน (= 0) จึงเกิน 09:40:00 = ขาดครึ่งเช้า (22 ธ.ค. 2569)
        $this->at('2027-03-01 09:40:01');
        $this->checkIn('lead')->assertCreated()->assertJsonPath('data.status', 'absent_half_morning'); // L15
    }

    public function test_l21_grace_seconds_from_settings_shift_both_boundaries(): void
    {
        // ผู้ใช้ยืนยัน 22 ธ.ค. 2569: ผ่อนผัน 59 วินาที · 09:30:59 ตรงเวลา · 09:31:00 สาย · 09:40:59 สาย · 09:41:00 ขาดครึ่งเช้า
        $this->configure($this->companyA, ['late_grace_seconds' => 59]);
        $this->at('2027-03-01 09:00:00');
        $this->as('emp')->getJson('/api/v1/attendances/today')->assertOk()
            ->assertJsonPath('meta.late_grace_seconds', 59)
            ->assertJsonPath('meta.half_day_from', '09:41');
        $cases = [['emp', '2027-03-01 09:30:59', 'on_time'], ['lead', '2027-03-01 09:31:00', 'late'],
            ['hr', '2027-03-01 09:40:59', 'late'], ['admin', '2027-03-01 09:41:00', 'absent_half_morning']];
        foreach ($cases as [$key, $at, $status]) {
            $this->at($at);
            $this->checkIn($key)->assertCreated()->assertJsonPath('data.status', $status);
        }

        // แก้ค่าแล้วมีผลทันที (ไม่ cache): ผ่อนผัน 0 → 09:30:01 สาย
        $this->configure($this->companyA, ['late_grace_seconds' => 0]);
        $this->at('2027-03-02 09:30:01');
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'late');
    }

    public function test_work_start_edited_by_ceo_applies_immediately(): void
    {
        // CEO เลื่อนเวลาเข้างานเร็วขึ้นเป็น 09:00 · พนักงานที่บันทึกเวลารายคนไว้ 09:30 ต้องถูกคิดสายจาก 09:00
        $this->configure($this->companyA, ['work_start' => '09:00:00']);
        $this->at('2027-03-01 09:15:00');
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'late');

        // CEO เลื่อนเวลาเข้างานช้าลงเป็น 10:00 และเวลาตัดเป็น 10:10 · มา 09:45 ยังตรงเวลา
        $this->configure($this->companyA, ['work_start' => '10:00:00', 'late_threshold' => '10:10:00']);
        $this->checkIn('lead')->assertStatus(201);
        $this->at('2027-03-01 09:45:00');
        $this->as('hr')->withServerVariables(['REMOTE_ADDR' => self::OFFICE_IP])
            ->postJson('/api/v1/attendances/check-in', ['latitude' => self::LAT, 'longitude' => self::LNG])
            ->assertCreated()->assertJsonPath('data.status', 'on_time');
    }

    public function test_checkin_open_time_setting_does_not_block_check_in(): void
    {
        $this->configure($this->companyA, ['checkin_open_time' => '09:00:00']);
        $this->at('2027-03-01 08:45:00');
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'on_time');
    }

    public function test_employee_without_employment_record_can_still_check_in(): void
    {
        Employment::where('employee_id', $this->employeeId('emp'))->delete();
        $this->at('2027-03-01 09:20:00');
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'on_time');
    }

    public function test_late_threshold_is_read_from_settings(): void
    {
        $this->configure($this->companyA, ['late_threshold' => '09:45:00']);
        $this->at('2027-03-01 09:42:00');
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'late');
    }

    public function test_cannot_check_in_twice(): void
    {
        $this->at('2027-03-01 09:20:00');
        $this->checkIn()->assertCreated();
        $this->checkIn()->assertStatus(409)->assertJsonPath('code', 'ALREADY_CHECKED_IN');
    }

    public function test_al1_admin_list_includes_approved_leave_days_without_check_in(): void
    {
        $this->at('2027-03-10 12:00:00');
        $type = LeaveType::create(['name' => 'ลาทดสอบ', 'name_en' => 'Test leave', 'default_days' => 10, 'max_days' => 10, 'counts_holidays' => false, 'team_overlap_ok' => true, 'probation_exempt' => true, 'intern_only' => false]);
        $leave = fn (string $key, string $start, string $end, string $status) => LeaveRequest::forceCreate([
            'employee_id' => $this->employeeId($key), 'leave_type_id' => $type->id, 'start_date' => $start, 'end_date' => $end,
            'period' => 'full', 'days' => 5, 'reason' => 'ทดสอบ', 'status' => $status,
        ]);
        // พฤ. 4 – จ. 8 มี.ค. 2027 อนุมัติแล้ว: วันลา 4–8 (คร่อมเสาร์-อาทิตย์ · Q23) · 5 มี.ค. ลงเวลาแล้วจึงไม่ส่งซ้ำ · ใบรออนุมัติไม่แสดง
        $leave('emp', '2027-03-04', '2027-03-08', LeaveRequest::APPROVED);
        $leave('lead', '2027-03-04', '2027-03-04', LeaveRequest::PENDING);
        Attendance::forceCreate(['employee_id' => $this->employeeId('emp'), 'work_date' => '2027-03-05', 'check_in' => '2027-03-05 09:20:00', 'status' => Attendance::ON_TIME]);

        $url = '/api/v1/attendances?all=1&date_from=2027-03-01&date_to=2027-03-10';
        $leaves = $this->as('hr')->getJson($url)->assertOk()->json('meta.leaves');
        $this->assertSame(['2027-03-08', '2027-03-07', '2027-03-06', '2027-03-04'], array_column($leaves, 'work_date'));
        $this->assertSame($this->employeeId('emp'), $leaves[0]['employee']['id']);
        $this->assertSame('ลาทดสอบ', $leaves[0]['leave_type']);

        // กรองสถานะการลงเวลา = ไม่ส่งวันลา · บริษัทอื่นไม่เห็น · ช่วงวันที่ตัดตามที่ดู
        $this->as('hr')->getJson($url.'&status=on_time')->assertOk()->assertJsonCount(0, 'meta.leaves');
        $this->as('hrB')->getJson($url)->assertOk()->assertJsonCount(0, 'meta.leaves');
        $this->assertSame(['2027-03-04'], array_column($this->as('hr')->getJson('/api/v1/attendances?all=1&date_from=2027-03-01&date_to=2027-03-04')->json('meta.leaves'), 'work_date'));
    }

    /** ML1 ประวัติของตนเองส่งวันลาที่อนุมัติแล้วรายวัน ให้ปฏิทินหน้าลงเวลาแสดงสถานะ "ลา" */
    public function test_ml1_own_history_sends_approved_leave_days_for_calendar(): void
    {
        $this->at('2027-03-10 12:00:00');
        $type = LeaveType::create(['name' => 'ลาทดสอบ', 'name_en' => 'Test leave', 'default_days' => 10, 'max_days' => 10, 'counts_holidays' => false, 'team_overlap_ok' => true, 'probation_exempt' => true, 'intern_only' => false]);
        $leave = fn (string $key, string $start, string $end, string $status, string $period = 'full', float $days = 1) => LeaveRequest::forceCreate([
            'employee_id' => $this->employeeId($key), 'leave_type_id' => $type->id, 'start_date' => $start, 'end_date' => $end,
            'period' => $period, 'days' => $days, 'reason' => 'ทดสอบ', 'status' => $status,
        ]);
        // พฤ. 4 – จ. 8 มี.ค. อนุมัติ (คร่อมเสาร์-อาทิตย์ · Q23) · ศ. 19 – จ. 22 มี.ค. เป็นใบเดิมที่หักไว้ 2 วัน จึงข้ามเสาร์-อาทิตย์ · ครึ่งเช้า 10 มี.ค. · ใบรออนุมัติ ถูกปฏิเสธ และของคนอื่นไม่แสดง · ลาข้ามปีตัดเฉพาะปีที่ดู
        $leave('emp', '2027-03-04', '2027-03-08', LeaveRequest::APPROVED, days: 5);
        $leave('emp', '2027-03-19', '2027-03-22', LeaveRequest::APPROVED, days: 2);
        $leave('emp', '2027-03-10', '2027-03-10', LeaveRequest::APPROVED, 'am');
        $leave('emp', '2027-03-15', '2027-03-15', LeaveRequest::PENDING);
        $leave('emp', '2027-03-16', '2027-03-16', LeaveRequest::REJECTED);
        $leave('lead', '2027-03-09', '2027-03-09', LeaveRequest::APPROVED);
        $leave('emp', '2026-12-31', '2027-01-01', LeaveRequest::APPROVED);

        $days = $this->as('emp')->getJson('/api/v1/attendances/me?year=2027')->assertOk()->json('meta.leave_days');
        $this->assertSame(['2027-01-01', '2027-03-04', '2027-03-05', '2027-03-06', '2027-03-07', '2027-03-08', '2027-03-10', '2027-03-19', '2027-03-22'], array_column($days, 'date'));
        $this->assertSame(['ลาทดสอบ', 'full'], [$days[1]['leave_type'], $days[1]['period']]);
        $this->assertSame('am', $days[6]['period']);
        // ไม่ส่งเหตุผลการลา
        $this->assertArrayNotHasKey('reason', $days[1]);

        // กรองเดือน: ได้เฉพาะวันในเดือนนั้น · ไม่มีใบลา = รายการว่าง
        $this->assertSame(['2027-01-01'], array_column($this->as('emp')->getJson('/api/v1/attendances/me?year=2027&month=1')->json('meta.leave_days'), 'date'));
        $this->as('hr')->getJson('/api/v1/attendances/me?year=2027')->assertOk()->assertJsonCount(0, 'meta.leave_days');
    }

    private function morningLeave(string $date, string $status = LeaveRequest::PENDING, string $period = 'am'): LeaveRequest
    {
        $type = LeaveType::firstOrCreate(['name' => 'ลาทดสอบ'], ['name_en' => 'Test leave', 'default_days' => 10, 'max_days' => 10, 'counts_holidays' => false, 'team_overlap_ok' => true, 'probation_exempt' => true, 'intern_only' => false]);

        return LeaveRequest::forceCreate([
            'employee_id' => $this->employeeId('emp'), 'leave_type_id' => $type->id, 'start_date' => $date, 'end_date' => $date,
            'period' => $period, 'days' => $period === 'full' ? 1 : 0.5, 'reason' => 'ทดสอบ', 'status' => $status,
        ]);
    }

    private function yearSummary(): array
    {
        return $this->as('emp')->getJson('/api/v1/attendances/me?year=2027')->assertOk()->json('meta.year_summary');
    }

    /** ML3 ลาครึ่งเช้าแล้วเข้าช่วงบ่าย: ขาดครึ่งเช้าก่อนจนกว่าใบลาจะอนุมัติ แล้วเปลี่ยนเป็นลาครึ่งเช้า ไม่นับสายและขาด */
    public function test_ml3_morning_leave_counts_as_half_absence_until_approved(): void
    {
        EmploymentPeriod::updateOrCreate(['employee_id' => $this->employeeId('emp')], ['company_id' => $this->companyA->id, 'start_date' => '2026-01-05']);
        $decide = fn (LeaveRequest $leave, string $action) => $this->as('sa')->postJson("/api/v1/approvals/leave/{$leave->id}/{$action}", ['comment' => 'ทดสอบ'])->assertOk();
        $statusOf = fn (string $date) => Attendance::where('employee_id', $this->employeeId('emp'))->whereDate('work_date', $date)->value('status');

        // อังคาร 2 มี.ค.: ใบลารออนุมัติ เข้า 13:30 = ขาดครึ่งเช้า · อนุมัติแล้วเปลี่ยนเป็นลาครึ่งเช้า
        $leave = $this->morningLeave('2027-03-02');
        $this->at('2027-03-02 13:30:00');
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'absent_half_morning');
        $this->assertSame(1, $this->yearSummary()['total_half_morning_absences']);
        $decide($leave, 'approve');
        $this->assertSame('leave_half_morning', $statusOf('2027-03-02'));
        $this->assertSame([0, 0], [$this->yearSummary()['late_count'], $this->yearSummary()['total_half_morning_absences']]);

        // Dashboard นับเป็นลา ไม่ใช่สายหรือขาด และไม่อยู่ในอันดับมาเช้าหรือมาสาย
        $dash = $this->as('hr')->getJson('/api/v1/dashboard/admin')->assertOk();
        $kpi = $dash->json('data.today_status.kpi');
        $this->assertSame([1, 0, 0], [$kpi['on_leave'], $kpi['late'], $kpi['absent_half_morning']]);
        $this->assertSame([[], []], [$dash->json('data.attendance_ranking.day.early'), $dash->json('data.attendance_ranking.day.late')]);
        // กรองสถานะในหน้าลงเวลาพนักงานได้
        $this->as('hr')->getJson('/api/v1/attendances?status=leave_half_morning')->assertOk()->assertJsonCount(1, 'data');

        // พุธ 3 มี.ค.: ไม่อนุมัติ = ยังเป็นขาดครึ่งเช้า
        $rejected = $this->morningLeave('2027-03-03');
        $this->at('2027-03-03 13:30:00');
        $this->checkIn()->assertCreated();
        $decide($rejected, 'reject');
        $this->assertSame('absent_half_morning', $statusOf('2027-03-03'));

        // พฤหัสบดี 4 มี.ค.: อนุมัติก่อนแล้ว เข้า 14:30 ก็ไม่นับสาย · ศุกร์ 5 มี.ค. เข้า 09:20 = ตรงเวลาตามปกติ
        $this->morningLeave('2027-03-04', LeaveRequest::APPROVED);
        $this->at('2027-03-04 14:30:00');
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'leave_half_morning');
        $this->morningLeave('2027-03-05', LeaveRequest::APPROVED);
        $this->at('2027-03-05 09:20:00');
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'on_time');

        // จันทร์ 8 มี.ค.: ลาครึ่งบ่ายไม่คลุมช่วงเช้า เข้า 09:35 ยังนับสาย
        $this->morningLeave('2027-03-08', LeaveRequest::APPROVED, 'pm');
        $this->at('2027-03-08 09:35:00');
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'late');

        // ใบเต็มวันใหม่แทนใบครึ่งเช้าที่อนุมัติแล้ว: กลับเป็นขาดครึ่งเช้าจนกว่าใบใหม่จะอนุมัติ
        $this->at('2027-03-08 10:00:00');
        $full = $this->as('emp')->postJson('/api/v1/leaves', [
            'leave_type_id' => $leave->leave_type_id, 'period' => 'full', 'start_date' => '2027-03-02', 'end_date' => '2027-03-02',
            'reason' => 'กลับไม่ทัน', 'period_change_reason' => 'กลับไม่ทัน', 'replaces_leave_id' => $leave->id,
        ])->assertCreated()->json('data.id');
        $this->assertSame('absent_half_morning', $statusOf('2027-03-02'));
        $decide(LeaveRequest::findOrFail($full), 'approve');
        $this->assertSame('leave_half_morning', $statusOf('2027-03-02'));
    }

    /** ML3 ล้างข้อมูลเฉพาะใบลา: วันลาครึ่งเช้าที่ยังมีการลงเวลากลับไปนับขาดครึ่งเช้า */
    public function test_ml3_purging_leave_recounts_attendance(): void
    {
        $this->morningLeave('2027-03-02', LeaveRequest::APPROVED);
        $this->at('2027-03-02 13:30:00');
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'leave_half_morning');

        $this->as('sa')->postJson('/api/v1/attendances/purge', [
            'date_from' => '2027-03-02', 'date_to' => '2027-03-02', 'types' => ['leave_requests'], 'confirm' => true,
        ])->assertOk()->assertJsonPath('data.leave_requests', 1);
        $this->assertSame('absent_half_morning', Attendance::sole()->status);
    }

    /** ML4 migration ปรับแถวเดิม: เสาร์-อาทิตย์และวันที่ลาครึ่งเช้าไม่นับสายและขาด · วันอื่นคงเดิม · รันซ้ำไม่มีผล */
    public function test_ml4_migration_fixes_existing_rows(): void
    {
        $empId = $this->employeeId('emp');
        $row = fn (string $at, string $status) => Attendance::forceCreate(['employee_id' => $empId, 'work_date' => substr($at, 0, 10), 'check_in' => $at, 'status' => $status])->id;
        $ids = [
            $row('2027-03-02 13:30:00', Attendance::ABSENT_HALF_MORNING), // ลาครึ่งเช้าอนุมัติแล้ว
            $row('2027-03-03 13:30:00', Attendance::ABSENT_HALF_MORNING), // ใบลารออนุมัติ
            $row('2027-03-04 09:35:00', Attendance::LATE),                // ลาครึ่งบ่าย
            $row('2027-03-06 10:00:00', Attendance::ABSENT_HALF_MORNING), // เสาร์
            $row('2027-03-07 09:35:00', Attendance::LATE),                // อาทิตย์
        ];
        $this->morningLeave('2027-03-02', LeaveRequest::APPROVED);
        $this->morningLeave('2027-03-03');
        $this->morningLeave('2027-03-04', LeaveRequest::APPROVED, 'pm');
        $audits = AuditLog::count();

        $migration = require database_path('migrations/2026_12_24_160000_exclude_weekend_and_morning_leave_from_late.php');
        $migration->up();
        $migration->up();

        $this->assertSame(
            ['leave_half_morning', 'absent_half_morning', 'late', 'on_time', 'on_time'],
            array_map(fn (int $id) => Attendance::findOrFail($id)->status, $ids),
        );
        $this->assertSame($audits + 3, AuditLog::count());
    }

    /** L22 เสาร์-อาทิตย์ปิด check in และ check out เหมือนวันหยุด · คำขอแก้เวลาของวันนั้นไม่นับสาย */
    public function test_l22_weekend_closes_attendance_and_never_counts_late(): void
    {
        foreach (['2027-03-06 10:00:00', '2027-03-07 10:00:00'] as $at) {
            $this->at($at);
            $this->as('emp')->getJson('/api/v1/attendances/today')->assertOk()
                ->assertJsonPath('meta.is_holiday', true)->assertJsonPath('meta.holiday_name', null);
            $this->checkIn()->assertStatus(422)->assertJsonPath('code', 'HOLIDAY_NO_ATTENDANCE');
            $this->checkOut()->assertStatus(422)->assertJsonPath('code', 'HOLIDAY_NO_ATTENDANCE');
        }
        $this->assertSame(0, Attendance::count());

        $emp = $this->users['emp']->employee->load(['org', 'employment']);
        $setting = SystemSetting::forCompany($this->companyA->id);
        $this->assertSame('on_time', AttendanceRecorder::statusFor($emp, Carbon::parse('2027-03-06 11:00:00', 'Asia/Bangkok'), $setting));

        // จันทร์เปิดตามปกติ
        $this->at('2027-03-08 09:20:00');
        $this->as('emp')->getJson('/api/v1/attendances/today')->assertJsonPath('meta.is_holiday', false);
        $this->checkIn()->assertCreated();
    }

    /** ML2 ลาเต็มวันที่อนุมัติแล้วปิด check in · ใบรออนุมัติและครึ่งวันไม่ปิด */
    public function test_ml2_approved_full_day_leave_closes_check_in(): void
    {
        $type = LeaveType::create(['name' => 'ลาทดสอบ', 'name_en' => 'Test leave', 'default_days' => 10, 'max_days' => 10, 'counts_holidays' => false, 'team_overlap_ok' => true, 'probation_exempt' => true, 'intern_only' => false]);
        $leave = fn (string $start, string $end, string $status, string $period = 'full') => LeaveRequest::forceCreate([
            'employee_id' => $this->employeeId('emp'), 'leave_type_id' => $type->id, 'start_date' => $start, 'end_date' => $end,
            'period' => $period, 'days' => 1, 'reason' => 'เหตุผลส่วนตัว', 'status' => $status,
        ]);
        $today = fn () => $this->as('emp')->getJson('/api/v1/attendances/today')->assertOk();

        // พฤ. 4 – จ. 8 มี.ค. 2027 อนุมัติแล้ว
        $leave('2027-03-04', '2027-03-08', LeaveRequest::APPROVED);
        $this->at('2027-03-04 09:20:00');
        $res = $today()->assertJsonPath('data', null)->assertJsonPath('meta.full_day_leave', ['leave_type' => 'ลาทดสอบ']);
        $this->assertStringNotContainsString('เหตุผลส่วนตัว', json_encode($res->json(), JSON_UNESCAPED_UNICODE));
        $this->checkIn()->assertStatus(422)->assertJsonPath('code', 'LEAVE_NO_ATTENDANCE');
        $this->assertSame(0, Attendance::count());

        // เสาร์ 6 มี.ค. ปิดเพราะเป็นวันหยุดประจำสัปดาห์ (L22) · ใบเดิมไม่นับเป็นวันลา ใบที่หักเสาร์-อาทิตย์ (5 วัน · Q23) นับ
        $this->at('2027-03-06 09:20:00');
        $today()->assertJsonPath('meta.full_day_leave', null)->assertJsonPath('meta.is_holiday', true);
        LeaveRequest::query()->update(['days' => 5]);
        $today()->assertJsonPath('meta.full_day_leave', ['leave_type' => 'ลาทดสอบ'])->assertJsonPath('meta.is_holiday', true);
        $this->checkIn()->assertStatus(422)->assertJsonPath('code', 'HOLIDAY_NO_ATTENDANCE');

        // ใบรออนุมัติ 9 มี.ค. · ครึ่งเช้า 10 มี.ค. ยัง check in ได้
        $leave('2027-03-09', '2027-03-09', LeaveRequest::PENDING);
        $leave('2027-03-10', '2027-03-10', LeaveRequest::APPROVED, 'am');
        foreach (['2027-03-09', '2027-03-10'] as $day) {
            $this->at("{$day} 09:20:00");
            $today()->assertJsonPath('meta.full_day_leave', null);
            $this->checkIn()->assertCreated();
        }

        // check in ก่อนแล้วใบลาจึงอนุมัติ ยัง check out ได้
        $this->at('2027-03-11 09:20:00');
        $this->checkIn()->assertCreated();
        $leave('2027-03-11', '2027-03-11', LeaveRequest::APPROVED);
        $this->at('2027-03-11 18:35:00');
        $this->checkOut()->assertOk();

        // คนที่ไม่ต้องลงเวลาแม้มีใบลา ได้ผลของ "ไม่ต้องลงเวลา" ก่อน
        $this->assignOrg('emp', ['work_place' => 'wfh']);
        $this->users['emp']->refresh();
        $this->at('2027-03-08 09:20:00');
        $this->checkIn()->assertStatus(422)->assertJsonPath('code', 'ATTENDANCE_NOT_REQUIRED');
    }

    public function test_ab1_admin_list_includes_full_day_absences_without_any_attendance(): void
    {
        // จ. 1 มี.ค. 2027 วันหยุดในปฏิทินของ emp · พ. 10 มี.ค. 12:00 = วันนี้ก่อนเวลาเลิกงาน 18:30
        $this->prepare('emp', '09:30:00', $this->holidayOnMarch1()->id);
        $this->at('2027-03-10 12:00:00');
        $empId = $this->employeeId('emp');
        $type = LeaveType::create(['name' => 'ลาทดสอบ', 'name_en' => 'Test leave', 'default_days' => 10, 'max_days' => 10, 'counts_holidays' => false, 'team_overlap_ok' => true, 'probation_exempt' => true, 'intern_only' => false]);
        $leave = fn (string $date, string $period, string $status) => LeaveRequest::forceCreate([
            'employee_id' => $empId, 'leave_type_id' => $type->id, 'start_date' => $date, 'end_date' => $date,
            'period' => $period, 'days' => 0.5, 'reason' => 'ทดสอบ', 'status' => $status,
        ]);
        Attendance::forceCreate(['employee_id' => $empId, 'work_date' => '2027-03-02', 'check_in' => '2027-03-02 09:20:00', 'status' => Attendance::ON_TIME]);
        Attendance::forceCreate(['employee_id' => $empId, 'work_date' => '2027-03-03', 'check_in' => '2027-03-03 09:45:00', 'status' => Attendance::ABSENT_HALF_MORNING]);
        $leave('2027-03-04', 'am', LeaveRequest::APPROVED); // ลาครึ่งวันอย่างเดียว = ลา ไม่นับขาดงาน
        $leave('2027-03-05', 'full', LeaveRequest::PENDING); // ใบลารออนุมัติยังนับขาดงาน
        // 9 มี.ค. มีแถวว่างของคำขอแก้เวลาที่ยังไม่อนุมัติ (ไม่มีเวลาเข้าออก) จึงยังนับขาดงาน
        Attendance::forceCreate(['employee_id' => $empId, 'work_date' => '2027-03-09', 'check_in' => null, 'status' => null]);

        $url = "/api/v1/attendances?all=1&employee_id={$empId}&date_from=2027-03-01&date_to=2027-03-12";
        $dates = fn () => array_column($this->as('hr')->getJson($url)->assertOk()->json('meta.absences'), 'work_date');
        // ไม่นับ: วันหยุด 1 · ลงเวลาแล้ว 2 · ขาดครึ่งเช้า 3 · ลาครึ่งวัน 4 · เสาร์-อาทิตย์ 6–7 · วันนี้ก่อนเลิกงาน 10 · อนาคต 11–12
        $this->assertSame(['2027-03-09', '2027-03-08', '2027-03-05'], $dates());

        // พ้นเวลาเลิกงานของบริษัท (เทียบระดับวินาที) จึงนับวันนี้
        $this->at('2027-03-10 18:29:59');
        $this->assertNotContains('2027-03-10', $dates());
        $this->at('2027-03-10 18:30:00');
        $this->assertSame('2027-03-10', $dates()[0]);

        // กรองสถานะหรือบริษัทอื่นไม่ส่ง · ไม่ต้องลงเวลาไม่นับ
        $this->as('hr')->getJson($url.'&status=on_time')->assertOk()->assertJsonCount(0, 'meta.absences');
        $this->as('hrB')->getJson($url)->assertOk()->assertJsonCount(0, 'meta.absences');
        $this->assignOrg('emp', ['require_attendance' => false]);
        $this->assertSame([], $dates());

        // นอกรอบการจ้าง (เริ่มงาน 8 มี.ค.) ไม่นับวันก่อนเริ่มงาน
        $this->assignOrg('emp', ['require_attendance' => true]);
        EmploymentPeriod::create(['employee_id' => $empId, 'company_id' => $this->companyA->id, 'start_date' => '2027-03-08']);
        $this->assertSame(['2027-03-10', '2027-03-09', '2027-03-08'], $dates());
    }

    /** RA6 หน้าลงเวลาพนักงานส่งวันทำงานของคนที่ไม่ต้องลงเวลา เกณฑ์เดียวกับ Dashboard (RA3, RA5) */
    public function test_ra6_admin_list_includes_people_not_required_to_clock_in(): void
    {
        // จ. 1 มี.ค. 2027 วันหยุดในปฏิทินของ emp · พ. 10 มี.ค. 09:00 = วันนี้ก่อนเวลาเลิกงาน
        $this->prepare('emp', '09:30:00', $this->holidayOnMarch1()->id);
        $this->at('2027-03-10 09:00:00');
        $empId = $this->employeeId('emp');
        $leadId = $this->employeeId('lead');
        $this->assignOrg('emp', ['require_attendance' => false]);
        $this->assignOrg('lead', ['work_place' => 'wfh']);
        $type = LeaveType::create(['name' => 'ลาทดสอบ', 'name_en' => 'Test leave', 'default_days' => 10, 'max_days' => 10, 'counts_holidays' => false, 'team_overlap_ok' => true, 'probation_exempt' => true, 'intern_only' => false]);
        LeaveRequest::forceCreate(['employee_id' => $empId, 'leave_type_id' => $type->id, 'start_date' => '2027-03-09', 'end_date' => '2027-03-11',
            'period' => 'full', 'days' => 3, 'reason' => 'ทดสอบ', 'status' => LeaveRequest::APPROVED]);
        Attendance::forceCreate(['employee_id' => $empId, 'work_date' => '2027-03-02', 'check_in' => '2027-03-02 09:20:00', 'status' => Attendance::ON_TIME]);

        $url = '/api/v1/attendances?all=1&date_from=2027-03-01&date_to=2027-03-12';
        $meta = fn (string $extra = '') => $this->as('hr')->getJson($url.$extra)->assertOk()->json('meta');
        $one = $meta("&employee_id={$empId}");
        // ไม่ส่ง: วันหยุด 1 · check in แล้ว 2 · เสาร์-อาทิตย์ 6–7 · อนาคต 11–12 · วันนี้ส่งทันที
        $this->assertSame(['2027-03-10', '2027-03-09', '2027-03-08', '2027-03-05', '2027-03-04', '2027-03-03'], array_column($one['not_required'], 'work_date'));
        $this->assertSame($empId, $one['not_required'][0]['employee']['id']);
        // วันลาที่เป็นไม่ต้องลงเวลาแล้วไม่ซ้ำใน leaves · วันลาในอนาคตยังอยู่ · ไม่นับขาดงาน
        $this->assertSame(['2027-03-11'], array_column($one['leaves'], 'work_date'));
        $this->assertSame([], $one['absences']);

        // ทั้ง Work From Home และยกเว้นการลงเวลา · คนที่ต้องลงเวลาไม่อยู่ในกลุ่มนี้
        $ids = collect($meta()['not_required'])->pluck('employee.id')->unique()->sort()->values()->all();
        $this->assertSame(collect([$empId, $leadId])->sort()->values()->all(), $ids);

        // กรองสถานะหรือบริษัทอื่นไม่ส่ง · ก่อนเริ่มงานไม่ส่ง
        $this->assertSame([], $meta('&status=on_time')['not_required']);
        $this->as('hrB')->getJson($url)->assertOk()->assertJsonCount(0, 'meta.not_required');
        EmploymentPeriod::create(['employee_id' => $empId, 'company_id' => $this->companyA->id, 'start_date' => '2027-03-09']);
        $this->assertSame(['2027-03-10', '2027-03-09'], array_column($meta("&employee_id={$empId}")['not_required'], 'work_date'));
    }

    private function holidayOnMarch1(): HolidayCalendar
    {
        $calendar = HolidayCalendar::create(['company_id' => $this->companyA->id, 'name' => 'ปฏิทินสำนักงาน', 'year' => 2027, 'status' => HolidayCalendar::ACTIVE]);
        Holiday::create(['calendar_id' => $calendar->id, 'holiday_date' => '2027-03-01', 'name' => 'วันหยุดทดสอบ', 'type' => 'company', 'source' => Holiday::SOURCE_MANUAL]);

        return $calendar;
    }

    public function test_l8_holiday_closes_check_in_and_is_not_recorded(): void
    {
        $this->prepare('emp', '09:30:00', $this->holidayOnMarch1()->id);

        $this->at('2027-03-01 10:15:00');
        $this->as('emp')->getJson('/api/v1/attendances/today')->assertOk()
            ->assertJsonPath('meta.is_holiday', true)
            ->assertJsonPath('meta.holiday_name', 'วันหยุดทดสอบ');

        $this->checkIn()->assertStatus(422)->assertJsonPath('code', 'HOLIDAY_NO_ATTENDANCE')
            ->assertJsonPath('message', fn (string $m) => str_contains($m, 'วันหยุดทดสอบ'));
        $this->assertSame(0, Attendance::count());
    }

    public function test_l8_holiday_closes_check_out(): void
    {
        $this->prepare('emp', '09:30:00', $this->holidayOnMarch1()->id);

        $this->at('2027-03-01 18:35:00');
        $this->checkOut()->assertStatus(422)->assertJsonPath('code', 'HOLIDAY_NO_ATTENDANCE');
    }

    public function test_l8_holiday_only_applies_to_employees_on_that_calendar(): void
    {
        // lead ไม่ได้ใช้ปฏิทินที่มีวันหยุดนี้ จึงลงเวลาได้ตามปกติ
        $this->prepare('emp', '09:30:00', $this->holidayOnMarch1()->id);

        $this->at('2027-03-01 09:20:00');
        $this->as('lead')->getJson('/api/v1/attendances/today')->assertOk()
            ->assertJsonPath('meta.is_holiday', false)->assertJsonPath('meta.holiday_name', null);
        $this->checkIn('lead')->assertCreated()->assertJsonPath('data.status', 'on_time');

        // วันถัดไปไม่ใช่วันหยุด emp ลงเวลาได้
        $this->at('2027-03-02 09:20:00');
        $this->checkIn()->assertCreated();
    }

    public function test_l5_l10_l11_late_count_is_per_calendar_year(): void
    {
        // L11: สาย 2 ครั้งใน ธ.ค. 2026 ไม่ยกไปปี 2027
        foreach (['2026-12-28', '2026-12-29', '2027-01-05', '2027-01-06'] as $day) {
            $this->at("{$day} 09:35:00");
            $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'late');
        }
        $this->as('emp')->getJson('/api/v1/attendances/me?year=2026')->assertOk()
            ->assertJsonPath('meta.year_summary.late_count', 2)->assertJsonPath('meta.year_summary.converted_absences', 0);
        $this->as('emp')->getJson('/api/v1/attendances/me?year=2027')
            ->assertJsonPath('meta.year_summary.late_count', 2)->assertJsonPath('meta.year_summary.converted_absences', 0);

        // L10 + L5: ครั้งที่ 3 ในเดือนอื่นของปีเดียวกัน นับขาดครึ่งเช้า 1 ครั้ง
        $this->at('2027-03-02 09:31:00');
        $this->checkIn()->assertCreated();
        $this->as('emp')->getJson('/api/v1/attendances/me?year=2027')
            ->assertJsonPath('meta.year_summary.late_count', 3)
            ->assertJsonPath('meta.year_summary.converted_absences', 1)
            ->assertJsonPath('meta.year_summary.remainder', 0)
            ->assertJsonPath('meta.year_summary.total_half_morning_absences', 1);

        // ยอดสายสะสมนับต่อเนื่องไม่จำกัด ไม่ถูกหักหลังแปลง · ครบ 6 ครั้ง = ขาดครึ่งเช้าจากสาย 2 ครั้ง
        // รวมกับขาดครึ่งเช้าจากการเข้าตั้งแต่ 09:40 อีก 1 ครั้ง
        foreach (['2027-03-03 09:35:00', '2027-03-04 09:36:00', '2027-04-01 09:39:59'] as $at) {
            $this->at($at);
            $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'late');
        }
        $this->at('2027-04-02 09:40:01');
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'absent_half_morning');
        $this->as('emp')->getJson('/api/v1/attendances/me?year=2027')
            ->assertJsonPath('meta.year_summary.late_count', 6)
            ->assertJsonPath('meta.year_summary.converted_absences', 2)
            ->assertJsonPath('meta.year_summary.remainder', 0)
            ->assertJsonPath('meta.year_summary.absent_half_morning', 1)
            ->assertJsonPath('meta.year_summary.total_half_morning_absences', 3);
    }

    public function test_today_returns_company_rules_and_reminder_time(): void
    {
        $this->prepare('emp', '08:30:00'); // ค่ารายคนไม่ถูกใช้
        $this->configure($this->companyA, ['work_start' => '09:00:00', 'work_end' => '18:00:00']);
        $this->at('2027-03-01 08:00:00');

        $this->as('emp')->getJson('/api/v1/attendances/today')->assertOk()
            ->assertJsonPath('data', null)
            ->assertJsonPath('meta.work_in_time', '09:00')
            ->assertJsonPath('meta.work_out_time', '18:00')
            ->assertJsonPath('meta.checkin_open_time', '08:30')
            ->assertJsonPath('meta.reminder_at', '08:50'); // L12
    }

    public function test_today_lists_all_checkin_locations_of_company_without_wifi_ip(): void
    {
        // check in ได้ทุกจุดของบริษัท ไม่ผูกจุดรายคน (ตัดสินใจ 11 ธ.ค. 2569) · ไม่เปิดเผย IP ของ Wi-Fi
        $other = OfficeLocation::factory()->create(['company_id' => $this->companyA->id]);
        OfficeLocation::factory()->create(['company_id' => $this->companyB->id]);
        $this->at('2027-03-01 08:00:00');

        $res = $this->as('emp')->getJson('/api/v1/attendances/today')->assertOk()
            ->assertJsonCount(2, 'meta.checkin_locations')
            ->assertJsonPath('meta.checkin_locations.0', [
                'id' => $this->office->id, 'name' => $this->office->name,
                'latitude' => self::LAT, 'longitude' => self::LNG, 'radius_m' => 100,
                'require_ip' => true, 'require_gps' => true, 'ip_match' => false,
            ]);
        $this->assertSame($other->id, $res->json('meta.checkin_locations.1.id'));
    }

    public function test_c18_today_tells_whether_current_ip_is_on_company_wifi(): void
    {
        $this->at('2027-03-01 08:00:00');
        $noIp = OfficeLocation::factory()->create(['company_id' => $this->companyA->id, 'require_ip' => false, 'wifi_ip' => null]);
        $today = fn (string $ip) => $this->as('emp')->withServerVariables(['REMOTE_ADDR' => $ip])->getJson('/api/v1/attendances/today')->assertOk();

        $today(self::OFFICE_IP)->assertJsonPath('meta.checkin_locations.0.ip_match', true);
        $res = $today('198.51.100.7')->assertJsonPath('meta.checkin_locations.0.ip_match', false);
        // จุดปิดตรวจ IP ได้ null และไม่ส่ง IP ของ Wi-Fi ออกไป
        $this->assertNull(collect($res->json('meta.checkin_locations'))->firstWhere('id', $noIp->id)['ip_match']);
        $this->assertStringNotContainsString(self::OFFICE_IP, $res->getContent());
    }

    public function test_check_in_accepts_any_location_of_company_even_if_old_assignment_differs(): void
    {
        // ข้อมูลเดิมที่ผูกจุดรายคนไว้ไม่จำกัดการ check in อีกแล้ว
        $other = OfficeLocation::factory()->create(['company_id' => $this->companyA->id]);
        $this->assignOrg('emp', ['location_id' => $other->id]);
        $this->users['emp']->refresh();
        $this->at('2027-03-01 09:20:00');

        $this->checkIn()->assertCreated()->assertJsonPath('data.location.id', $this->office->id);
    }

    public function test_ra1_work_from_home_does_not_check_in(): void
    {
        // Work From Home ไม่ต้องลงเวลา (ผู้ดูแลโครงการตัดสิน 17 ธ.ค. 2569 แทนข้อตกลง 11 ธ.ค. ที่ให้ check in แต่ไม่ตรวจจุด)
        // แม้ require_attendance ยังเป็น true ก็ไม่ต้องลงเวลา · ไม่เกิดแถวการลงเวลาจึงไม่นับสายหรือขาด
        $this->assignOrg('emp', ['work_place' => 'wfh', 'require_attendance' => true]);
        $this->users['emp']->refresh();
        $this->at('2027-03-01 09:35:00');

        $this->as('emp')->getJson('/api/v1/attendances/today')->assertOk()
            ->assertJsonPath('meta.work_place', 'wfh')
            ->assertJsonPath('meta.require_attendance', false);
        $this->as('emp')->withServerVariables(['REMOTE_ADDR' => '198.51.100.7'])
            ->postJson('/api/v1/attendances/check-in', [])
            ->assertStatus(422)->assertJsonPath('code', 'ATTENDANCE_NOT_REQUIRED');
        $this->assertSame(0, Attendance::where('employee_id', $this->employeeId('emp'))->count());
    }

    public function test_ra2_exempted_office_employee_cannot_check_in_until_required_again(): void
    {
        $this->at('2027-03-01 09:20:00');
        $this->assignOrg('emp', ['require_attendance' => false]);
        $this->users['emp']->refresh();

        $this->as('emp')->getJson('/api/v1/attendances/today')->assertOk()->assertJsonPath('meta.require_attendance', false);
        $this->checkIn()->assertStatus(422)->assertJsonPath('code', 'ATTENDANCE_NOT_REQUIRED');

        // กลับมาต้องลงเวลา: check in ได้และตรวจจุดตามปกติ
        $this->assignOrg('emp', ['require_attendance' => true]);
        $this->users['emp']->refresh();
        $this->as('emp')->getJson('/api/v1/attendances/today')->assertOk()->assertJsonPath('meta.require_attendance', true);
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'on_time');
    }

    public function test_office_work_place_still_requires_company_network(): void
    {
        $this->at('2027-03-01 09:20:00');
        $this->as('emp')->getJson('/api/v1/attendances/today')->assertOk()
            ->assertJsonPath('meta.work_place', 'office')
            ->assertJsonPath('meta.require_attendance', true);
        $this->checkIn(ip: '198.51.100.7')->assertStatus(422)->assertJsonPath('code', 'OUTSIDE_NETWORK');
    }

    public function test_company_without_rules_cannot_check_in(): void
    {
        SystemSetting::where('company_id', $this->companyA->id)->delete();
        $this->at('2027-03-01 09:00:00');
        $this->checkIn()->assertStatus(409)->assertJsonPath('code', 'ATTENDANCE_RULES_MISSING');
    }

    // ---------- เครื่องมือทดสอบตอนพัฒนา ----------

    public function test_l9_dev_time_header_is_ignored_for_non_super_admin_even_on_local(): void
    {
        // L9: role อื่นนอกจาก Super admin ห้ามกำหนดเวลาเองทุก environment
        $this->at('2027-03-01 09:35:00');
        $this->checkIn(body: [])->assertCreated()->assertJsonPath('data.status', 'late');
        foreach (['emp', 'lead', 'hr', 'admin'] as $key) {
            $this->as($key)->postJson('/api/v1/dev/attendances/reset-today')->assertNotFound();
        }
        $this->assertSame(1, Attendance::count());

        $this->as('lead')->withHeader('X-Dev-Now', '2027-03-01 09:00:00')->withServerVariables(['REMOTE_ADDR' => self::OFFICE_IP])
            ->postJson('/api/v1/attendances/check-in', ['latitude' => self::LAT, 'longitude' => self::LNG])
            ->assertCreated()->assertJsonPath('data.status', 'late');
        $this->as('hr')->withHeader('X-Dev-Now', 'ไม่ใช่เวลา')->getJson('/api/v1/attendances/today')
            ->assertOk()->assertJsonPath('meta.test_tools', false)->assertJsonPath('meta.server_time', '2027-03-01T09:35:00+07:00');

        // 22 ธ.ค. 2569: APP_ENV=local ก็ใช้ได้เฉพาะ Super admin (เดิม local ทุกคน)
        // ตรวจด้วย GET เพราะ local เปิดการตรวจ CSRF ของ POST ในเทสต์ (reset ใช้ TestClock::allowedFor ตัวเดียวกัน)
        $this->app['env'] = 'local';
        foreach (['emp', 'lead', 'hr', 'admin'] as $key) {
            $this->as($key)->withHeader('X-Dev-Now', '2027-03-01 08:45:00')->getJson('/api/v1/attendances/today')
                ->assertOk()->assertJsonPath('meta.test_tools', false)->assertJsonPath('meta.server_time', '2027-03-01T09:35:00+07:00');
        }
        $this->as('sa')->getJson('/api/v1/attendances/today')->assertOk()->assertJsonPath('meta.test_tools', true);
        $this->assertSame(2, Attendance::count());
    }

    public function test_l19_super_admin_can_use_test_clock_and_reset_outside_local(): void
    {
        // ผู้ดูแลโครงการตัดสิน 16 ธ.ค. 2569: Super admin กำหนดเวลาเองและรีเซตการลงเวลาของตนเองได้ทุกเซิร์ฟเวอร์ เพื่อทดสอบหลัง deploy
        $this->at('2027-03-01 12:00:00');
        $sa = fn (string $time) => $this->as('sa')->withHeader('X-Dev-Now', $time)->withServerVariables(['REMOTE_ADDR' => self::OFFICE_IP]);

        $sa('2027-03-02 08:15:00')->getJson('/api/v1/attendances/today')->assertOk()
            ->assertJsonPath('meta.test_tools', true)
            ->assertJsonPath('meta.date', '2027-03-02')
            ->assertJsonPath('meta.server_time', '2027-03-02T08:15:00+07:00');

        // check in ตามเวลาทดสอบ ใช้กติกาจริง: 09:35:00 = สาย
        $sa('2027-03-02 09:35:00')->postJson('/api/v1/attendances/check-in', ['latitude' => self::LAT, 'longitude' => self::LNG])
            ->assertCreated()->assertJsonPath('data.status', 'late');
        $this->assertDatabaseHas('attendances', ['employee_id' => $this->employeeId('sa'), 'work_date' => '2027-03-02']);

        // รีเซตลบเฉพาะการลงเวลาของวันที่ทดสอบของตนเอง และบันทึก AUDIT_LOG
        $this->checkIn('emp')->assertCreated();
        $attendanceId = Attendance::where('employee_id', $this->employeeId('sa'))->value('id');
        $sa('2027-03-02 10:00:00')->postJson('/api/v1/dev/attendances/reset-today')->assertOk()
            ->assertJsonPath('data.date', '2027-03-02')->assertJsonPath('data.deleted', 1);
        $this->assertDatabaseMissing('attendances', ['id' => $attendanceId]);
        $this->assertSame(1, Attendance::where('employee_id', $this->employeeId('emp'))->count());
        $this->assertTrue(AuditLog::where('target_table', 'ATTENDANCE')->where('target_id', $attendanceId)->where('action', 'delete')->exists());

        // รีเซตแล้ว check in ใหม่ได้ · 09:20:00 = ตรงเวลา · ไม่มีการลงเวลาให้ลบ = deleted 0
        $sa('2027-03-02 09:20:00')->postJson('/api/v1/attendances/check-in', ['latitude' => self::LAT, 'longitude' => self::LNG])
            ->assertCreated()->assertJsonPath('data.status', 'on_time');
        $sa('2027-03-05 09:00:00')->postJson('/api/v1/dev/attendances/reset-today')->assertOk()->assertJsonPath('data.deleted', 0);

        // รูปแบบเวลาไม่ถูกต้องหรือวันที่ไม่มีจริง = 422
        $sa('2027-03-02 9:35')->getJson('/api/v1/attendances/today')->assertStatus(422)->assertJsonPath('code', 'INVALID_TEST_TIME');
        $sa('2027-02-30 09:00:00')->getJson('/api/v1/attendances/today')->assertStatus(422)->assertJsonPath('code', 'INVALID_TEST_TIME');
    }

    public function test_dev_time_header_sets_server_time_in_local(): void
    {
        // เรียก middleware ตรง เพราะเปลี่ยนทั้งแอปเป็น local จะเปิดการตรวจ CSRF ของคำขอทดสอบ
        $this->app['env'] = 'local';
        $this->at('2027-03-01 12:00:00');
        // 22 ธ.ค. 2569: local ก็ใช้ได้เฉพาะ Super admin
        $seenAs = function (string $key): ?string {
            $request = Request::create('/api/v1/attendances/check-in', 'POST', server: ['HTTP_X_DEV_NOW' => '2027-03-01 09:30:01']);
            $request->setUserResolver(fn () => $this->users[$key]);
            $seen = null;
            (new DevTimeTravel)->handle($request, function () use (&$seen) {
                $seen = now()->format('Y-m-d H:i:s');

                return response()->noContent();
            });

            return $seen;
        };

        $this->assertSame('2027-03-01 09:30:01', $seenAs('sa'));
        // คืนเวลาที่ตรึงไว้หลังจบคำขอ
        $this->assertSame('2027-03-01 12:00:00', now()->format('Y-m-d H:i:s'));
        // role อื่นส่ง header มาก็ถูกละเลย
        $this->assertSame('2027-03-01 12:00:00', $seenAs('emp'));
    }

    // ---------- check out ----------

    public function test_check_out_requires_check_in_and_only_once(): void
    {
        $this->at('2027-03-01 18:35:00');
        $this->checkOut()->assertStatus(409)->assertJsonPath('code', 'NOT_CHECKED_IN');

        $this->at('2027-03-01 09:00:00');
        $this->checkIn()->assertCreated();
        $this->at('2027-03-01 18:35:00');
        $this->checkOut()->assertOk()->assertJsonPath('data.check_out', now()->toIso8601String());
        $this->checkOut()->assertStatus(409)->assertJsonPath('code', 'ALREADY_CHECKED_OUT');
    }

    public function test_l20_check_out_before_check_in_time_is_rejected(): void
    {
        // check in ด้วยเวลาทดสอบ 11:53 แล้ว check out ด้วยเวลาที่ย้อนหลัง (เช่น กลับไปใช้เวลาจริงตอนเช้า) ต้องไม่บันทึก
        $this->at('2027-03-01 11:53:41');
        $this->checkIn()->assertCreated();

        $this->at('2027-03-01 06:53:55');
        $this->checkOut()->assertStatus(422)
            ->assertJsonPath('code', 'CHECK_OUT_BEFORE_CHECK_IN')
            ->assertJsonPath('message', 'เวลาออกงานต้องไม่ก่อนเวลาเข้างาน (เข้างาน 11:53 น.) หากใช้เครื่องมือทดสอบเวลา กรุณาตั้งเวลาทดสอบให้หลังเวลาเข้างาน');
        $this->assertNull(Attendance::first()->check_out);

        // เวลาเดียวกับเวลาเข้า (ระดับวินาที) และหลังจากนั้น check out ได้
        $this->at('2027-03-01 11:53:41');
        $this->checkOut()->assertOk()->assertJsonPath('data.check_out', now()->toIso8601String());
    }

    public function test_check_out_does_not_require_office_network_or_gps(): void
    {
        // check out ไม่ตรวจ Wi-Fi และพิกัด (ยืนยัน 10 ธ.ค. 2569): ออกจากบริษัทแล้วกดจากเครือข่ายอื่นโดยไม่ส่งพิกัดได้
        $this->at('2027-03-01 09:00:00');
        $this->checkIn()->assertCreated();

        $this->at('2027-03-01 18:40:00');
        $this->as('emp')->withServerVariables(['REMOTE_ADDR' => '198.51.100.7'])
            ->postJson('/api/v1/attendances/check-out')
            ->assertOk()->assertJsonPath('data.check_out', now()->toIso8601String());
    }

    // ---------- ยกเว้นการสาย ----------

    public function test_l7_exempted_late_is_not_counted(): void
    {
        $this->at('2027-03-01 09:35:00');
        $id = $this->checkIn()->json('data.id');

        $this->as('hr')->postJson("/api/v1/attendances/{$id}/exempt", ['reason' => 'รถไฟฟ้าขัดข้อง'])->assertOk()
            ->assertJsonPath('data.is_exempt', true)->assertJsonPath('data.status', 'late');

        $this->as('emp')->getJson('/api/v1/attendances/me?year=2027')->assertJsonPath('meta.year_summary.late_count', 0);
        $log = AuditLog::where('target_table', 'ATTENDANCE')->where('target_id', $id)->sole();
        $this->assertSame('รถไฟฟ้าขัดข้อง', $log->reason);
        $this->assertSame($this->users['hr']->id, $log->user_id);
    }

    public function test_l13_absent_after_threshold_exempted_with_reason(): void
    {
        $this->at('2027-03-01 09:45:00');
        $id = $this->checkIn()->assertJsonPath('data.status', 'absent_half_morning')->json('data.id');

        $this->as('admin')->postJson("/api/v1/attendances/{$id}/exempt", ['reason' => 'น้ำท่วมฉับพลัน (เหตุสุดวิสัย)'])->assertOk();
        $this->as('emp')->getJson('/api/v1/attendances/me?year=2027')
            ->assertJsonPath('meta.year_summary.absent_half_morning', 0)
            ->assertJsonPath('meta.year_summary.total_half_morning_absences', 0);
    }

    public function test_l14_exemption_without_reason_is_rejected(): void
    {
        $this->at('2027-03-01 09:45:00');
        $id = $this->checkIn()->json('data.id');

        $this->as('hr')->postJson("/api/v1/attendances/{$id}/exempt", ['reason' => ''])->assertStatus(422)->assertJsonValidationErrors(['reason']);
        $this->as('hr')->postJson("/api/v1/attendances/{$id}/exempt", ['reason' => '   '])->assertStatus(422);
        $this->assertFalse(Attendance::find($id)->isExempt());
    }

    public function test_late_before_cutoff_can_be_exempted_without_reason(): void
    {
        $this->at('2027-03-01 09:35:00');
        $id = $this->checkIn()->json('data.id');

        $this->as('hr')->postJson("/api/v1/attendances/{$id}/exempt", [])->assertOk()
            ->assertJsonPath('data.is_exempt', true)
            ->assertJsonPath('data.exception_note', 'ยกเว้นการสายโดยไม่ระบุเหตุผล');
    }

    public function test_index_returns_late_count_ytd_and_limit(): void
    {
        foreach (['2027-03-01', '2027-03-02'] as $day) {
            $this->at("{$day} 09:35:00");
            $this->checkIn()->assertCreated();
        }
        $this->as('hr')->getJson('/api/v1/attendances?date_from=2027-03-02')->assertOk()
            ->assertJsonPath("meta.late_count_ytd.{$this->employeeId('emp')}", 2)
            ->assertJsonPath('meta.late_count_limit', 3)
            ->assertJsonPath('meta.late_year', 2027);

        // เข้าตั้งแต่ 09:40 นับขาดครึ่งเช้าของปีแยกจากยอดสาย · รายการที่ยกเว้นไม่นับ
        $this->at('2027-03-03 09:45:00');
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'absent_half_morning');
        $this->at('2027-03-04 09:50:00');
        $exemptId = $this->checkIn()->assertCreated()->json('data.id');
        $this->as('hr')->postJson("/api/v1/attendances/{$exemptId}/exempt", ['reason' => 'น้ำท่วมฉับพลัน (เหตุสุดวิสัย)'])->assertOk();
        $this->as('hr')->getJson('/api/v1/attendances?date_from=2027-03-04')->assertOk()
            ->assertJsonPath("meta.late_count_ytd.{$this->employeeId('emp')}", 2)
            ->assertJsonPath("meta.absent_half_morning_ytd.{$this->employeeId('emp')}", 1);
    }

    /** ยื่นคำขอแก้เวลาของ emp พร้อมรูปหลักฐาน (บังคับแนบ 24 ธ.ค. 2569) */
    private function requestCorrection(array $body): TestResponse
    {
        Storage::fake('local');

        return $this->as('emp')->postJson('/api/v1/time-corrections', $body + ['evidence' => UploadedFile::fake()->image('evidence.png')]);
    }

    public function test_employee_withdraws_pending_time_correction(): void
    {
        $this->at('2027-03-02 10:00:00');
        $id = $this->requestCorrection(['work_date' => '2027-03-01', 'new_check_in' => '09:20', 'reason' => 'ลืม'])->assertCreated()->json('data.id');

        $this->as('lead')->deleteJson("/api/v1/time-corrections/{$id}")->assertNotFound();
        $this->as('emp')->deleteJson("/api/v1/time-corrections/{$id}")->assertOk();
        $this->assertSame(0, TimeCorrection::count());
        // แถวลงเวลาว่างที่สร้างให้คำขอนี้ถูกลบด้วย
        $this->assertSame(0, Attendance::count());
    }

    public function test_decided_time_correction_cannot_be_withdrawn(): void
    {
        $this->at('2027-03-02 10:00:00');
        $id = $this->requestCorrection(['work_date' => '2027-03-01', 'new_check_in' => '09:20', 'reason' => 'ลืม'])->assertCreated()->json('data.id');
        TimeCorrection::whereKey($id)->update(['status' => TimeCorrection::REJECTED]);

        $this->as('emp')->deleteJson("/api/v1/time-corrections/{$id}")->assertStatus(409)->assertJsonPath('code', 'CORRECTION_ALREADY_DECIDED');
    }

    public function test_exemption_rules(): void
    {
        $this->at('2027-03-01 09:20:00');
        $onTime = $this->checkIn()->json('data.id');
        $this->as('hr')->postJson("/api/v1/attendances/{$onTime}/exempt", ['reason' => 'x'])->assertStatus(409)->assertJsonPath('code', 'NOT_LATE');

        $this->at('2027-03-01 09:35:00');
        $own = $this->checkIn('hr')->json('data.id');
        $this->as('hr')->postJson("/api/v1/attendances/{$own}/exempt", ['reason' => 'x'])->assertStatus(403)->assertJsonPath('code', 'CANNOT_DECIDE_SELF');

        // HR ยกเว้นให้ Admin ไม่ได้ (จัดการได้เฉพาะ Employee และ Lead)
        $admin = $this->checkIn('admin')->json('data.id');
        $this->as('hr')->postJson("/api/v1/attendances/{$admin}/exempt", ['reason' => 'x'])->assertStatus(403);
        $this->as('sa')->postJson("/api/v1/attendances/{$admin}/exempt", ['reason' => 'x'])->assertOk();

        $this->as('sa')->postJson("/api/v1/attendances/{$admin}/exempt", ['reason' => 'y'])->assertStatus(409)->assertJsonPath('code', 'ALREADY_EXEMPT');
    }

    // ---------- สิทธิ์ ----------

    public function test_r1_lead_and_employee_cannot_exempt_and_employee_cannot_list_all(): void
    {
        $this->at('2027-03-01 09:35:00');
        $id = $this->checkIn()->json('data.id');

        $this->as('lead')->postJson("/api/v1/attendances/{$id}/exempt", ['reason' => 'x'])->assertForbidden();
        $this->as('emp')->postJson("/api/v1/attendances/{$id}/exempt", ['reason' => 'x'])->assertForbidden();
        $this->as('emp')->getJson('/api/v1/attendances')->assertForbidden(); // R10
    }

    public function test_r2_hr_of_other_company_gets_404(): void
    {
        $this->at('2027-03-01 09:35:00');
        $id = $this->checkIn()->json('data.id');

        $this->as('hrB')->getJson("/api/v1/attendances/{$id}")->assertNotFound();
        $this->as('hrB')->postJson("/api/v1/attendances/{$id}/exempt", ['reason' => 'x'])->assertNotFound();
        $this->as('hrB')->getJson('/api/v1/attendances?date_from=2027-03-01')->assertOk()->assertJsonPath('meta.total', 0);
        $this->as('hr')->getJson('/api/v1/attendances?date_from=2027-03-01')->assertOk()->assertJsonPath('meta.total', 1);
    }

    public function test_r6_r7_lead_sees_only_own_team(): void
    {
        $team = Team::factory()->create(['company_id' => $this->companyA->id, 'lead_employee_id' => $this->employeeId('lead')]);
        $this->assignOrg('lead', ['team_id' => $team->id]);
        $this->assignOrg('emp', ['team_id' => $team->id]);
        $this->assignOrg('hr', ['team_id' => $this->org[$this->companyA->id]['team']]);

        $this->at('2027-03-01 09:20:00');
        $this->checkIn('emp')->assertCreated();
        $other = $this->checkIn('hr')->json('data.id');

        $this->as('lead')->getJson('/api/v1/attendances')->assertOk()
            ->assertJsonPath('meta.total', 1)
            ->assertJsonPath('data.0.employee.id', $this->employeeId('emp'));
        $this->as('lead')->getJson("/api/v1/attendances/{$other}")->assertNotFound();
    }

    public function test_index_filters_by_status_and_exempt(): void
    {
        $this->at('2027-03-01 09:20:00');
        $this->checkIn('lead');
        $this->at('2027-03-01 09:35:00');
        $late = $this->checkIn('emp')->json('data.id');

        $this->as('hr')->getJson('/api/v1/attendances?status=late')->assertJsonPath('meta.total', 1);
        $this->as('hr')->getJson('/api/v1/attendances?status=late&exempt=0')->assertJsonPath('meta.total', 1);
        $this->as('hr')->postJson("/api/v1/attendances/{$late}/exempt", ['reason' => 'เหตุจำเป็น'])->assertOk();
        $this->as('hr')->getJson('/api/v1/attendances?status=late&exempt=0')->assertJsonPath('meta.total', 0);
        $this->as('hr')->getJson('/api/v1/attendances?exempt=1')->assertJsonPath('meta.total', 1);
    }

    // ---------- ขอแก้เวลา ----------

    public function test_time_correction_for_day_without_record_creates_pending_request(): void
    {
        $this->at('2027-03-02 10:00:00');

        $this->requestCorrection([
            'work_date' => '2027-03-01', 'new_check_in' => '09:25', 'new_check_out' => '18:40', 'reason' => 'ลืมบันทึก check in',
        ])->assertCreated()
            ->assertJsonPath('data.status', 'pending')
            ->assertJsonPath('data.work_date', '2027-03-01')
            ->assertJsonPath('data.current_check_in', null)
            ->assertJsonPath('data.new_check_in', Carbon::parse('2027-03-01 09:25', 'Asia/Bangkok')->toIso8601String());

        $attendance = Attendance::where('employee_id', $this->employeeId('emp'))->sole();
        $this->assertNull($attendance->check_in);
        $this->assertNull($attendance->status);
        $this->as('emp')->getJson('/api/v1/time-corrections')->assertOk()->assertJsonPath('meta.total', 1);
        $this->as('lead')->getJson('/api/v1/time-corrections')->assertOk()->assertJsonPath('meta.total', 0);

        // แถวว่างไม่ขึ้นในหน้าดูการลงเวลาของทุกคน
        $this->as('hr')->getJson('/api/v1/attendances?date_from=2027-03-01')->assertJsonPath('meta.total', 0);
    }

    public function test_time_correction_validation(): void
    {
        $this->at('2027-03-01 09:00:00');
        $this->checkIn()->assertCreated();

        $this->requestCorrection(['work_date' => '2027-03-01', 'reason' => 'x'])
            ->assertStatus(422)->assertJsonValidationErrors(['new_check_in']);
        $this->requestCorrection(['work_date' => '2027-03-02', 'new_check_in' => '09:00', 'reason' => 'x'])
            ->assertStatus(422)->assertJsonValidationErrors(['work_date']);
        $this->requestCorrection(['work_date' => '2027-03-01', 'new_check_out' => '08:50', 'reason' => 'x'])
            ->assertStatus(422)->assertJsonValidationErrors(['new_check_out']);
        $this->requestCorrection(['work_date' => '2027-03-01', 'new_check_out' => '18:30', 'reason' => 'x'])
            ->assertStatus(422)->assertJsonPath('errors.new_check_out.0', 'ขอแก้เป็นเวลาในอนาคตไม่ได้');

        $this->at('2027-03-01 18:45:00');
        $this->requestCorrection(['work_date' => '2027-03-01', 'new_check_out' => '18:30', 'reason' => 'ลืม check out'])
            ->assertCreated()->assertJsonPath('data.current_check_in', Carbon::parse('2027-03-01 09:00', 'Asia/Bangkok')->toIso8601String());
        $this->requestCorrection(['work_date' => '2027-03-01', 'new_check_out' => '18:35', 'reason' => 'ซ้ำ'])
            ->assertStatus(409)->assertJsonPath('code', 'CORRECTION_PENDING');
        $this->assertSame(1, TimeCorrection::count());
    }

    public function test_check_in_fills_row_created_by_correction_request(): void
    {
        $this->at('2027-03-01 08:45:00');
        $this->requestCorrection(['work_date' => '2027-03-01', 'new_check_in' => '08:40', 'reason' => 'ระบบขัดข้อง'])->assertCreated();

        $this->at('2027-03-01 09:00:00');
        $this->checkIn()->assertCreated()->assertJsonPath('data.status', 'on_time');
        $this->assertSame(1, Attendance::count());
    }
}
