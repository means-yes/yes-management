<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * LEAVE_REQUEST และ ATTACHMENT (Feature 5) ตาม er-diagram.md หมวด D
 * ยังไม่มีคอลัมน์ของข้อเสนอ จ.1 ข้อ A3 (สถานะ cancelled, days, original_period, period_change_reason)
 * จำนวนวันลาจึงคำนวณจากช่วงวันที่และปฏิทินวันหยุดทุกครั้งที่อ่าน
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('leave_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->constrained('employees')->cascadeOnDelete();
            $table->foreignId('leave_type_id')->constrained('leave_types');
            $table->foreignId('approver_id')->nullable()->constrained('users')->nullOnDelete();
            $table->date('start_date');
            $table->date('end_date');
            $table->string('period', 10);
            $table->text('reason');
            $table->unsignedTinyInteger('reason_edit_count')->default(0);
            $table->string('status', 20);
            $table->timestamps();

            $table->index(['employee_id', 'start_date']);
            $table->index(['status', 'start_date']);
        });

        Schema::create('attachments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('leave_request_id')->constrained('leave_requests')->cascadeOnDelete();
            // ที่เก็บไฟล์ใน storage ส่วนตัว (ไม่เปิดเป็น URL สาธารณะ) เนื้อไฟล์เข้ารหัสก่อนบันทึก
            $table->string('file_url');
            // ชื่อไฟล์เดิมไม่อยู่ใน ER: ใช้แสดงในหน้าประวัติใบลาเท่านั้น
            $table->string('original_name')->nullable();
            $table->timestamp('uploaded_at')->useCurrent();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('attachments');
        Schema::dropIfExists('leave_requests');
    }
};
