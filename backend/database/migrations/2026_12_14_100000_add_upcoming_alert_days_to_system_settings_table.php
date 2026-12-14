<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Feature 9 · ปฏิทินรวม (ทีมตกลง 14 ธ.ค. 2569): จำนวนวันล่วงหน้าที่แจ้งเตือนวันหยุดและวันเกิดที่ใกล้ถึงบนหน้าที่มีปฏิทิน
 * nullable เพราะแถวเดิมยังไม่มีค่า และค่าเริ่มต้นใส่ได้เฉพาะใน seed (CLAUDE.md) · SettingsSeeder เติมค่าให้แถวที่ยังว่าง
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('system_settings', function (Blueprint $table) {
            $table->unsignedInteger('upcoming_alert_days')->nullable()->after('probation_alert_days');
        });
    }

    public function down(): void
    {
        Schema::table('system_settings', function (Blueprint $table) {
            $table->dropColumn('upcoming_alert_days');
        });
    }
};
