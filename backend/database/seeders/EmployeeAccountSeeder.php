<?php

namespace Database\Seeders;

use App\Models\Employee;
use App\Models\Role;
use App\Models\User;
use Illuminate\Database\Seeder;

/**
 * บัญชีผู้ใช้ของพนักงานสมมติที่ seeder อื่นสร้างไว้โดยไม่มีบัญชี (เช่น YES921–YES929 ของทดลองงาน และ YES931–YES933 ของใบลา)
 * ระบบจริงสร้างบัญชีพร้อมกับการเพิ่มพนักงานทุกครั้ง (Feature 3) หน้าบัญชีผู้ใช้และ Role จึงต้องมีบัญชีครบเท่าจำนวนพนักงาน
 * บัญชีที่สร้างที่นี่เป็น Employee สถานะรอตั้งรหัสผ่าน (เหมือนบัญชีที่เพิ่มผ่านฟอร์ม) · พนักงานที่ลาออกแล้วได้บัญชีที่ปิดใช้งาน
 * รันซ้ำได้: สร้างเฉพาะพนักงานที่ยังไม่มีบัญชี ไม่แก้บัญชีเดิม
 */
class EmployeeAccountSeeder extends Seeder
{
    public function run(): void
    {
        $roleId = Role::where('code', Role::EMPLOYEE)->value('id');
        $created = 0;

        Employee::query()->doesntHave('user')->orderBy('id')->each(function (Employee $employee) use ($roleId, &$created) {
            User::firstOrCreate(['email' => strtolower($employee->employee_code).'@example.com'], [
                'employee_id' => $employee->id,
                'role_id' => $roleId,
                'is_active' => $employee->status !== Employee::STATUS_RESIGNED,
            ]);
            $created++;
        });

        $this->command?->info("สร้างบัญชีให้พนักงานที่ยังไม่มีบัญชี {$created} คน (สถานะรอตั้งรหัสผ่าน)");
    }
}
