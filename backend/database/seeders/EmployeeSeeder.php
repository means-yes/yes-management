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
 * และไม่เขียนทับข้อมูลที่แก้ไว้ระหว่างทดสอบ เพราะ dev.bat รัน seed ทุกครั้งที่เปิดระบบ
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
            EmployeeProfile::firstOrCreate(['employee_id' => $employee->id], [
                'nationality_type' => EmployeeProfile::THAI, 'title_prefix' => $prefix,
                'first_name_th' => $first, 'last_name_th' => $last, 'first_name_en' => $firstEn, 'last_name_en' => $lastEn,
                'birth_date' => '1995-01-15', 'gender' => $gender,
                'national_id' => $nationalId, 'national_id_hash' => SensitiveNumber::nationalIdHash($nationalId),
            ]);
            $this->fillCommon($employee, $level, $type, $code === 'YES901' ? null : $ceo);
        }

        $this->addProbationSamples();
    }

    /**
     * ข้อมูลสมมติสำหรับหน้าทดลองงาน (Feature 8) ครบทุกสถานะ · ไม่มีบัญชีผู้ใช้
     * วันเริ่มงานนับย้อนจากวันที่รัน seed เพื่อให้สถานะใกล้ครบ/เลยกำหนดถูกต้องทุกครั้งที่รัน
     * จำนวนวันทดลองงานอ่านจาก SYSTEM_SETTING ของแต่ละบริษัท ไม่ใส่ค่าตายตัว
     */
    private function addProbationSamples(): void
    {
        $companies = Company::query()->orderBy('id')->pluck('id')->all();
        $actor = User::whereHas('employee', fn ($q) => $q->where('employee_code', 'YES901'))->first();
        $lead = Employee::where('employee_code', 'YES904')->value('id');
        if ($actor === null || $companies === []) {
            return;
        }
        $first = $companies[0];
        $second = $companies[1] ?? $first;

        // [รหัส, บริษัท, ชื่อ, นามสกุล, คำนำหน้า, เพศ, สัญชาติ, [วิธีนับวันเริ่ม, จำนวนวัน], ผลที่บันทึก]
        // main_left/pre_left = เหลือ n วันก่อนครบ (ติดลบ = เลยกำหนด) · main_ago/pre_ago = เริ่มมาแล้ว n วัน · pre_passed = ผ่านช่วงแรกแล้ว
        $samples = [
            ['YES921', $first, 'สมชาย', 'ใกล้ครบ', 'นาย', 'male', 'thai', ['main_left', 10], null],
            ['YES922', $first, 'สุดา', 'เริ่มใหม่', 'นางสาว', 'female', 'thai', ['main_ago', 30], null],
            ['YES923', $first, 'Anna', 'Sample', 'Ms.', 'female', 'foreign', ['pre_left', 3], null],
            ['YES924', $first, 'Kenji', 'Sample', 'Mr.', 'male', 'foreign', ['pre_ago', 8], null],
            ['YES925', $first, 'Liam', 'Sample', 'Mr.', 'male', 'foreign', ['pre_passed', 40], null],
            ['YES926', $first, 'วิไล', 'เลยกำหนด', 'นาง', 'female', 'thai', ['main_left', -3], null],
            ['YES927', $first, 'ประสิทธิ์', 'ไม่ผ่าน', 'นาย', 'male', 'thai', ['main_left', 2], ['failed', 'ขาดงานบ่อยและไม่ผ่านเกณฑ์ประเมิน (ข้อมูลสมมติ)']],
            ['YES928', $first, 'กมล', 'ผ่านแล้ว', 'นางสาว', 'female', 'thai', ['main_left', 1], ['passed', 'ผลงานดี ผ่านเกณฑ์ประเมิน (ข้อมูลสมมติ)']],
            ['YES929', $second, 'ธีระ', 'บริษัทสอง', 'นาย', 'male', 'thai', ['main_left', 15], null],
        ];

        foreach ($samples as [$code, $companyId, $first_name, $last_name, $prefix, $gender, $nationality, [$mode, $n], $decision]) {
            $setting = SystemSetting::forCompany($companyId);
            if ($setting === null || $setting->probation_days === null) {
                $this->command?->warn("ข้าม {$code}: บริษัทยังไม่ได้ตั้งกติกาทดลองงาน");

                continue;
            }
            $employee = Employee::where('employee_code', $code)->first();
            if ($employee !== null) {
                continue; // รันซ้ำแล้วไม่สร้างหรือเลื่อนวันซ้ำ
            }

            $pre = (int) $setting->pre_probation_days;
            $main = (int) $setting->probation_days;
            $today = now('Asia/Bangkok')->startOfDay();
            $start = match ($mode) {
                // เหลือ n วันก่อนครบรอบหลัก (ไทย): วันครบ = start + main - 1
                'main_left' => $today->copy()->subDays($main - 1 - $n),
                'main_ago' => $today->copy()->subDays($n),
                'pre_left' => $today->copy()->subDays($pre - 1 - $n),
                'pre_ago', 'pre_passed' => $today->copy()->subDays($n),
            };

            $employee = Employee::create(['employee_code' => $code, 'status' => Employee::STATUS_ACTIVE]);
            EmployeeOrg::create(['employee_id' => $employee->id, 'company_id' => $companyId, 'start_date' => $start->toDateString()]);
            $foreign = $nationality === 'foreign';
            $nationalId = '19999'.str_pad(substr($code, 3), 8, '0', STR_PAD_LEFT);
            EmployeeProfile::create([
                'employee_id' => $employee->id,
                'nationality_type' => $foreign ? EmployeeProfile::FOREIGN : EmployeeProfile::THAI, 'title_prefix' => $prefix,
                'first_name_th' => $first_name, 'last_name_th' => $last_name, 'first_name_en' => $first_name, 'last_name_en' => $last_name,
                'birth_date' => '1997-06-01', 'gender' => $gender,
                ...($foreign
                    ? ['passport_no' => 'XX0000'.substr($code, 3)]
                    : ['national_id' => $nationalId, 'national_id_hash' => SensitiveNumber::nationalIdHash($nationalId)]),
            ]);
            $this->fillCommon($employee, 'staff', 'probationary', $companyId === $first ? $lead : null);

            if ($mode === 'pre_passed') {
                $preRound = $employee->probations()->where('stage', 'pre_probation')->first();
                ProbationManager::recordResult($preRound, 'passed', 'ปรับตัวได้ดี ผ่านช่วงแรก (ข้อมูลสมมติ)', $actor);
            }
            if ($decision !== null) {
                $round = $employee->probations()->where('status', 'in_probation')->first();
                ProbationManager::recordResult($round, $decision[0], $decision[1], $actor);
            }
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
        EmployeeProfile::firstOrCreate(['employee_id' => $employee->id], [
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
            'job_level' => $org->job_level ?? $level,
            'start_date' => $org->start_date ?? $startDate,
        ]);
        EmployeeContact::firstOrCreate(['employee_id' => $employee->id], [
            'personal_email' => strtolower($employee->employee_code).'@example.net',
            'personal_phone' => '080-000-0'.substr($employee->employee_code, 3),
        ]);
        EmployeeAddress::firstOrCreate(['employee_id' => $employee->id, 'address_type' => EmployeeAddress::CURRENT], [
            'country' => 'Thailand', 'address_line' => '1 ถนนตัวอย่าง', 'subdistrict' => 'แขวงตัวอย่าง',
            'district' => 'เขตตัวอย่าง', 'province' => 'กรุงเทพมหานคร', 'postal_code' => '10110',
        ]);
        EmergencyContact::firstOrCreate(['employee_id' => $employee->id], [
            'first_name' => 'ผู้ติดต่อ', 'last_name' => 'สมมติ', 'relationship' => 'มารดา', 'phone' => '089-000-0000',
        ]);
        // เวลาเข้าออกงานรายคนเริ่มจากเวลางานของบริษัทใน SYSTEM_SETTING ไม่ใส่ค่าตายตัว
        // สร้างครั้งแรกเท่านั้น: dev.bat รัน seed ทุกครั้ง ห้ามเขียนทับประเภทพนักงานที่เปลี่ยนจากการบันทึกผลทดลองงาน
        Employment::firstOrCreate(['employee_id' => $employee->id], [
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
