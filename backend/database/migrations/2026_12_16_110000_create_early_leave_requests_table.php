<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * คำขอออกก่อนเวลา (Feature 4 · ผู้ดูแลโครงการตัดสิน 16 ธ.ค. 2569)
 * - พนักงานยื่นล่วงหน้าหรือย้อนหลังได้ ระบุวันที่ เวลาที่จะออก (ก่อน SYSTEM_SETTING.work_end) และเหตุผล
 * - HR, Admin, Super admin อนุมัติ (HR เฉพาะ Employee และ Lead · ห้ามอนุมัติของตนเอง) บันทึกการตัดสินใน APPROVAL_LOG
 * - แยกจาก ATTENDANCE เพราะยื่นล่วงหน้าได้ก่อนมีแถวลงเวลา · อนุมัติแล้วป้าย "ออกก่อนเวลา" ของวันนั้นแสดงว่าอนุมัติแล้ว
 * - ไม่มีผลต่อสถานะสายหรือขาด และไม่ตัดวันลา
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('early_leave_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->constrained('employees')->cascadeOnDelete();
            $table->date('work_date');
            $table->time('leave_time');
            $table->text('reason');
            $table->string('status', 20);
            $table->foreignId('approver_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['employee_id', 'work_date', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('early_leave_requests');
    }
};
