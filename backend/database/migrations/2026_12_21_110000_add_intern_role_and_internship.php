<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Role นักศึกษาฝึกงาน (INTERN) · ผู้ใช้สั่ง 21 ธ.ค. 2569
 * - ROLE: เพิ่มแถว INTERN (ค่าคงที่ของระบบ แบบเดียวกับ RoleSeeder จึงใส่ใน migration ได้ เพื่อให้ฐานข้อมูลเดิมมี role นี้ทันที)
 * - LEAVE_TYPE.intern_only: ประเภทที่ใช้ได้เฉพาะ Intern (Intern ยื่นได้เฉพาะประเภทนี้ พนักงานอื่นยื่นไม่ได้) · ตัวประเภท "ลาไม่รับค่าจ้าง" อยู่ใน SettingsSeeder
 * - LEAVE_REQUEST: ขั้นอนุมัติ 2 ขั้นของใบลา Intern (Lead ของทีม → HR / Admin / Super admin)
 *   approval_step = lead / hr (NULL = ใบลาทั่วไปที่ Super admin อนุมัติขั้นเดียว) · lead_approver_id, lead_approved_at = ผู้อนุมัติขั้น Lead
 * - EMPLOYMENT.internship_end_date: วันสิ้นสุดการฝึกงาน (วันเริ่มฝึกงานใช้ EMPLOYEE_ORG.start_date เดิม)
 *   manpower_type เป็น NULL ได้ เพราะฟอร์มนักศึกษาฝึกงานไม่มีช่องนี้
 * - SYSTEM_SETTING.internship_months: ระยะฝึกงานขั้นต่ำและค่าเริ่มต้น (เดือน) ค่าเริ่มต้นอยู่ใน SettingsSeeder
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::table('roles')->updateOrInsert(['code' => 'INTERN'], ['name' => 'Intern (นักศึกษาฝึกงาน)', 'created_at' => now(), 'updated_at' => now()]);

        Schema::table('leave_types', function (Blueprint $table) {
            $table->boolean('intern_only')->default(false)->after('counts_holidays');
        });

        Schema::table('leave_requests', function (Blueprint $table) {
            $table->string('approval_step', 10)->nullable()->after('status');
            $table->foreignId('lead_approver_id')->nullable()->after('approval_step')->constrained('users')->nullOnDelete();
            $table->timestamp('lead_approved_at')->nullable()->after('lead_approver_id');
        });

        Schema::table('employments', function (Blueprint $table) {
            $table->date('internship_end_date')->nullable()->after('contract_end_date');
            $table->string('manpower_type', 20)->nullable()->change();
        });

        Schema::table('system_settings', function (Blueprint $table) {
            $table->unsignedTinyInteger('internship_months')->nullable()->after('upcoming_alert_days');
        });
    }

    public function down(): void
    {
        Schema::table('system_settings', function (Blueprint $table) {
            $table->dropColumn('internship_months');
        });

        Schema::table('employments', function (Blueprint $table) {
            $table->dropColumn('internship_end_date');
        });

        Schema::table('leave_requests', function (Blueprint $table) {
            $table->dropConstrainedForeignId('lead_approver_id');
            $table->dropColumn(['approval_step', 'lead_approved_at']);
        });

        Schema::table('leave_types', function (Blueprint $table) {
            $table->dropColumn('intern_only');
        });

        // ไม่ลบแถว INTERN และไม่คืน manpower_type เป็น NOT NULL เพราะอาจมีบัญชีและพนักงานที่ใช้ค่าเหล่านี้อยู่แล้ว
    }
};
