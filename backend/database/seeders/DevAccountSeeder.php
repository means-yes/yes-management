<?php

namespace Database\Seeders;

use App\Models\Company;
use App\Models\Employee;
use App\Models\EmployeeOrg;
use App\Models\Role;
use App\Models\User;
use Illuminate\Database\Seeder;
use RuntimeException;

/**
 * บัญชีสมมติสำหรับพัฒนา 1 บัญชีต่อ role (ห้ามใช้ข้อมูลพนักงานจริง)
 * รหัสผ่านอ่านจาก SEED_DEFAULT_PASSWORD ใน backend/.env จึงไม่มีรหัสผ่านอยู่ใน repo
 */
class DevAccountSeeder extends Seeder
{
    public function run(): void
    {
        if (app()->isProduction()) {
            throw new RuntimeException('ห้ามสร้างบัญชีสมมติบนเซิร์ฟเวอร์จริง');
        }

        $password = env('SEED_DEFAULT_PASSWORD');
        if (! is_string($password) || $password === '') {
            $this->command?->warn('ข้ามการสร้างบัญชีสมมติ: ยังไม่ได้ตั้ง SEED_DEFAULT_PASSWORD ใน backend/.env');

            return;
        }

        [$first, $second] = Company::query()->orderBy('id')->take(2)->get()->all();

        // [รหัสพนักงาน, อีเมล, role, บริษัท, ตั้งรหัสแล้วหรือไม่]
        $accounts = [
            ['YES901', 'sa@example.com', Role::SUPER_ADMIN, $first, true],
            ['YES902', 'admin@example.com', Role::ADMIN, $first, true],
            ['YES903', 'hr@example.com', Role::HR, $first, true],
            ['YES904', 'lead@example.com', Role::LEAD, $first, true],
            ['YES905', 'employee@example.com', Role::EMPLOYEE, $first, true],
            ['YES906', 'pending@example.com', Role::EMPLOYEE, $first, false],
            ['YES911', 'hr2@example.com', Role::HR, $second, true],
            ['YES912', 'employee2@example.com', Role::EMPLOYEE, $second, true],
        ];

        foreach ($accounts as [$code, $email, $roleCode, $company, $hasPassword]) {
            $employee = Employee::firstOrCreate(['employee_code' => $code], ['status' => Employee::STATUS_ACTIVE]);
            EmployeeOrg::firstOrCreate(['employee_id' => $employee->id], ['company_id' => $company->id]);

            // สร้างครั้งแรกเท่านั้น: dev.bat รัน seed ทุกครั้ง ห้ามรีเซ็ต role สถานะ หรือรหัสผ่านที่แก้ไว้ระหว่างทดสอบ
            $user = User::firstOrCreate(['email' => $email], [
                'employee_id' => $employee->id,
                'role_id' => Role::where('code', $roleCode)->value('id'),
                'is_active' => true,
            ]);
            if (! $user->wasRecentlyCreated) {
                continue;
            }
            $user->forceFill([
                'password' => $hasPassword ? $password : null,
                'email_verified_at' => $hasPassword ? now() : null,
            ])->save();
        }

        $this->command?->info('สร้างบัญชีสมมติแล้ว ดูรายการใน README หัวข้อ "บัญชีสำหรับทดลองใช้"');
    }
}
