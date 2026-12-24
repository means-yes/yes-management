<?php

use Database\Seeders\SettingsSeeder;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * เวลาเริ่มแจ้งเตือน Wi-Fi ก่อน check in (ผู้ใช้สั่ง 24 ธ.ค. 2569 · test-plan S6)
 * SYSTEM_SETTING.wifi_alert_from: หน้าลงเวลาเตือนตั้งแต่เวลานี้ถึง work_start · NULL = ไม่เตือนล่วงหน้า
 * แถวเดิมเติมค่าจาก SettingsSeeder เพราะโปรดักชันไม่รัน seeder · เว้นบริษัทที่เข้างานไม่หลังเวลานี้ (ไม่มีช่วงให้เตือน)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('system_settings', function (Blueprint $table) {
            $table->time('wifi_alert_from')->nullable()->after('reminder_minutes');
        });

        $from = SettingsSeeder::RULE_DEFAULTS['wifi_alert_from'];
        DB::table('system_settings')->where('work_start', '>', $from)->update(['wifi_alert_from' => $from]);
    }

    public function down(): void
    {
        Schema::table('system_settings', function (Blueprint $table) {
            $table->dropColumn('wifi_alert_from');
        });
    }
};
