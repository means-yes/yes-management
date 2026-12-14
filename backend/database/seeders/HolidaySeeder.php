<?php

namespace Database\Seeders;

use App\Models\Company;
use App\Models\Employment;
use App\Models\HolidayCalendar;
use Illuminate\Database\Seeder;

/**
 * ปฏิทินวันหยุดตั้งต้นของปีปัจจุบัน บริษัทละ 1 ปฏิทิน (Feature 9) และผูกพนักงานที่ยังไม่มีปฏิทิน
 * ไม่ใส่วันหยุดและไม่เรียก feed เพราะ seed ต้องไม่ขึ้นกับอินเทอร์เน็ต ให้กด "นำเข้าวันหยุดราชการไทย" ในหน้าปฏิทินแทน (ADR-0007)
 */
class HolidaySeeder extends Seeder
{
    public function run(): void
    {
        foreach (Company::all() as $company) {
            $calendar = HolidayCalendar::firstOrCreate(
                ['company_id' => $company->id, 'name' => 'ปฏิทินสำนักงาน', 'year' => now()->year],
                ['status' => HolidayCalendar::ACTIVE],
            );
            Employment::whereNull('calendar_id')
                ->whereHas('employee.org', fn ($q) => $q->where('company_id', $company->id))
                ->update(['calendar_id' => $calendar->id]);
        }
    }
}
