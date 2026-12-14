<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * er-diagram.md จ.1 ข้อ A5 (ทีมตกลง 9 ธ.ค. 2569): จำนวนวันทดลองงานและวันแจ้งเตือนอ่านจากฐานข้อมูล (Feature 8)
 * nullable เพราะแถวเดิมยังไม่มีค่า และค่าเริ่มต้นใส่ได้เฉพาะใน seed (CLAUDE.md) · SettingsSeeder เติมค่าให้แถวที่ยังว่าง
 * ไม่รวม reason_edit_limit ของข้อ A5 เพราะเป็นกติกาของ Feature 5 ให้เพิ่มพร้อม Feature นั้น
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('system_settings', function (Blueprint $table) {
            $table->unsignedInteger('pre_probation_days')->nullable()->after('approval_deadline_days');
            $table->unsignedInteger('pre_probation_alert_days')->nullable()->after('pre_probation_days');
            $table->unsignedInteger('probation_days')->nullable()->after('pre_probation_alert_days');
            $table->unsignedInteger('probation_alert_days')->nullable()->after('probation_days');
        });
    }

    public function down(): void
    {
        Schema::table('system_settings', function (Blueprint $table) {
            $table->dropColumn(['pre_probation_days', 'pre_probation_alert_days', 'probation_days', 'probation_alert_days']);
        });
    }
};
