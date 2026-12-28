<?php

namespace Database\Seeders;

use App\Models\ApprovalFlow;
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
    /**
     * กติกาเริ่มต้นของบริษัท · ใช้ตอน seed และเป็น template ที่หน้าตั้งค่าเติมในช่องที่ยังว่าง (GET /system-settings ส่งใน meta.template · 24 ธ.ค. 2569)
     * ห้ามใช้ค่านี้คำนวณ การคำนวณต้องอ่านจากฐานข้อมูลเท่านั้น
     */
    public const RULE_DEFAULTS = [
        'work_start' => '09:30:00',
        'work_end' => '18:30:00',
        'late_threshold' => '09:40:00',
        'late_count_limit' => 3,
        'reminder_minutes' => 10,
        'checkin_open_time' => '08:30:00',
        'half_day_split' => '12:30:00',
        'approval_deadline_days' => 3,
        // Feature 8 (er-diagram.md จ.1 ข้อ A5)
        'pre_probation_days' => 15,
        'pre_probation_alert_days' => 5,
        'probation_days' => 119,
        'probation_alert_days' => 20,
        // Feature 5 · ลารายชั่วโมง: 8 ชั่วโมงต่อวัน (ตกลง 11 ธ.ค. 2569)
        'leave_hours_per_day' => 8,
        // Feature 9 · ปฏิทินรวม: แจ้งเตือนวันหยุดและวันเกิดล่วงหน้า 7 วัน (ตกลง 14 ธ.ค. 2569)
        'upcoming_alert_days' => 7,
        // นักศึกษาฝึกงาน · ระยะฝึกงาน 120 วัน แจ้งเตือนก่อนครบ 20 วัน นับแบบเดียวกับทดลองงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569 แทนจำนวนเดือนเดิม)
        'internship_days' => 120,
        'internship_alert_days' => 20,
        // ช่วงผ่อนผันก่อนนับสาย 59 วินาที: 09:30:59 ตรงเวลา · 09:31:00 สาย · 09:40:59 สาย · 09:41:00 ขาดครึ่งเช้า (ผู้ใช้กำหนด 22 ธ.ค. 2569)
        'late_grace_seconds' => 59,
        // หน้าลงเวลาเริ่มแจ้งเตือน Wi-Fi ตั้งแต่ 07:00 ถึงเวลาเข้างาน (ผู้ใช้สั่ง 24 ธ.ค. 2569)
        'wifi_alert_from' => '07:00:00',
        // Feature 13 · คะแนน Performance ในรายงานรายเดือน: ตรงเวลา 50 มาทำงานครบ 30 ลงเวลาครบ 20 · ดีเยี่ยมตั้งแต่ 98 ดีตั้งแต่ 95 (ผู้ใช้กำหนด 28 ธ.ค. 2569)
        'performance_weight_on_time' => 50,
        'performance_weight_presence' => 30,
        'performance_weight_punch' => 20,
        'performance_level_excellent' => 98,
        'performance_level_good' => 95,
    ];

    /**
     * ลำดับขั้นอนุมัติเริ่มต้น เท่ากับกติกาก่อนตั้งค่าได้ (25 ธ.ค. 2569 · ADR-0009) · ใช้ร่วมกันทุกบริษัท
     * migration create_approval_flows_table ใส่ค่าชุดนี้ให้เซิร์ฟเวอร์ที่ไม่ได้รัน seeder
     */
    public const APPROVAL_FLOW_DEFAULTS = [
        'leave' => [['SA']],
        'intern_leave' => [['LEAD'], ['HR', 'ADMIN', 'SA']],
        'time_correction' => [['LEAD'], ['HR', 'ADMIN'], ['SA']],
        'early_leave' => [['HR', 'ADMIN', 'SA']],
        'asset' => [['HR', 'ADMIN', 'SA']],
        'resignation' => [['SA']],
    ];

    public function run(): void
    {
        foreach (self::APPROVAL_FLOW_DEFAULTS as $type => $steps) {
            ApprovalFlow::firstOrCreate(['request_type' => $type], ['steps' => $steps]);
        }

        foreach (Company::all() as $company) {
            $setting = SystemSetting::firstOrCreate(['company_id' => $company->id], self::RULE_DEFAULTS);
            // เติมเฉพาะช่องที่ยังว่าง จึงไม่ทับค่าที่ Super admin แก้ไว้
            foreach (self::RULE_DEFAULTS as $field => $value) {
                $setting->{$field} ??= $value;
            }
            $setting->save();
        }

        // ลาป่วย 30 วันตามกฎหมายแรงงานและข้อเสนอ er-diagram.md จ.1 ข้อ A4 · แนบใบรับรองแพทย์เมื่อลาติดกัน 3 วันตามตัวอย่างใน ER
        // default_days = วันรับค่าจ้าง · max_days = วันสูงสุดรวมไม่รับค่าจ้าง (null = ไม่จำกัด) · ทีมตกลง 11 ธ.ค. 2569:
        // ลาคลอดรับค่าจ้าง 60 วัน ลาได้สูงสุด 120 วัน · ลากิจรับค่าจ้าง 3 วัน ลาไม่รับค่าจ้างได้ไม่จำกัด
        $leaveTypes = [
            ['name' => 'พักร้อน', 'default_days' => 6, 'max_days' => 6, 'team_overlap_ok' => false, 'cert_required_days' => null],
            ['name' => 'ลากิจ', 'default_days' => 3, 'max_days' => null, 'team_overlap_ok' => false, 'cert_required_days' => null],
            ['name' => 'ลาป่วย', 'default_days' => 30, 'max_days' => 30, 'team_overlap_ok' => true, 'cert_required_days' => 3],
            ['name' => 'ลาคลอด', 'default_days' => 60, 'max_days' => 120, 'team_overlap_ok' => true, 'cert_required_days' => null,
                'probation_exempt' => true, 'counts_holidays' => true],
            // เฉพาะนักศึกษาฝึกงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569): รับค่าจ้าง 0 วัน ลาได้ไม่จำกัด · ลาซ้อนในทีมได้ เพื่อไม่ให้การลาของ Intern กันวันลาของพนักงานในทีม
            ['name' => 'ลาไม่รับค่าจ้าง', 'name_en' => 'Unpaid Leave', 'default_days' => 0, 'max_days' => null, 'team_overlap_ok' => true,
                'cert_required_days' => null, 'intern_only' => true],
        ];
        foreach ($leaveTypes as $type) {
            LeaveType::firstOrCreate(['name' => $type['name']], $type);
        }
    }
}
