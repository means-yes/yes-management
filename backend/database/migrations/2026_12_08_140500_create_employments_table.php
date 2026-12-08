<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * EMPLOYMENT (Feature 3 ฟอร์มหน้า 3) · 1 ต่อ 1 กับ EMPLOYEE
 * ยังไม่มี calendar_id เพราะตาราง HOLIDAY_CALENDAR สร้างใน Feature 9
 * work_in_time / work_out_time ไม่มี DEFAULT เพราะค่าเริ่มต้นต้องมาจาก SYSTEM_SETTING ไม่ใช่ migration
 * license_no เก็บแบบเข้ารหัส
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('employments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->unique()->constrained('employees')->cascadeOnDelete();
            $table->foreignId('supervisor_id')->nullable()->constrained('employees')->nullOnDelete();
            $table->string('employee_type', 20);
            $table->string('employment_type', 20);
            $table->string('manpower_type', 20);
            $table->date('contract_end_date')->nullable();
            $table->text('license_no')->nullable();
            $table->time('work_in_time');
            $table->time('work_out_time');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('employments');
    }
};
