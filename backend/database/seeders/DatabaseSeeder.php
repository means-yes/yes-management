<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $this->call([
            RoleSeeder::class,
            CompanySeeder::class,
            DevAccountSeeder::class,
            OrganizationSeeder::class,
            SettingsSeeder::class,
            NotificationSeeder::class,
            EmployeeSeeder::class,
            HolidaySeeder::class,
            // หลัง HolidaySeeder เพราะนับวันลาจากปฏิทินวันหยุดของพนักงาน
            LeaveSeeder::class,
            // หลัง EmployeeSeeder และ DevAccountSeeder เพราะกำหนดผู้ถือครองจากพนักงานที่มีอยู่
            AssetSeeder::class,
            // ท้ายสุด: ให้พนักงานสมมติทุกคนมีบัญชีผู้ใช้ เหมือนการเพิ่มพนักงานผ่านฟอร์มที่สร้างบัญชีพร้อมกัน
            EmployeeAccountSeeder::class,
            // รายการอัปเดตระบบ (Feature 16) ไม่ขึ้นกับข้อมูลอื่น · บน server จริงรันแยกด้วย --class=PatchNoteSeeder
            PatchNoteSeeder::class,
        ]);
    }
}
