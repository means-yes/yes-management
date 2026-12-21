<?php

namespace Tests\Feature\Employees;

use App\Models\Company;
use App\Models\Employee;
use App\Models\OfficeLocation;
use App\Models\Position;
use App\Models\ResignationRequest;
use App\Models\SystemSetting;
use App\Models\Team;
use App\Support\Employees\ResignationService;
use Illuminate\Support\Facades\Notification;
use Tests\Feature\Organization\OrganizationTestCase;

/** ฐานของเทสต์ Feature 3: ทั้ง 2 บริษัทมีกติกา ตำแหน่ง ทีม และจุด check in พร้อมใช้ */
abstract class EmployeeTestCase extends OrganizationTestCase
{
    /** @var array<int, array{position: int, team: int, location: int}> */
    protected array $org = [];

    private int $sequence = 0;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();

        foreach ([$this->companyA, $this->companyB] as $company) {
            $this->configure($company);
            $this->org[$company->id] = [
                'position' => Position::factory()->create(['company_id' => $company->id])->id,
                'team' => Team::factory()->create(['company_id' => $company->id])->id,
                'location' => OfficeLocation::factory()->create(['company_id' => $company->id])->id,
            ];
        }
    }

    protected function configure(Company $company, array $overrides = []): void
    {
        SystemSetting::updateOrCreate(['company_id' => $company->id], array_merge([
            'work_start' => '09:30:00', 'work_end' => '18:30:00', 'late_threshold' => '09:40:00', 'late_count_limit' => 3,
            'reminder_minutes' => 10, 'checkin_open_time' => '08:30:00', 'half_day_split' => '12:30:00', 'approval_deadline_days' => 3,
            'pre_probation_days' => 15, 'pre_probation_alert_days' => 5, 'probation_days' => 119, 'probation_alert_days' => 20,
            'leave_hours_per_day' => 8, 'upcoming_alert_days' => 7, 'internship_days' => 120, 'internship_alert_days' => 20,
        ], $overrides));
    }

    /** body ของ POST /employees ครบ 3 หน้า (ข้อมูลสมมติ เลขบัตรไม่ผ่าน checksum ตาม test-plan) */
    protected function payload(?Company $company = null, array $overrides = []): array
    {
        $company ??= $this->companyA;
        $n = ++$this->sequence;
        $base = [
            'profile' => [
                'nationality_type' => 'thai', 'title_prefix' => 'นาย',
                'first_name_th' => "สมมติ{$n}", 'last_name_th' => 'ทดสอบ', 'first_name_en' => "Sommut{$n}", 'last_name_en' => 'Test',
                'nickname_th' => 'มุด', 'nickname_en' => null, 'birth_date' => '1998-05-12', 'gender' => 'male',
                'national_id' => sprintf('1-0000-%05d-00-0', $n), 'passport_no' => null,
            ],
            'contact' => [
                'email' => "new{$n}@example.com", 'work_phone' => null, 'personal_email' => "personal{$n}@example.net",
                'personal_phone' => '081-000-0000', 'line_id' => null,
            ],
            'addresses' => [
                'current' => ['country' => 'Thailand', 'address_line' => '1 ถนนตัวอย่าง', 'subdistrict' => 'แขวงตัวอย่าง',
                    'district' => 'เขตตัวอย่าง', 'province' => 'กรุงเทพมหานคร', 'postal_code' => '10110'],
                'registered' => null,
            ],
            'emergency_contacts' => [
                ['first_name' => 'ผู้ติดต่อ', 'last_name' => 'สมมติ', 'relationship' => 'มารดา', 'phone' => '089-000-0000'],
            ],
            'employment' => [
                'company_id' => $company->id, 'position_id' => $this->org[$company->id]['position'],
                'team_id' => $this->org[$company->id]['team'], 'location_id' => $this->org[$company->id]['location'],
                'job_level' => 'staff', 'start_date' => '2027-01-04', 'supervisor_id' => null,
                'employee_type' => 'probationary', 'employment_type' => 'monthly', 'manpower_type' => 'new',
                'contract_end_date' => null, 'license_no' => null, 'work_in_time' => '09:30', 'work_out_time' => '18:30',
                'role_code' => 'EMP',
            ],
        ];

        return array_replace_recursive($base, $overrides);
    }

    /**
     * บันทึกลาออกให้มีผลทันที (ยื่น → Super admin อนุมัติ → บันทึกลาออก) สำหรับเทสต์ที่ต้องการพนักงานที่ลาออกแล้วเป็นข้อมูลตั้งต้น
     * ขั้นตอนอนุมัติและเวลาที่มีผลทดสอบใน ResignationRequestTest (test-plan RS1–RS6)
     */
    protected function resignNow(Employee $employee, string $endDate, string $actor = 'hr', string $reason = 'resigned'): void
    {
        $id = $this->as($actor)->postJson("/api/v1/employees/{$employee->id}/resign", ['end_date' => $endDate, 'end_reason' => $reason])
            ->assertStatus(202)->json('meta.resignation_request.id');
        $this->as('sa')->postJson("/api/v1/approvals/resignations/{$id}/approve")->assertOk();
        ResignationService::complete(ResignationRequest::findOrFail($id));
    }

    protected function createEmployee(string $actor = 'hr', ?Company $company = null, array $overrides = []): Employee
    {
        $id = $this->as($actor)->postJson('/api/v1/employees', $this->payload($company, $overrides))->assertCreated()->json('data.id');

        return Employee::findOrFail($id);
    }
}
