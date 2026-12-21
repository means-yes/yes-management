<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * ระยะฝึกงานนับเป็นจำนวนวันเหมือนทดลองงาน และแปลงพนักงานเดิมเป็นนักศึกษาฝึกงานได้ (ผู้ใช้สั่ง 21 ธ.ค. 2569)
 * - SYSTEM_SETTING.internship_days / internship_alert_days: จำนวนวันฝึกงานและแจ้งเตือนก่อนครบ (แทน internship_months)
 *   ค่าเริ่มต้นอยู่ใน SettingsSeeder ไม่ใส่ใน migration · วันสิ้นสุด = วันเริ่ม + (จำนวนวัน − 1) ด้วย ProbationSchedule เดียวกับทดลองงาน
 * - EMPLOYMENT.internship_start_date: วันเริ่มนับระยะฝึกงาน (พนักงานที่แปลงมานับจากวันที่แปลง ไม่ใช่วันเริ่มงานเดิม)
 *   แถวนักศึกษาฝึกงานเดิมใช้วันเริ่มงาน (EMPLOYEE_ORG.start_date) เป็นวันเริ่มฝึกงาน
 * - EMPLOYMENT.internship_alerted_at: ส่งอีเมลแจ้ง HR ก่อนครบฝึกงานแล้วเมื่อใด (กันส่งซ้ำ แบบเดียวกับ PROBATION.alerted_at)
 * migration เดิม 2026_12_21_110000 ไม่แก้ เพราะรันและ push ไปแล้ว
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('system_settings', function (Blueprint $table) {
            $table->unsignedSmallInteger('internship_days')->nullable()->after('upcoming_alert_days');
            $table->unsignedSmallInteger('internship_alert_days')->nullable()->after('internship_days');
            $table->dropColumn('internship_months');
        });

        Schema::table('employments', function (Blueprint $table) {
            $table->date('internship_start_date')->nullable()->after('contract_end_date');
            $table->timestamp('internship_alerted_at')->nullable()->after('internship_end_date');
        });

        DB::statement("UPDATE employments JOIN employee_orgs ON employee_orgs.employee_id = employments.employee_id
            SET employments.internship_start_date = employee_orgs.start_date
            WHERE employments.employee_type = 'intern' AND employments.internship_start_date IS NULL");
    }

    public function down(): void
    {
        Schema::table('employments', function (Blueprint $table) {
            $table->dropColumn(['internship_start_date', 'internship_alerted_at']);
        });

        Schema::table('system_settings', function (Blueprint $table) {
            $table->unsignedTinyInteger('internship_months')->nullable()->after('upcoming_alert_days');
            $table->dropColumn(['internship_days', 'internship_alert_days']);
        });
    }
};
