<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * TIME_CORRECTION (Feature 4 ยื่นคำขอ · Feature 7 อนุมัติ) ตาม er-diagram.md หมวด D
 * attendance_id ต้องมีค่าตาม ER (ข้อเสนอ จ.1 ข้อ A2 ที่ให้เป็น NULL ได้ยังไม่ตกลง)
 * ขอแก้วันที่ยังไม่มีการลงเวลา ระบบจึงสร้างแถว ATTENDANCE ว่างของวันนั้นให้ก่อน
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('time_corrections', function (Blueprint $table) {
            $table->id();
            $table->foreignId('attendance_id')->constrained('attendances')->cascadeOnDelete();
            $table->foreignId('approver_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('new_check_in')->nullable();
            $table->timestamp('new_check_out')->nullable();
            $table->text('reason');
            $table->string('status', 20);
            $table->timestamps();

            $table->index(['attendance_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('time_corrections');
    }
};
