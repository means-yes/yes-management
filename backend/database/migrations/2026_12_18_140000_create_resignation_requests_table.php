<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * คำขอลาออกที่ต้องให้ Super admin (CEO) อนุมัติก่อนมีผล (Feature 3 · ผู้ใช้ยืนยันกติกา 18 ธ.ค. 2569 · test-plan RS1–RS6)
 * - HR, Admin, Super admin กดยืนยันในหน้าลาออก = สร้างคำขอ pending พนักงานยังทำงานและใช้บัญชีได้ตามปกติ
 * - Super admin อนุมัติ (approved) หรือปฏิเสธพร้อมเหตุผล (rejected) บันทึกการตัดสินใน APPROVAL_LOG
 * - อนุมัติแล้ว ระบบบันทึกลาออกจริงเมื่อพ้นวันที่มีผล (end_date 23:59:59) แล้วเก็บเวลาไว้ที่ completed_at
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('resignation_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->constrained('employees')->cascadeOnDelete();
            $table->date('end_date');
            $table->string('end_reason', 30);
            $table->text('note')->nullable();
            $table->string('status', 20);
            $table->foreignId('requested_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('approver_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('completed_at')->nullable();
            $table->timestamps();

            $table->index(['employee_id', 'status']);
            $table->index(['status', 'end_date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('resignation_requests');
    }
};
