<?php

namespace Database\Seeders;

use App\Models\Role;
use Illuminate\Database\Seeder;

/** ROLE 6 แบบตาม docs/er-diagram.md ค่าคงที่ของระบบ รันซ้ำได้ (INTERN เพิ่ม 21 ธ.ค. 2569) */
class RoleSeeder extends Seeder
{
    public function run(): void
    {
        $roles = [
            Role::SUPER_ADMIN => 'Super admin (CEO)',
            Role::ADMIN => 'Admin (Director)',
            Role::HR => 'HR (Manager)',
            Role::LEAD => 'Lead (Team Lead)',
            Role::EMPLOYEE => 'Employee (พนักงาน)',
            Role::INTERN => 'Intern (นักศึกษาฝึกงาน)',
        ];

        foreach ($roles as $code => $name) {
            Role::updateOrCreate(['code' => $code], ['name' => $name]);
        }
    }
}
