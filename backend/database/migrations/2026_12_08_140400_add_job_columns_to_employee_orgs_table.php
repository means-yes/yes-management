<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * EMPLOYEE_ORG (Feature 3 ฟอร์มหน้า 3) เพิ่ม job_level และ start_date
 * NULL ได้ เพราะบัญชีที่สร้างก่อน Feature 3 ยังไม่มีข้อมูลนี้ ส่วนพนักงานที่เพิ่มผ่านฟอร์มต้องกรอกเสมอ
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('employee_orgs', function (Blueprint $table) {
            $table->string('job_level', 20)->nullable()->after('location_id');
            $table->date('start_date')->nullable()->after('job_level');
        });
    }

    public function down(): void
    {
        Schema::table('employee_orgs', function (Blueprint $table) {
            $table->dropColumn(['job_level', 'start_date']);
        });
    }
};
