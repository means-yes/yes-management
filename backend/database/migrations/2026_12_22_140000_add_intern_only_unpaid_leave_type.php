<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * สร้างประเภทการลา "ลาไม่รับค่าจ้าง" สำหรับนักศึกษาฝึกงาน (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan IN35)
 * เดิมประเภทนี้มีเฉพาะใน SettingsSeeder ฐานข้อมูลที่ไม่ได้รัน seeder (โปรดักชัน) จึงไม่มีประเภทให้ Intern ยื่นลา
 *
 * - ทำงานเฉพาะฐานข้อมูลที่ใช้งานอยู่แล้ว (มีประเภทลาอย่างน้อย 1 แถว) · ฐานข้อมูลใหม่ให้ SettingsSeeder สร้างตามเดิม
 * - ข้ามเมื่อมีประเภทที่เปิด intern_only อยู่แล้ว (ไม่สร้างซ้ำ และไม่ทับค่าที่ Super admin ตั้งไว้)
 * - ชื่อ "ลาไม่รับค่าจ้าง" ถูกใช้กับประเภทของพนักงานทั่วไปแล้ว: ไม่แก้แถวเดิม (เปิด intern_only แล้วพนักงานทั่วไปจะยื่นไม่ได้)
 *   แต่สร้างชื่อ "ลาไม่รับค่าจ้าง (นักศึกษาฝึกงาน)" แทน เพราะคอลัมน์ name เป็น unique
 * - ค่าเหมือน SettingsSeeder: รับค่าจ้าง 0 วัน ลาได้ไม่จำกัด ลาซ้อนในทีมได้ · Super admin แก้ได้ที่หน้าตั้งค่าประเภทการลา
 */
return new class extends Migration
{
    private const NAMES = ['ลาไม่รับค่าจ้าง', 'ลาไม่รับค่าจ้าง (นักศึกษาฝึกงาน)'];

    public function up(): void
    {
        // ฐานข้อมูลใหม่ (ยังไม่มีประเภทลาเลย เช่น เทสต์ หรือ migrate:fresh --seed) ให้ SettingsSeeder สร้างตามเดิม
        if (! DB::table('leave_types')->exists() || DB::table('leave_types')->where('intern_only', true)->exists()) {
            return;
        }

        $name = DB::table('leave_types')->where('name', self::NAMES[0])->exists() ? self::NAMES[1] : self::NAMES[0];
        if (DB::table('leave_types')->where('name', $name)->exists()) {
            return;
        }

        DB::table('leave_types')->insert([
            'name' => $name,
            'name_en' => 'Unpaid Leave',
            'default_days' => 0,
            'max_days' => null,
            'team_overlap_ok' => true,
            'cert_required_days' => null,
            'probation_exempt' => false,
            'counts_holidays' => false,
            'intern_only' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * ไม่ลบแถว: แยกไม่ได้ว่าแถวมาจาก migration นี้หรือจาก SettingsSeeder และอาจมีใบลาหรือโควตาอ้างอิงอยู่
     * ต้องการเอาออกให้ Super admin ลบที่หน้าตั้งค่าประเภทการลา (ระบบไม่ให้ลบประเภทที่ถูกใช้แล้ว)
     */
    public function down(): void {}
};
