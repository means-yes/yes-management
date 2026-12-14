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

/** Feature 3 · เพิ่มพนักงานผ่านฟอร์ม 3 หน้า (test-plan E1, E2, E7, E8) */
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

    public function test_e7_foreigner_requires_passport_and_e8_thai_requires_national_id(): void
    {
        $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['profile' => ['nationality_type' => 'foreign', 'national_id' => null]]))
            ->assertStatus(422)->assertJsonValidationErrors(['profile.passport_no']);
        $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['profile' => ['national_id' => null]]))
            ->assertStatus(422)->assertJsonValidationErrors(['profile.national_id']);
        $this->as('hr')->postJson('/api/v1/employees', $this->payload(null, ['profile' => ['national_id' => '12345']]))
            ->assertStatus(422)->assertJsonValidationErrors(['profile.national_id']);

        // ชาวต่างชาติไม่เก็บเลขบัตรประชาชน แม้ส่งมา
        $foreigner = $this->createEmployee('hr', null, ['profile' => ['nationality_type' => 'foreign', 'title_prefix' => 'Mr.', 'passport_no' => 'aa 1234567']]);
        $this->assertNull($foreigner->profile->national_id);
        $this->assertSame('AA1234567', $foreigner->profile->passport_no);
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
        $this->as('hr')->postJson('/api/v1/employees/validate-step', ['step' => 2, 'contact' => ['email' => 'bad']])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['contact.email', 'contact.personal_email', 'addresses', 'emergency_contacts'])
            ->assertJsonMissingValidationErrors(['profile', 'employment']);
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
