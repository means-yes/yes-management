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
            EmployeeSeeder::class,
            HolidaySeeder::class,
        ]);
    }
}
