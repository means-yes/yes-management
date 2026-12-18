<?php

namespace Tests\Feature\Organization;

use App\Models\Asset;
use App\Models\AuditLog;
use App\Models\Company;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\HolidayCalendar;
use App\Models\Position;
use App\Models\SystemSetting;
use Illuminate\Support\Facades\DB;

/** Feature 2 · บริษัท / branch */
class CompanyTest extends OrganizationTestCase
{
    private function payload(array $override = []): array
    {
        return array_merge([
            'name' => 'บริษัท ใหม่ จำกัด',
            'branch' => 'สาขารัชดา',
            'address' => '1 ถนนตัวอย่าง กรุงเทพฯ',
            'phone' => '02-000-0000',
        ], $override);
    }

    public function test_super_admin_can_add_a_company_and_it_is_audited(): void
    {
        $response = $this->as('sa')->postJson('/api/v1/companies', $this->payload())
            ->assertCreated()
            ->assertJsonPath('data.label', 'บริษัท ใหม่ จำกัด — สาขารัชดา')
            ->assertJsonPath('data.employees_count', 0)
            ->assertJsonStructure(['message', 'data' => ['id', 'name', 'branch', 'address', 'phone']]);

        $this->assertDatabaseHas('audit_logs', [
            'action' => 'create', 'target_table' => 'COMPANY', 'target_id' => $response->json('data.id'),
            'user_id' => $this->users['sa']->id,
        ]);
    }

    public function test_required_fields_and_duplicate_branch_are_rejected(): void
    {
        $this->as('sa')->postJson('/api/v1/companies', [])
            ->assertStatus(422)->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonValidationErrors(['name', 'branch', 'address', 'phone']);

        // ชื่อบริษัทเดิมกับ branch ใหม่เพิ่มได้ แต่ branch ซ้ำไม่ได้
        $this->as('sa')->postJson('/api/v1/companies', $this->payload(['name' => $this->companyA->name, 'branch' => 'สาขาใหม่']))->assertCreated();
        $this->as('sa')->postJson('/api/v1/companies', $this->payload(['name' => $this->companyA->name, 'branch' => $this->companyA->branch]))
            ->assertStatus(422)->assertJsonValidationErrors(['branch']);
    }

    public function test_update_records_only_changed_values(): void
    {
        $this->as('sa')->putJson("/api/v1/companies/{$this->companyB->id}", $this->payload(['name' => $this->companyB->name, 'branch' => $this->companyB->branch, 'phone' => '02-999-9999']))
            ->assertOk()->assertJsonPath('data.phone', '02-999-9999');

        $log = AuditLog::where('target_table', 'COMPANY')->where('action', 'update')->sole();
        $this->assertSame('02-999-9999', $log->new_values['phone']);
        $this->assertSame($this->companyB->id, $log->company_id);
    }

    public function test_ce1_company_email_is_optional_and_can_be_added_and_edited(): void
    {
        // ไม่ส่งหรือส่งค่าว่าง = บันทึกได้ และเก็บเป็น NULL
        $this->as('sa')->postJson('/api/v1/companies', $this->payload())
            ->assertCreated()->assertJsonPath('data.email', null);
        $this->as('sa')->postJson('/api/v1/companies', $this->payload(['branch' => 'สาขาบางนา', 'email' => '']))
            ->assertCreated()->assertJsonPath('data.email', null);

        $created = $this->as('sa')->postJson('/api/v1/companies', $this->payload(['branch' => 'สาขาสีลม', 'email' => 'hr@company.example']))
            ->assertCreated()->assertJsonPath('data.email', 'hr@company.example');

        // แก้อีเมลบริษัทเดิมได้ และบันทึกค่าเก่า/ใหม่ใน AUDIT_LOG
        $this->as('sa')->putJson("/api/v1/companies/{$this->companyB->id}", $this->payload([
            'name' => $this->companyB->name, 'branch' => $this->companyB->branch, 'email' => 'contact@b.example',
        ]))->assertOk()->assertJsonPath('data.email', 'contact@b.example');
        $this->assertDatabaseHas('companies', ['id' => $this->companyB->id, 'email' => 'contact@b.example']);
        $log = AuditLog::where('target_table', 'COMPANY')->where('action', 'update')->sole();
        $this->assertSame('contact@b.example', $log->new_values['email']);

        $this->as('sa')->getJson('/api/v1/companies/'.$created->json('data.id'))
            ->assertOk()->assertJsonPath('data.email', 'hr@company.example');
    }

    public function test_ce2_invalid_company_email_is_rejected(): void
    {
        $this->as('sa')->postJson('/api/v1/companies', $this->payload(['email' => 'not-an-email']))
            ->assertStatus(422)->assertJsonValidationErrors(['email'])
            ->assertJsonPath('errors.email.0', 'รูปแบบอีเมลบริษัทไม่ถูกต้อง');
        $this->assertDatabaseMissing('companies', ['branch' => 'สาขารัชดา']);
    }

    public function test_company_with_employees_or_org_data_cannot_be_deleted(): void
    {
        $this->as('sa')->deleteJson("/api/v1/companies/{$this->companyA->id}")
            ->assertStatus(409)->assertJsonPath('code', 'COMPANY_IN_USE');

        $empty = Company::factory()->create();
        Position::factory()->create(['company_id' => $empty->id]);
        $this->as('sa')->deleteJson("/api/v1/companies/{$empty->id}")->assertStatus(409)->assertJsonPath('code', 'COMPANY_IN_USE');

        $unused = Company::factory()->create();
        $this->as('sa')->deleteJson("/api/v1/companies/{$unused->id}")->assertOk();
        $this->assertModelMissing($unused);
        $this->assertDatabaseHas('audit_logs', ['action' => 'delete', 'target_table' => 'COMPANY', 'target_id' => $unused->id]);
    }

    public function test_cd1_company_without_org_data_is_deleted_with_its_holiday_calendars_and_settings(): void
    {
        // บั๊ก 17 ธ.ค. 2569: บริษัทที่มีปฏิทินวันหยุดลบไม่ได้ เพราะ FK ของ holiday_calendars ไม่ cascade (error 500)
        $company = Company::factory()->create();
        $calendar = HolidayCalendar::create(['company_id' => $company->id, 'name' => 'ปฏิทินสำนักงาน', 'year' => 2027, 'status' => 'active']);
        DB::table('holidays')->insert(['calendar_id' => $calendar->id, 'holiday_date' => '2027-01-01', 'name' => 'วันขึ้นปีใหม่',
            'type' => 'public', 'source' => 'manual', 'created_at' => now(), 'updated_at' => now()]);
        SystemSetting::create(['company_id' => $company->id,
            'work_start' => '09:30:00', 'work_end' => '18:30:00', 'late_threshold' => '09:40:00', 'late_count_limit' => 3,
            'reminder_minutes' => 10, 'checkin_open_time' => '08:30:00', 'half_day_split' => '12:30:00', 'approval_deadline_days' => 3,
            'pre_probation_days' => 15, 'pre_probation_alert_days' => 5, 'probation_days' => 119, 'probation_alert_days' => 20,
            'leave_hours_per_day' => 8, 'upcoming_alert_days' => 7]);

        $this->as('sa')->deleteJson("/api/v1/companies/{$company->id}")->assertOk();

        $this->assertModelMissing($company);
        $this->assertDatabaseMissing('holiday_calendars', ['company_id' => $company->id]);
        $this->assertDatabaseMissing('holidays', ['calendar_id' => $calendar->id]);
        $this->assertDatabaseMissing('system_settings', ['company_id' => $company->id]);
    }

    public function test_cd2_history_assets_and_used_calendars_block_delete_with_409_instead_of_500(): void
    {
        // ประวัติการจ้างของอดีตพนักงาน
        $withHistory = Company::factory()->create();
        EmploymentPeriod::create(['employee_id' => $this->employeeId('emp'), 'company_id' => $withHistory->id,
            'start_date' => '2025-01-01', 'end_date' => '2025-12-31', 'end_reason' => 'resigned']);
        $this->as('sa')->deleteJson("/api/v1/companies/{$withHistory->id}")
            ->assertStatus(409)->assertJsonPath('message', fn ($m) => str_contains($m, 'ประวัติการจ้าง'));

        // ทรัพย์สินของบริษัท
        $withAsset = Company::factory()->create();
        Asset::create(['company_id' => $withAsset->id, 'asset_code' => 'CD-1', 'name' => 'โน้ตบุ๊ก', 'type' => 'laptop',
            'condition' => 'ดี', 'status' => Asset::AVAILABLE]);
        $this->as('sa')->deleteJson("/api/v1/companies/{$withAsset->id}")
            ->assertStatus(409)->assertJsonPath('message', fn ($m) => str_contains($m, 'ทรัพย์สิน'));

        // ปฏิทินที่ยังมีพนักงานใช้
        $withCalendar = Company::factory()->create();
        $calendar = HolidayCalendar::create(['company_id' => $withCalendar->id, 'name' => 'ปฏิทิน', 'year' => 2027, 'status' => 'active']);
        Employment::create(['employee_id' => $this->employeeId('emp'), 'calendar_id' => $calendar->id, 'employee_type' => 'permanent',
            'employment_type' => 'monthly', 'manpower_type' => 'new', 'work_in_time' => '09:30:00', 'work_out_time' => '18:30:00']);
        $this->as('sa')->deleteJson("/api/v1/companies/{$withCalendar->id}")
            ->assertStatus(409)->assertJsonPath('message', fn ($m) => str_contains($m, 'ปฏิทินวันหยุด'));

        foreach ([$withHistory, $withAsset, $withCalendar] as $company) {
            $this->assertModelExists($company);
        }
    }

    public function test_list_shows_employee_count(): void
    {
        $this->as('sa')->getJson('/api/v1/companies')
            ->assertOk()
            ->assertJsonPath('data.0.id', $this->companyA->id)
            ->assertJsonPath('data.0.employees_count', 5)
            ->assertJsonPath('data.1.employees_count', 2);
    }
}
