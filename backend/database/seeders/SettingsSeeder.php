<?php

namespace Database\Seeders;

use App\Models\Company;
use App\Models\LeaveType;
use App\Models\SystemSetting;
use Illuminate\Database\Seeder;

/**
 * ค่าเริ่มต้นของ Feature 14 · เป็นที่เดียวที่ใส่ค่ากติกาได้ (CLAUDE.md ห้าม hard-code ในโค้ด config หรือ .env)
 * ใช้ firstOrCreate เพื่อไม่ทับค่าที่ Super admin แก้ไว้แล้วเมื่อรัน seed ซ้ำ
 */
class SettingsSeeder extends Seeder
{
    public function run(): void
    {
        foreach (Company::all() as $company) {
            SystemSetting::firstOrCreate(['company_id' => $company->id], [
                'work_start' => '09:30:00',
                'work_end' => '18:30:00',
                'late_threshold' => '09:40:00',
                'late_count_limit' => 3,
                'reminder_minutes' => 10,
                'checkin_open_time' => '08:30:00',
                'half_day_split' => '12:30:00',
                'approval_deadline_days' => 3,
            ]);
            // Feature 8 (er-diagram.md จ.1 ข้อ A5): เติมเฉพาะแถวที่ยังว่าง จึงไม่ทับค่าที่ Super admin แก้ไว้
            $setting = SystemSetting::forCompany($company->id);
            foreach (['pre_probation_days' => 15, 'pre_probation_alert_days' => 5, 'probation_days' => 119, 'probation_alert_days' => 20] as $field => $value) {
                $setting->{$field} ??= $value;
            }
            $setting->save();
        }

        // ลาป่วย 30 วันตามกฎหมายแรงงานและข้อเสนอ er-diagram.md จ.1 ข้อ A4 · แนบใบรับรองแพทย์เมื่อลาติดกัน 3 วันตามตัวอย่างใน ER
        $leaveTypes = [
            ['name' => 'พักร้อน', 'default_days' => 6, 'team_overlap_ok' => false, 'cert_required_days' => null],
            ['name' => 'ลากิจ', 'default_days' => 3, 'team_overlap_ok' => false, 'cert_required_days' => null],
            ['name' => 'ลาป่วย', 'default_days' => 30, 'team_overlap_ok' => true, 'cert_required_days' => 3],
            ['name' => 'ลาคลอด', 'default_days' => 120, 'team_overlap_ok' => true, 'cert_required_days' => null,
                'probation_exempt' => true, 'counts_holidays' => true],
        ];
        foreach ($leaveTypes as $type) {
            LeaveType::firstOrCreate(['name' => $type['name']], $type);
        }
    }
}
