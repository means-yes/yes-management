<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ATTENDANCE (Feature 4) · 1 แถวต่อคนต่อวัน ตาม er-diagram.md หมวด D
 * ยังไม่มีคอลัมน์ของ er-diagram.md จ.1 ข้อ A1 (is_exempt, exempted_by, check_in_lat, check_in_lng, distance_m)
 * เพราะยังเป็นข้อเสนอที่ทีมยังไม่ตกลง การยกเว้นสายจึงดูจาก exception_note ที่ไม่ว่าง และผู้ยกเว้นอยู่ใน AUDIT_LOG
 * status เป็น NULL ได้ เฉพาะแถวที่ระบบสร้างให้คำขอแก้เวลาของวันที่ยังไม่มีการ check in (check_in เป็น NULL)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('attendances', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->constrained('employees')->cascadeOnDelete();
            $table->foreignId('location_id')->nullable()->constrained('office_locations')->nullOnDelete();
            $table->date('work_date');
            $table->timestamp('check_in')->nullable();
            $table->timestamp('check_out')->nullable();
            // IPv6 ยาวสุด 45 ตัวอักษร
            $table->string('ip_address', 45)->nullable();
            $table->string('status', 30)->nullable();
            $table->text('exception_note')->nullable();
            $table->timestamps();

            $table->unique(['employee_id', 'work_date']);
            $table->index(['work_date', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('attendances');
    }
};
