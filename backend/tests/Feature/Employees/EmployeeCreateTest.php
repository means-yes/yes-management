<?php

namespace Tests\Feature\Employees;

use App\Models\AuditLog;
use App\Models\Employee;
use App\Models\EmployeeOrg;
use App\Models\EmploymentPeriod;
use App\Models\HolidayCalendar;
use App\Models\OfficeLocation;
use App\Models\User;
use App\Notifications\AccountSetupNotification;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;

/** Feature 3 · เพิ่มพนักงานผ่านฟอร์ม 3 หน้า และแก้ไขภายหลัง (test-plan E1, E2, E7–E11) */
class EmployeeCreateTest extends EmployeeTestCase
{
    public function test_hr_adds_employee_with_account_and_first_employment_period(): void
    {
        $response = $this->as('hr')->postJson('/api/v1/employees', $this->payload())
            ->assertCreated()
            ->assertJsonPath('data.status', 'active')
            ->assertJsonPath('data.account.status', 'pending')
            ->assertJsonPath('data.account.role_code', 'EMP')
            ->assertJsonPath('data.profile.national_id_masked', '•••••••••1000')
            ->assertJsonPath('data.employment.work_in_time', '09:30')
            ->assertJsonPath('data.employment.employee_type_label', 'พนักงานทดลองงาน')
            ->assertJsonMissingPath('data.profile.national_id');

        $this->assertMatchesRegularExpression('/^YES\d{3}$/', $response->json('data.employee_code'));
        $employee = Employee::findOrFail($response->json('data.id'));
        $user = User::where('email', 'new1@example.com')->sole();
        $this->assertTrue($user->hasPendingSetup());
        Notification::assertSentTo($user, AccountSetupNotification::class);
        $this->assertSame(1, EmploymentPeriod::where('employee_id', $employee->id)->whereNull('end_date')->count());

        // เลขบัตรในฐานข้อมูลถูกเข้ารหัส และไม่อยู่ในประวัติระบบ
        $raw = DB::table('employee_profiles')->where('employee_id', $employee->id)->value('national_id');
        $this->assertStringNotContainsString('1000000001000', $raw);
        $this->assertSame('1000000001000', $employee->profile->national_id);
        $log = AuditLog::where('target_table', 'EMPLOYEE')->sole();
        $this->assertSame('create', $log->action);
        $this->assertStringNotContainsString('1000000001000', json_encode($log->new_values));
    }

    public function test_e1_e2_code_is_shared_across_companies_and_never_reused(): void
    {
        // ใช้รหัสครบทุกเลขยกเว้น YES123 โดย YES482 เป็นของบริษัท A และ YES500 เป็นของผู้ลาออก
        $rows = array_map(fn ($n) => [
            'employee_code' => 'YES'.str_pad((string) $n, 3, '0', STR_PAD_LEFT),
            'status' => $n === 500 ? Employee::STATUS_RESIGNED : Employee::STATUS_ACTIVE,
            'created_at' => now(), 'updated_at' => now(),
        ], array_diff(range(0, 999), [123]));
        DB::table('employees')->insertOrIgnore($rows);

        $this->as('hrB')->postJson('/api/v1/employees', $this->payload($this->companyB))
            ->assertCreated()->assertJsonPath('data.employee_code', 'YES123');

        $this->as('hrB')->postJson('/api/v1/employees', $this->payload($this->companyB))
            ->assertStatus(409)->assertJsonPath('code', 'EMPLOYEE_CODE_EXHAUSTED');
    }

    public function test_e7_e8_identity_numbers_are_optional_on_create_but_format_is_checked(): void
    {
        // ฟอร์มเพิ่มพนักงานไม่บังคับกรอก (16 ธ.ค. 2569): เว้นเลขไว้แล้วมาเติมที่หน้าแก้ไขได้ แต่ถ้ากรอกต้องถูกรูปแบบ
        $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['profile' => ['nationality_type' => 'foreign', 'national_id' => null]]))
            ->assertCreated()->assertJsonPath('data.profile.nationality_type', 'foreign');
        $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['profile' => ['national_id' => null]]))
            ->assertCreated();
        $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['profile' => ['national_id' => '12345']]))
            ->assertStatus(422)->assertJsonValidationErrors(['profile.national_id']);

        // ชาวต่างชาติไม่เก็บเลขบัตรประชาชน แม้ส่งมา
        $foreigner = $this->createEmployee('hr', null, ['profile' => ['nationality_type' => 'foreign', 'title_prefix' => 'Mr.', 'passport_no' => 'aa 1234567']]);
        $this->assertNull($foreigner->profile->national_id);
        $this->assertSame('AA1234567', $foreigner->profile->passport_no);
    }

    public function test_e9_blank_form_is_saved_with_defaults_and_without_account(): void
    {
        // ทุกช่องว่างเหมือนกดบันทึกฟอร์มเปล่า (ฟอร์มส่ง string ว่างและที่อยู่/ผู้ติดต่อที่ทุกช่องว่าง)
        $blank = [
            'profile' => ['first_name_th' => '', 'birth_date' => ''],
            'contact' => ['email' => '', 'personal_email' => '', 'personal_phone' => ''],
            'addresses' => ['current' => ['country' => 'Thailand', 'address_line' => '', 'province' => ''], 'registered' => null],
            'emergency_contacts' => [['first_name' => '', 'last_name' => '', 'relationship' => '', 'phone' => '']],
            'employment' => ['company_id' => null, 'start_date' => '', 'work_in_time' => '', 'work_out_time' => ''],
        ];
        $response = $this->as('hr')->postJson('/api/v1/employees', $blank)
            ->assertCreated()
            ->assertJsonPath('data.account', null)
            ->assertJsonPath('data.profile.nationality_type', 'thai')
            ->assertJsonPath('data.employment.work_in_time', '09:30')
            ->assertJsonPath('data.employment.work_out_time', '18:30')
            ->assertJsonPath('message', fn ($m) => str_contains($m, 'ยังไม่ได้สร้างบัญชีผู้ใช้'));

        $employee = Employee::findOrFail($response->json('data.id'));
        $this->assertSame($this->companyA->id, $employee->org->company_id);
        $this->assertSame(now('Asia/Bangkok')->toDateString(), $employee->currentPeriod->start_date->format('Y-m-d'));
        $this->assertSame('probationary', $employee->employment->employee_type);
        $this->assertNull($employee->profile->first_name_th);
        $this->assertSame(0, $employee->emergencyContacts()->count());
        $this->assertSame(0, $employee->addresses()->count());
        $this->assertNull($employee->user);
        $this->assertSame(1, $employee->probations()->count());
        Notification::assertNothingSent();
    }

    public function test_e10_adding_company_email_later_creates_account_and_sends_invitation(): void
    {
        $id = $this->as('hr')->postJson('/api/v1/employees', ['profile' => [], 'employment' => []])->assertCreated()->json('data.id');

        $page2 = collect($this->payload())->only(['contact', 'addresses', 'emergency_contacts'])->all();
        $this->as('hr')->putJson("/api/v1/employees/{$id}", $page2)
            ->assertOk()
            ->assertJsonPath('data.account.email', $page2['contact']['email'])
            ->assertJsonPath('data.account.role_code', 'EMP');

        $user = User::where('email', $page2['contact']['email'])->sole();
        $this->assertSame($id, $user->employee_id);
        Notification::assertSentTo($user, AccountSetupNotification::class);
    }

    public function test_e11_edit_page_saves_with_blank_fields_like_the_add_form(): void
    {
        // พนักงานที่เพิ่มโดยกรอกแค่ชื่อ แล้วแก้ไขทีละช่อง: หน้าแก้ไขส่งครบ 3 หน้าทุกครั้ง ช่องอื่นยังว่างได้
        $id = $this->as('hr')->postJson('/api/v1/employees', ['profile' => ['first_name_th' => 'มีน'], 'employment' => []])
            ->assertCreated()->json('data.id');
        $saved = Employee::findOrFail($id)->employment;
        $editPage = [
            'profile' => [
                'nationality_type' => 'thai', 'title_prefix' => '', 'first_name_th' => 'มีน', 'last_name_th' => '',
                'first_name_en' => '', 'last_name_en' => '', 'nickname_th' => 'มีน', 'birth_date' => '', 'gender' => '', 'national_id' => null,
            ],
            'contact' => ['email' => null, 'work_phone' => null, 'personal_email' => '', 'personal_phone' => '', 'line_id' => null],
            'addresses' => ['current' => null, 'registered' => null],
            'emergency_contacts' => [],
            'employment' => [
                'company_id' => $this->companyA->id, 'position_id' => null, 'team_id' => null, 'job_level' => null,
                'start_date' => now('Asia/Bangkok')->toDateString(), 'employee_type' => 'probationary',
                'employment_type' => 'monthly', 'manpower_type' => 'new',
                'work_in_time' => substr($saved->work_in_time, 0, 5), 'work_out_time' => substr($saved->work_out_time, 0, 5),
            ],
        ];
        $this->as('hr')->putJson("/api/v1/employees/{$id}", $editPage)
            ->assertOk()->assertJsonPath('data.account', null);
        $employee = Employee::findOrFail($id);
        $this->assertSame('มีน', $employee->profile->nickname_th);
        $this->assertNull($employee->profile->last_name_th);
        $this->assertNull($employee->user);
        Notification::assertNothingSent();

        // รูปแบบที่กรอกผิดยังปฏิเสธ · เวลาเข้างานที่ส่งว่างมาไม่ error เพราะตอนแก้ล็อกตามเวลาของบริษัท (E12)
        $this->as('hr')->putJson("/api/v1/employees/{$id}", array_replace_recursive($editPage, [
            'employment' => ['work_in_time' => ''], 'contact' => ['personal_email' => 'not-an-email'],
        ]))->assertStatus(422)->assertJsonValidationErrors(['contact.personal_email'])
            ->assertJsonMissingValidationErrors(['employment.work_in_time']);

        // พนักงานที่มีบัญชีแล้ว ลบอีเมลบริษัทออกไม่ได้ · ไม่ส่งเลขบัตร = คงเลขเดิม
        $withAccount = $this->createEmployee('hr');
        $this->as('hr')->putJson("/api/v1/employees/{$withAccount->id}", ['contact' => ['email' => null], 'addresses' => [], 'emergency_contacts' => []])
            ->assertStatus(422)->assertJsonValidationErrors(['contact.email']);
        $this->as('hr')->putJson("/api/v1/employees/{$withAccount->id}", ['profile' => ['nationality_type' => 'thai', 'national_id' => null]])
            ->assertOk();
        $this->assertSame('1000000001000', $withAccount->fresh()->profile->national_id);
    }

    public function test_national_id_and_company_email_must_be_unique(): void
    {
        $this->createEmployee();

        $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, [
            'profile' => ['national_id' => '1000000001000'],
            'contact' => ['email' => 'NEW1@example.com'],
        ]))->assertStatus(422)->assertJsonValidationErrors(['profile.national_id', 'contact.email']);
    }

    public function test_hr_adds_only_to_own_company_with_organization_data_of_that_company(): void
    {
        $this->as('hr')->postJson('/api/v1/employees', $this->payload($this->companyB))
            ->assertStatus(422)->assertJsonValidationErrors(['employment.company_id']);

        $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['employment' => [
            'position_id' => $this->org[$this->companyB->id]['position'],
            'team_id' => $this->org[$this->companyB->id]['team'],
            'location_id' => $this->org[$this->companyB->id]['location'],
            'supervisor_id' => $this->employeeId('hrB'),
        ]]))->assertStatus(422)->assertJsonValidationErrors([
            'employment.position_id', 'employment.team_id', 'employment.location_id', 'employment.supervisor_id',
        ]);

        // Super admin เพิ่มพนักงานให้บริษัทใดก็ได้
        $this->createEmployee('sa', $this->companyB);
    }

    public function test_work_in_time_range_is_read_from_company_settings(): void
    {
        $early = $this->payload(null, ['employment' => ['work_in_time' => '08:00']]);
        $this->as('hr')->postJson('/api/v1/employees', $early)
            ->assertStatus(422)
            ->assertJsonValidationErrors(['employment.work_in_time' => 'เวลาเข้างานต้องอยู่ระหว่าง 08:30 ถึง 09:30 น. ตามกติกาของบริษัท']);

        $this->configure($this->companyA, ['checkin_open_time' => '07:30:00']);
        $this->as('hr')->postJson('/api/v1/employees', $early)->assertCreated();

        $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['employment' => ['work_in_time' => '09:31', 'work_out_time' => '09:00']]))
            ->assertStatus(422)->assertJsonValidationErrors(['employment.work_in_time', 'employment.work_out_time']);
    }

    public function test_company_without_settings_cannot_receive_employees(): void
    {
        $this->companyA->systemSetting()->delete();

        $this->as('hr')->postJson('/api/v1/employees', $this->payload())
            ->assertStatus(422)->assertJsonValidationErrors(['employment.company_id']);
    }

    public function test_new_account_role_is_employee_or_lead_only(): void
    {
        $this->as('sa')->postJson('/api/v1/employees', $this->payload(null, ['employment' => ['role_code' => 'ADMIN']]))
            ->assertStatus(422)->assertJsonValidationErrors(['employment.role_code']);
        $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['employment' => ['role_code' => 'LEAD']]))
            ->assertCreated()->assertJsonPath('data.account.role_code', 'LEAD');
    }

    public function test_steps_can_be_validated_one_page_at_a_time(): void
    {
        $payload = $this->payload();

        $this->as('hr')->postJson('/api/v1/employees/validate-step', ['step' => 1, 'profile' => $payload['profile']])->assertOk();
        // ตอนเพิ่มไม่บังคับกรอก จึงเหลือเฉพาะ error ของรูปแบบที่ผิด
        $this->as('hr')->postJson('/api/v1/employees/validate-step', ['step' => 2, 'contact' => ['email' => 'bad']])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['contact.email'])
            ->assertJsonMissingValidationErrors(['contact.personal_email', 'addresses', 'emergency_contacts', 'profile', 'employment']);
        $this->as('hr')->postJson('/api/v1/employees/validate-step', ['step' => 3, 'employment' => $payload['employment']])->assertOk();
        $this->as('hr')->postJson('/api/v1/employees/validate-step', ['step' => 4])->assertStatus(422);

        $this->assertSame(0, Employee::whereHas('profile')->count());
    }

    public function test_new_employee_is_not_bound_to_a_checkin_location(): void
    {
        // สถานที่ทำงานคือบริษัทที่สังกัด · ไม่บังคับและไม่เก็บจุด check in รายคน (check in ได้ทุกจุดของบริษัท)
        $payload = $this->payload();
        unset($payload['employment']['location_id']);
        $id = $this->as('hr')->postJson('/api/v1/employees', $payload)->assertCreated()->json('data.id');
        $this->assertNull(EmployeeOrg::where('employee_id', $id)->value('location_id'));

        // หน้าเว็บรุ่นเก่าที่ยังส่งจุดมา ระบบรับได้แต่ไม่ผูกจุดรายคน
        $id = $this->as('hr')->postJson('/api/v1/employees', $this->payload())->assertCreated()->json('data.id');
        $this->assertNull(EmployeeOrg::where('employee_id', $id)->value('location_id'));
    }

    public function test_job_level_ceo_label(): void
    {
        $this->as('hr')->getJson('/api/v1/employees/options')->assertOk()
            ->assertJsonPath('data.job_levels.0', ['value' => 'ceo', 'label' => 'ประธานเจ้าหน้าที่บริหาร / CEO']);
    }

    public function test_work_place_defaults_to_company_and_accepts_work_from_home(): void
    {
        $this->as('hr')->getJson('/api/v1/employees/options')->assertOk()
            ->assertJsonPath('data.work_places', [
                ['value' => 'office', 'label' => 'บริษัทที่สังกัด'],
                ['value' => 'wfh', 'label' => 'Work From Home'],
            ]);

        // ไม่ส่งมา = บริษัทที่สังกัด
        $id = $this->as('hr')->postJson('/api/v1/employees', $this->payload())->assertCreated()->json('data.id');
        $this->assertSame('office', EmployeeOrg::where('employee_id', $id)->value('work_place'));
        $this->as('hr')->getJson("/api/v1/employees/{$id}")->assertOk()
            ->assertJsonPath('data.employment.work_place', 'office')
            ->assertJsonPath('data.employment.work_place_label', $this->companyA->fresh()->label());

        $id = $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['employment' => ['work_place' => 'wfh']]))
            ->assertCreated()->json('data.id');
        $this->assertSame('wfh', EmployeeOrg::where('employee_id', $id)->value('work_place'));
        $this->as('hr')->getJson("/api/v1/employees/{$id}")->assertOk()
            ->assertJsonPath('data.employment.work_place_label', 'Work From Home');

        $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['employment' => ['work_place' => 'moon']]))
            ->assertStatus(422)->assertJsonValidationErrors(['employment.work_place']);
    }

    public function test_ra4_require_attendance_is_saved_kept_and_validated(): void
    {
        // ไม่ส่งมา = ต้องลงเวลา (ค่าเริ่มต้น)
        $id = $this->as('hr')->postJson('/api/v1/employees', $this->payload())->assertCreated()->json('data.id');
        $this->assertTrue(EmployeeOrg::where('employee_id', $id)->value('require_attendance'));
        $this->as('hr')->getJson("/api/v1/employees/{$id}")->assertOk()
            ->assertJsonPath('data.employment.require_attendance', true)
            ->assertJsonPath('data.employment.requires_attendance', true);

        // ยกเว้นการลงเวลา
        $id = $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['employment' => ['require_attendance' => false]]))
            ->assertCreated()->json('data.id');
        $this->as('hr')->getJson("/api/v1/employees/{$id}")->assertOk()
            ->assertJsonPath('data.employment.require_attendance', false)
            ->assertJsonPath('data.employment.requires_attendance', false);

        // แก้ไขโดยไม่ส่งค่า = คงค่าเดิม
        $edit = $this->payload();
        unset($edit['employment']['role_code']); // role แก้ที่หน้าบัญชีผู้ใช้ ห้ามส่งตอนแก้ไขพนักงาน
        $this->as('hr')->putJson("/api/v1/employees/{$id}", $edit)->assertOk();
        $this->assertFalse(EmployeeOrg::where('employee_id', $id)->value('require_attendance'));

        // Work From Home ไม่ต้องลงเวลาเสมอ แม้ตั้งค่าไว้ว่าต้องลงเวลา
        $id = $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['employment' => ['work_place' => 'wfh', 'require_attendance' => true]]))
            ->assertCreated()->json('data.id');
        $this->as('hr')->getJson("/api/v1/employees/{$id}")->assertOk()
            ->assertJsonPath('data.employment.require_attendance', true)
            ->assertJsonPath('data.employment.requires_attendance', false);

        $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['employment' => ['require_attendance' => 'maybe']]))
            ->assertStatus(422)->assertJsonValidationErrors(['employment.require_attendance']);
    }

    public function test_profile_includes_gender_label_for_own_profile_page(): void
    {
        // Employee และ Lead เรียก /employees/options ไม่ได้ จึงส่งชื่อเพศมากับข้อมูลโปรไฟล์ของตนเอง
        $employee = $this->createEmployee(overrides: ['profile' => ['gender' => 'female']]);
        $this->as('hr')->getJson("/api/v1/employees/{$employee->id}")->assertOk()
            ->assertJsonPath('data.profile.gender', 'female')
            ->assertJsonPath('data.profile.gender_label', 'หญิง');
    }

    public function test_options_and_access_by_role(): void
    {
        $this->as('hr')->getJson('/api/v1/employees/options')->assertOk()
            ->assertJsonPath('data.employee_types.2', ['value' => 'probationary', 'label' => 'พนักงานทดลองงาน'])
            ->assertJsonCount(5, 'data.job_levels');

        $this->as('emp')->getJson('/api/v1/employees')->assertForbidden();
        foreach (['lead', 'emp'] as $key) {
            $this->as($key)->getJson('/api/v1/employees/options')->assertForbidden();
            $this->as($key)->postJson('/api/v1/employees', $this->payload())->assertForbidden();
        }
        $this->assertSame(0, OfficeLocation::whereHas('employeeOrgs.employee.profile')->count());
    }

    public function test_holiday_calendar_must_belong_to_the_same_company(): void
    {
        $own = HolidayCalendar::create(['company_id' => $this->companyA->id, 'name' => 'ปฏิทินสำนักงาน', 'year' => 2027, 'status' => 'active']);
        $other = HolidayCalendar::create(['company_id' => $this->companyB->id, 'name' => 'ปฏิทินสำนักงาน', 'year' => 2027, 'status' => 'active']);

        $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['employment' => ['calendar_id' => $other->id]]))
            ->assertStatus(422)->assertJsonValidationErrors(['employment.calendar_id']);
        $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['employment' => ['calendar_id' => $own->id]]))
            ->assertCreated()->assertJsonPath('data.employment.calendar_name', 'ปฏิทินสำนักงาน 2027');
    }
}
