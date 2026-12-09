<?php

namespace Database\Seeders;

use App\Models\Company;
use App\Models\EmergencyContact;
use App\Models\Employee;
use App\Models\EmployeeAddress;
use App\Models\EmployeeContact;
use App\Models\EmployeeOrg;
use App\Models\EmployeeProfile;
use App\Models\Employment;
use App\Models\EmploymentPeriod;
use App\Models\OfficeLocation;
use App\Models\Position;
use App\Models\Role;
use App\Models\SystemSetting;
use App\Models\User;
use App\Support\Employees\SensitiveNumber;
use App\Support\Probation\ProbationManager;
use Illuminate\Database\Seeder;

/**
 * ข้อมูลพนักงานสมมติ (Feature 3) สำหรับบัญชีจาก DevAccountSeeder และพนักงานต่างชาติทดลองงาน 1 คน (test-plan หัวข้อ seed ขั้นต่ำ)
 * ห้ามใช้ข้อมูลจริง: ชื่อสมมติ เลขบัตรขึ้นต้น 19999 ไม่ผ่าน checksum · รันซ้ำได้โดยไม่สร้างข้อมูลซ้ำ
 */
class EmployeeSeeder extends Seeder
{
    public function run(): void
    {
        if (! Employee::where('employee_code', 'YES901')->exists()) {
            $this->command?->warn('ข้ามข้อมูลพนักงานสมมติ: ยังไม่มีบัญชีจาก DevAccountSeeder');

            return;
        }

        $this->addForeignTrainee();

        // [รหัส, ชื่อ, นามสกุล, ชื่ออังกฤษ, นามสกุลอังกฤษ, คำนำหน้า, เพศ, ระดับ, ประเภทพนักงาน]
        $people = [
            ['YES901', 'ประธาน', 'ตัวอย่าง', 'Prathan', 'Example', 'นาย', 'male', 'ceo', 'permanent'],
            ['YES902', 'ผู้อำนวย', 'ตัวอย่าง', 'Phuamnuay', 'Example', 'นาง', 'female', 'director', 'permanent'],
            ['YES903', 'บุคคล', 'ตัวอย่าง', 'Bukkhon', 'Example', 'นางสาว', 'female', 'manager', 'permanent'],
            ['YES904', 'หัวหน้า', 'ตัวอย่าง', 'Huana', 'Example', 'นาย', 'male', 'team_lead', 'permanent'],
            ['YES905', 'พนักงาน', 'ตัวอย่าง', 'Phanakngan', 'Example', 'นาย', 'male', 'staff', 'probationary'],
            ['YES906', 'รอตั้ง', 'รหัสผ่าน', 'Rotang', 'Example', 'นางสาว', 'female', 'staff', 'probationary'],
            ['YES911', 'บุคคลสอง', 'ตัวอย่าง', 'Bukkhonsong', 'Example', 'นางสาว', 'female', 'manager', 'permanent'],
            ['YES912', 'พนักงานสอง', 'ตัวอย่าง', 'Phanakngansong', 'Example', 'นาย', 'male', 'staff', 'permanent'],
        ];
        $ceo = Employee::where('employee_code', 'YES901')->value('id');

        foreach ($people as [$code, $first, $last, $firstEn, $lastEn, $prefix, $gender, $level, $type]) {
            $employee = Employee::where('employee_code', $code)->first();
            if ($employee === null || ! $this->companyHasRules($employee)) {
                continue;
            }
            $nationalId = '19999'.str_pad(substr($code, 3), 8, '0', STR_PAD_LEFT);
            EmployeeProfile::updateOrCreate(['employee_id' => $employee->id], [
                'nationality_type' => EmployeeProfile::THAI, 'title_prefix' => $prefix,
                'first_name_th' => $first, 'last_name_th' => $last, 'first_name_en' => $firstEn, 'last_name_en' => $lastEn,
                'birth_date' => '1995-01-15', 'gender' => $gender,
                'national_id' => $nationalId, 'national_id_hash' => SensitiveNumber::nationalIdHash($nationalId),
            ]);
            $this->fillCommon($employee, $level, $type, $code === 'YES901' ? null : $ceo);
        }
    }

    /** พนักงานต่างชาติระหว่างทดลองงาน บัญชียังไม่ตั้งรหัสผ่าน (ใช้ทดสอบการส่งลิงก์ตั้งรหัสซ้ำ) */
    private function addForeignTrainee(): void
    {
        $company = Company::query()->orderBy('id')->first();
        $employee = Employee::firstOrCreate(['employee_code' => 'YES907'], ['status' => Employee::STATUS_ACTIVE]);
        EmployeeOrg::firstOrCreate(['employee_id' => $employee->id], ['company_id' => $company->id]);
        if (! $this->companyHasRules($employee)) {
            return;
        }
        User::firstOrCreate(['email' => 'foreign@example.com'], [
            'employee_id' => $employee->id,
            'role_id' => Role::where('code', Role::EMPLOYEE)->value('id'),
            'is_active' => true,
        ]);
        EmployeeProfile::updateOrCreate(['employee_id' => $employee->id], [
            'nationality_type' => EmployeeProfile::FOREIGN, 'title_prefix' => 'Mr.',
            'first_name_th' => 'จอห์น', 'last_name_th' => 'ตัวอย่าง', 'first_name_en' => 'John', 'last_name_en' => 'Example',
            'birth_date' => '1996-03-20', 'gender' => 'male', 'passport_no' => 'XX0000907',
        ]);
        $this->fillCommon($employee, 'staff', 'probationary', Employee::where('employee_code', 'YES904')->value('id'));
    }

    /**
     * เวลางานรายคนต้องมาจากกติกาของบริษัท จึงข้ามพนักงานของบริษัทที่ยังไม่ตั้งกติกา แทนการใส่ค่าตายตัว
     * (เช่นบริษัทที่ Super admin ยังไม่ได้ตั้งค่าในหน้าตั้งค่าระบบ) ตั้งค่าแล้วรัน seeder นี้ซ้ำได้
     */
    private function companyHasRules(Employee $employee): bool
    {
        $company = $employee->org()->value('company_id');
        if ($company !== null && SystemSetting::forCompany($company) !== null) {
            return true;
        }
        $this->command?->warn("ข้าม {$employee->employee_code}: บริษัทยังไม่ได้ตั้งกติกาทั้งบริษัท");

        return false;
    }

    private function fillCommon(Employee $employee, string $level, string $type, ?int $supervisorId): void
    {
        $org = $employee->org()->firstOrFail();
        $setting = SystemSetting::forCompany($org->company_id);
        $startDate = '2026-11-02';

        $org->update([
            'position_id' => $org->position_id ?? Position::where('company_id', $org->company_id)->orderBy('id')->value('id'),
            'location_id' => $org->location_id ?? OfficeLocation::where('company_id', $org->company_id)->orderBy('id')->value('id'),
            'job_level' => $level,
            'start_date' => $org->start_date ?? $startDate,
        ]);
        EmployeeContact::updateOrCreate(['employee_id' => $employee->id], [
            'personal_email' => strtolower($employee->employee_code).'@example.net',
            'personal_phone' => '080-000-0'.substr($employee->employee_code, 3),
        ]);
        EmployeeAddress::updateOrCreate(['employee_id' => $employee->id, 'address_type' => EmployeeAddress::CURRENT], [
            'country' => 'Thailand', 'address_line' => '1 ถนนตัวอย่าง', 'subdistrict' => 'แขวงตัวอย่าง',
            'district' => 'เขตตัวอย่าง', 'province' => 'กรุงเทพมหานคร', 'postal_code' => '10110',
        ]);
        EmergencyContact::firstOrCreate(['employee_id' => $employee->id], [
            'first_name' => 'ผู้ติดต่อ', 'last_name' => 'สมมติ', 'relationship' => 'มารดา', 'phone' => '089-000-0000',
        ]);
        // เวลาเข้าออกงานรายคนเริ่มจากเวลางานของบริษัทใน SYSTEM_SETTING ไม่ใส่ค่าตายตัว
        Employment::updateOrCreate(['employee_id' => $employee->id], [
            'supervisor_id' => $supervisorId === $employee->id ? null : $supervisorId,
            'employee_type' => $type, 'employment_type' => 'monthly', 'manpower_type' => 'new',
            'work_in_time' => $setting->work_start,
            'work_out_time' => $setting->work_end,
        ]);
        $period = EmploymentPeriod::firstOrCreate(
            ['employee_id' => $employee->id, 'end_date' => null],
            ['company_id' => $org->company_id, 'start_date' => $org->fresh()->start_date],
        );
        // Feature 8: พนักงานทดลองงานคนไทยและต่างชาติ (test-plan หัวข้อ seed ขั้นต่ำ) · รันซ้ำไม่สร้างแถวซ้ำ
        ProbationManager::startFor($employee, $period, null);
    }
}
