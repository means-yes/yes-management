<?php

namespace Tests\Feature\Employees;

use App\Models\AuditLog;
use App\Models\Employee;
use App\Models\EmploymentPeriod;
use App\Notifications\AccountSetupNotification;
use App\Support\Employees\Tenure;
use Illuminate\Support\Facades\Notification;

/** Feature 3 · รายชื่อ ดู แก้ ลาออก และรับกลับเข้าทำงาน (test-plan E3, E4, E12, E13, E14, R2, R4, R11) */
class EmployeeManageTest extends EmployeeTestCase
{
    public function test_list_is_scoped_by_company_filtered_and_searchable(): void
    {
        $somchai = $this->createEmployee('hr', null, ['profile' => ['first_name_th' => 'สมชาย'], 'employment' => ['employee_type' => 'permanent']]);
        $this->createEmployee('hr');
        $this->createEmployee('hrB', $this->companyB);

        $this->as('hr')->getJson('/api/v1/employees?per_page=100')->assertOk()
            ->assertJsonPath('meta.total', 2 + 5); // พนักงานใหม่ 2 คน + บัญชีเดิม 5 บัญชีของบริษัท A
        $this->as('hr')->getJson('/api/v1/employees?status=probation')->assertJsonPath('meta.total', 1);
        $this->as('hr')->getJson('/api/v1/employees?q=สมชาย')->assertJsonPath('meta.total', 1)
            ->assertJsonPath('data.0.employee_code', $somchai->employee_code);
        $this->as('hr')->getJson("/api/v1/employees?company_id={$this->companyB->id}")->assertJsonPath('meta.total', 0);
        $this->as('sa')->getJson('/api/v1/employees?per_page=100')->assertJsonPath('meta.total', 3 + 7);
    }

    /** EO1 รายชื่อพนักงานเรียงตาม role ของบัญชีสูงไปต่ำ คนไม่มีบัญชีอยู่ท้าย แล้วตามรหัสพนักงาน */
    public function test_eo1_list_is_ordered_by_account_role_then_employee_code(): void
    {
        $lead = $this->createEmployee('hr', null, ['employment' => ['role_code' => 'LEAD']]);
        $noAccount = $this->createEmployee('hr', null, ['contact' => ['email' => null]]);
        $this->assertNull($noAccount->user, 'พนักงานที่ไม่กรอกอีเมลยังไม่มีบัญชี');

        $codes = collect($this->as('hr')->getJson('/api/v1/employees?per_page=100')->assertOk()->json('data'))
            ->pluck('employee_code')->all();

        $code = fn (string $key) => $this->users[$key]->employee->employee_code;
        $leads = collect([$code('lead'), $lead->employee_code])->sort()->values()->all();
        $this->assertSame(
            [$code('sa'), $code('admin'), $code('hr'), ...$leads, $code('emp'), $noAccount->employee_code],
            $codes,
        );
    }

    public function test_r2_other_company_is_not_found_and_r4_employee_sees_only_own_profile(): void
    {
        $other = $this->createEmployee('hrB', $this->companyB);

        $this->as('hr')->getJson("/api/v1/employees/{$other->id}")->assertNotFound();
        $this->as('hr')->putJson("/api/v1/employees/{$other->id}", ['profile' => $this->payload()['profile']])->assertNotFound();
        $this->as('emp')->getJson("/api/v1/employees/{$other->id}")->assertForbidden();

        $this->as('emp')->getJson('/api/v1/employees/me')->assertOk()
            ->assertJsonPath('data.employee_code', $this->users['emp']->employee->employee_code)
            ->assertJsonPath('data.account.email', 'emp@example.com');
    }

    public function test_update_one_page_keeps_sensitive_numbers_and_audits_without_them(): void
    {
        $employee = $this->createEmployee();
        $profile = $this->payload()['profile'];
        unset($profile['national_id']);
        $profile['first_name_th'] = 'แก้ชื่อ';

        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", ['profile' => $profile])->assertOk()
            ->assertJsonPath('data.profile.first_name_th', 'แก้ชื่อ')
            ->assertJsonPath('data.profile.national_id_masked', '•••••••••1000');
        $this->assertSame('1000000001000', $employee->fresh()->profile->national_id);

        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", ['profile' => ['national_id' => '1999999999999'] + $profile])->assertOk();
        $log = AuditLog::where('target_table', 'EMPLOYEE')->where('action', 'update')->latest('id')->first();
        $this->assertSame('(มีการเปลี่ยนแปลง)', $log->new_values['profile.national_id']);
        $this->assertStringNotContainsString('1999999999999', json_encode([$log->old_values, $log->new_values]));

        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", [])->assertStatus(422);
    }

    public function test_e4_company_cannot_change_through_update(): void
    {
        $employee = $this->createEmployee('sa');

        $this->as('sa')->putJson("/api/v1/employees/{$employee->id}", ['employment' => $this->payload($this->companyB)['employment']])
            ->assertStatus(422)->assertJsonValidationErrors(['employment.company_id']);
    }

    /** E12 แก้ข้อมูลพนักงานแล้วเวลาเข้า-ออกงานล็อกตามเวลาของบริษัท ค่าที่ส่งมาไม่ถูกใช้ และอ่านค่าใหม่ตอนบันทึก */
    public function test_e12_update_locks_work_times_to_company_settings(): void
    {
        $employee = $this->createEmployee();
        $employment = $this->payload()['employment'];
        unset($employment['role_code']);
        $employment['work_in_time'] = '08:45';
        $employment['work_out_time'] = '17:00';

        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", ['employment' => $employment])->assertOk()
            ->assertJsonPath('data.employment.work_in_time', '09:30')
            ->assertJsonPath('data.employment.work_out_time', '18:30');

        // ค่าเกินช่วงที่อนุญาตก็ไม่ error เพราะไม่ถูกใช้ · บริษัทเปลี่ยนเวลาแล้วบันทึกครั้งถัดไปได้เวลาใหม่
        $this->configure($this->companyA, ['work_start' => '09:00:00', 'work_end' => '18:00:00']);
        $employment['work_in_time'] = '07:00';
        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", ['employment' => $employment])->assertOk()
            ->assertJsonPath('data.employment.work_in_time', '09:00')
            ->assertJsonPath('data.employment.work_out_time', '18:00');
    }

    /** E13 แก้สัญชาติไทย ↔ ต่างชาติได้ พร้อมระบุสัญชาติ (ไม่เกิน 100 ตัวอักษร) และเปลี่ยนกลับเป็นไทยแล้วล้างค่า */
    public function test_e13_nationality_type_and_detail_are_editable(): void
    {
        $employee = $this->createEmployee();
        $profile = $this->payload()['profile'];
        unset($profile['national_id']);
        $foreign = ['nationality_type' => 'foreign', 'nationality' => 'เมียนมา', 'passport_no' => 'MM1234567'] + $profile;

        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", ['profile' => $foreign])->assertOk()
            ->assertJsonPath('data.profile.nationality_type', 'foreign')
            ->assertJsonPath('data.profile.nationality', 'เมียนมา');
        $this->assertNull($employee->fresh()->profile->national_id, 'เปลี่ยนเป็นต่างชาติแล้วเลขบัตรประชาชนเดิมถูกล้าง');

        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", ['profile' => ['nationality' => str_repeat('ก', 101)] + $foreign])
            ->assertStatus(422)->assertJsonValidationErrors(['profile.nationality']);

        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", ['profile' => ['nationality_type' => 'thai', 'nationality' => 'เมียนมา'] + $profile])
            ->assertOk()->assertJsonPath('data.profile.nationality_type', 'thai')
            ->assertJsonPath('data.profile.nationality', null);
        $this->assertNull($employee->fresh()->profile->passport_no, 'เปลี่ยนกลับเป็นไทยแล้วเลขหนังสือเดินทางถูกล้าง');
    }

    /** E14 ชาวต่างชาติที่ไม่มีชื่อไทยแสดงคำนำหน้า + ชื่ออังกฤษ ไม่แสดงแค่ "Mr." · คนไทยแสดงคำนำหน้าติดชื่อไทยเหมือนเดิม */
    public function test_e14_display_name_falls_back_to_english_name(): void
    {
        $foreign = $this->createEmployee('hr', null, ['profile' => [
            'nationality_type' => 'foreign', 'title_prefix' => 'Mr.', 'first_name_th' => null, 'last_name_th' => null,
            'first_name_en' => 'Bukkhon', 'last_name_en' => 'Example', 'national_id' => null, 'passport_no' => 'AB1234567',
        ]]);
        $thai = $this->createEmployee('hr', null, ['profile' => ['first_name_th' => 'สมชาย', 'last_name_th' => 'ใจดี']]);

        $this->as('hr')->getJson("/api/v1/employees/{$foreign->id}")->assertOk()
            ->assertJsonPath('data.profile.full_name_th', 'Mr. Bukkhon Example');
        $this->as('hr')->getJson('/api/v1/employees?q=Bukkhon')->assertOk()
            ->assertJsonPath('data.0.full_name_th', 'Mr. Bukkhon Example');
        $this->assertSame('นายสมชาย ใจดี', $thai->profile->fullNameTh());

        $foreign->profile->update(['first_name_en' => null, 'last_name_en' => null]);
        $this->assertSame('', $foreign->profile->fresh()->fullNameTh(), 'ไม่มีชื่อทั้งสองภาษาไม่คืนคำนำหน้าลำพัง');
    }

    public function test_company_email_changes_only_before_password_setup(): void
    {
        $employee = $this->createEmployee();
        $page2 = collect($this->payload())->only(['contact', 'addresses', 'emergency_contacts'])->all();
        $page2['contact']['email'] = 'fixed@example.com';

        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", $page2)->assertOk()->assertJsonPath('data.account.email', 'fixed@example.com');
        Notification::assertSentTo($employee->user()->first(), AccountSetupNotification::class);

        $employee->user->forceFill(['password' => 'Secret123', 'email_verified_at' => now()])->save();
        $page2['contact']['email'] = 'again@example.com';
        $this->as('hr')->putJson("/api/v1/employees/{$employee->id}", $page2)
            ->assertStatus(422)->assertJsonValidationErrors(['contact.email']);
    }

    public function test_hr_cannot_manage_admin_level_employees(): void
    {
        $admin = $this->users['admin']->employee;

        $this->as('hr')->getJson("/api/v1/employees/{$admin->id}")->assertOk();
        $this->as('hr')->postJson("/api/v1/employees/{$admin->id}/resign", ['end_date' => '2027-02-01', 'end_reason' => 'resigned'])
            ->assertForbidden();
    }

    public function test_r11_resignation_closes_period_and_account(): void
    {
        $employee = $this->createEmployee();
        $employee->user->forceFill(['password' => 'Secret123', 'email_verified_at' => now()])->save();

        $this->as('hr')->postJson("/api/v1/employees/{$employee->id}/resign", ['end_date' => '2026-12-31', 'end_reason' => 'resigned'])
            ->assertStatus(422)->assertJsonValidationErrors(['end_date']);
        // ยื่น → CEO อนุมัติ → พ้นวันที่มีผล (ขั้นตอนอนุมัติทดสอบใน ResignationRequestTest RS1–RS6)
        $this->resignNow($employee, '2027-03-31');
        $this->as('hr')->getJson("/api/v1/employees/{$employee->id}")
            ->assertOk()
            ->assertJsonPath('data.status', 'resigned')
            ->assertJsonPath('data.account.status', 'inactive')
            ->assertJsonPath('data.periods.0.end_reason_label', 'ลาออก');

        $this->as('hr')->postJson("/api/v1/employees/{$employee->id}/resign", ['end_date' => '2027-03-31', 'end_reason' => 'resigned'])
            ->assertStatus(409)->assertJsonPath('code', 'EMPLOYEE_ALREADY_RESIGNED');
        $this->as('hr')->getJson('/api/v1/employees?q='.$employee->employee_code)->assertJsonPath('meta.total', 0);
        $this->as('hr')->getJson('/api/v1/employees?status=resigned')->assertJsonPath('meta.total', 1);

        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $this->postJson('/api/v1/auth/login', ['email' => $employee->user->email, 'password' => 'Secret123'])->assertStatus(403);
    }

    public function test_e3_rehire_keeps_code_and_previous_period(): void
    {
        $employee = $this->createEmployee('sa');
        $code = $employee->employee_code;
        $this->as('sa')->postJson("/api/v1/employees/{$employee->id}/rehire", ['employment' => $this->payload()['employment']])
            ->assertStatus(409)->assertJsonPath('code', 'EMPLOYEE_NOT_RESIGNED');
        $this->resignNow($employee, '2027-06-30', 'sa');

        $employment = $this->payload($this->companyB)['employment'];
        $this->as('sa')->postJson("/api/v1/employees/{$employee->id}/rehire", ['employment' => ['start_date' => '2027-06-30'] + $employment])
            ->assertStatus(422)->assertJsonValidationErrors(['employment.start_date']);
        $this->as('sa')->postJson("/api/v1/employees/{$employee->id}/rehire", ['employment' => ['start_date' => '2028-01-03'] + $employment])
            ->assertOk()
            ->assertJsonPath('data.employee_code', $code)
            ->assertJsonPath('data.status', 'active')
            ->assertJsonPath('data.account.status', 'pending')
            ->assertJsonPath('data.employment.company_id', $this->companyB->id)
            ->assertJsonCount(2, 'data.periods');

        $periods = EmploymentPeriod::where('employee_id', $employee->id)->orderBy('start_date')->get();
        $this->assertSame(['2027-01-04', '2027-06-30', 'resigned'], [$periods[0]->start_date->format('Y-m-d'), $periods[0]->end_date->format('Y-m-d'), $periods[0]->end_reason]);
        $this->assertNull($periods[1]->end_date);
        $this->assertSame(1, Employee::where('employee_code', $code)->count());
    }

    /** TN1 อายุงานนับปี เดือน วันเต็มจากวันเริ่มงาน */
    public function test_tn1_tenure_counts_full_years_months_and_days(): void
    {
        $cases = [
            ['2027-03-10', '2027-03-10', [0, 0, 0]],
            ['2026-03-10', '2027-03-09', [0, 11, 27]],
            ['2026-03-10', '2027-03-10', [1, 0, 0]],
            ['2021-01-04', '2027-03-10', [6, 2, 6]],
            // สิ้นเดือน: 31 ม.ค. ครบ 1 เดือนวันที่ 28 ก.พ. · 29 ก.พ. ครบ 1 ปีวันที่ 28 ก.พ.
            ['2027-01-31', '2027-02-28', [0, 1, 0]],
            ['2024-02-29', '2025-02-28', [1, 0, 0]],
        ];
        foreach ($cases as [$start, $until, $expected]) {
            $this->assertSame($expected, array_values(Tenure::between($start, $until)), "{$start} ถึง {$until}");
        }
        $this->assertNull(Tenure::between('2027-03-11', '2027-03-10'));
    }

    /** TN2 ส่งเฉพาะพนักงานประจำ · ลาออกแล้วหยุดนับ · กลับมาร่วมงานนับจากรอบใหม่ */
    public function test_tn2_tenure_is_for_permanent_employees_and_follows_employment_period(): void
    {
        // วันเริ่มงานใน payload = 4 ม.ค. 2027
        $employee = $this->createEmployee('sa');
        $tenure = fn () => $this->as('sa')->getJson("/api/v1/employees/{$employee->id}")->assertOk()->json('data.employment.tenure');
        $this->travelTo('2027-03-10 00:00:01');
        foreach (['probationary', 'contract', 'part_time', 'intern'] as $type) {
            $employee->employment()->update(['employee_type' => $type]);
            $this->assertNull($tenure(), $type);
        }
        $employee->employment()->update(['employee_type' => 'permanent']);
        $this->assertSame(['years' => 0, 'months' => 2, 'days' => 6], $tenure());

        $this->resignNow($employee->fresh(), '2027-06-30', 'sa');
        $this->travelTo('2027-12-01 10:00:00');
        $this->assertSame(['years' => 0, 'months' => 5, 'days' => 26], $tenure());

        $employment = ['start_date' => '2028-01-03', 'employee_type' => 'permanent'] + $this->payload()['employment'];
        $this->as('sa')->postJson("/api/v1/employees/{$employee->id}/rehire", ['employment' => $employment])->assertOk();
        $this->travelTo('2028-02-05 10:00:00');
        $this->assertSame(['years' => 0, 'months' => 1, 'days' => 2], $tenure());
    }

    public function test_cannot_resign_self(): void
    {
        $sa = $this->users['sa']->employee;

        $this->as('sa')->postJson("/api/v1/employees/{$sa->id}/resign", ['end_date' => '2027-01-01', 'end_reason' => 'resigned'])
            ->assertForbidden()->assertJsonPath('code', 'CANNOT_RESIGN_SELF');
    }
}
