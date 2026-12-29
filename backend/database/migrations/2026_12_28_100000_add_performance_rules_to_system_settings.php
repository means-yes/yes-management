<?php

use Database\Seeders\SettingsSeeder;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * กติกาคะแนน Performance ของรายงานรายเดือน (Feature 13 · ผู้ใช้กำหนด 28 ธ.ค. 2569 · test-plan MR16)
 * น้ำหนัก 3 เกณฑ์รวมกัน 100 และคะแนนขั้นต่ำของระดับดีเยี่ยมกับดี · NULL = ยังไม่ตั้ง รายงานไม่คำนวณคะแนน
 * แถวเดิมเติมค่าจาก SettingsSeeder เพราะโปรดักชันไม่รัน seeder (แบบเดียวกับ wifi_alert_from)
 */
return new class extends Migration
{
    private const FIELDS = [
        'performance_weight_on_time', 'performance_weight_presence', 'performance_weight_punch',
        'performance_level_excellent', 'performance_level_good',
    ];

    public function up(): void
    {
        Schema::table('system_settings', function (Blueprint $table) {
            $table->unsignedTinyInteger('performance_weight_on_time')->nullable();
            $table->unsignedTinyInteger('performance_weight_presence')->nullable();
            $table->unsignedTinyInteger('performance_weight_punch')->nullable();
            $table->decimal('performance_level_excellent', 4, 1)->nullable();
            $table->decimal('performance_level_good', 4, 1)->nullable();
        });

        foreach (self::FIELDS as $field) {
            DB::table('system_settings')->whereNull($field)->update([$field => SettingsSeeder::RULE_DEFAULTS[$field]]);
        }
    }

    public function down(): void
    {
        Schema::table('system_settings', function (Blueprint $table) {
            $table->dropColumn(self::FIELDS);
        });
    }
};
