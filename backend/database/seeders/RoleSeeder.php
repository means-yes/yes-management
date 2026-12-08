<?php

namespace Database\Seeders;

use App\Models\Role;
use Illuminate\Database\Seeder;

/** ROLE 5 แบบตาม docs/er-diagram.md ค่าคงที่ของระบบ รันซ้ำได้ */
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
        ];

        foreach ($roles as $code => $name) {
            Role::updateOrCreate(['code' => $code], ['name' => $name]);
        }
    }
}
