<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ช่วงผ่อนผันก่อนนับสายและขาดครึ่งเช้า (ผู้ใช้กำหนด 22 ธ.ค. 2569 · test-plan L21, S4)
 * SYSTEM_SETTING.late_grace_seconds: ตรงเวลาเมื่อไม่เกิน work_start + ค่านี้ · ขาดครึ่งเช้าเมื่อเกิน late_threshold + ค่านี้
 * ค่าเริ่มต้นอยู่ใน SettingsSeeder (59 = 09:30:59 ยังตรงเวลา, 09:41:00 ขาดครึ่งเช้า) ไม่ใส่ใน migration ตามแบบ internship_days
 * แถวเดิมเป็น NULL (คำนวณเป็น 0) จนกว่าจะรัน SettingsSeeder หรือ Super admin บันทึกในหน้าตั้งค่า
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('system_settings', function (Blueprint $table) {
            $table->unsignedSmallInteger('late_grace_seconds')->nullable()->after('late_threshold');
        });
    }

    public function down(): void
    {
        Schema::table('system_settings', function (Blueprint $table) {
            $table->dropColumn('late_grace_seconds');
        });
    }
};
