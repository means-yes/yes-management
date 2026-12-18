<?php

namespace Database\Seeders;

use App\Models\Company;
use Illuminate\Database\Seeder;

/** บริษัทสมมติ 2 แห่งสำหรับพัฒนาและทดสอบการแยกข้อมูลตามบริษัท (ห้ามใช้ข้อมูลบริษัทจริงใน repo) */
class CompanySeeder extends Seeder
{
    public function run(): void
    {
        Company::firstOrCreate(
            ['name' => 'บริษัท ตัวอย่าง หนึ่ง จำกัด', 'branch' => 'สำนักงานใหญ่'],
            ['address' => '99 อาคารตัวอย่าง ถนนตัวอย่าง กรุงเทพฯ 10110', 'phone' => '02-000-1100', 'email' => 'contact@company-one.example'],
        );
        Company::firstOrCreate(
            ['name' => 'บริษัท ตัวอย่าง สอง จำกัด', 'branch' => 'สำนักงานใหญ่'],
            ['address' => '88 อาคารตัวอย่าง ถนนตัวอย่าง กรุงเทพฯ 10110', 'phone' => '02-000-2200', 'email' => 'contact@company-two.example'],
        );
    }
}
