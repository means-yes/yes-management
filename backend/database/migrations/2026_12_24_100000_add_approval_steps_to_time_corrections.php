<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * คำขอแก้เวลาอนุมัติ 3 ขั้น Lead ของทีม → HR / Admin → Super admin (ผู้ใช้สั่ง 24 ธ.ค. 2569)
 * - approval_step = lead / hr / sa · NULL = คำขอที่ยื่นก่อนมีขั้นอนุมัติ (ขั้นที่รออยู่ดู TimeCorrectionFlow::currentStep)
 * - lead_approver_id, hr_approver_id = ผู้อนุมัติขั้น 1 และ 2 · approver_id เดิม = ผู้ตัดสินคนสุดท้าย
 * - reason_edit_count = จำนวนครั้งที่ผู้ยื่นแก้เหตุผลหลังถูกขอเหตุผลเพิ่ม (status = need_reason) แบบเดียวกับ LEAVE_REQUEST
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('time_corrections', function (Blueprint $table) {
            $table->unsignedTinyInteger('reason_edit_count')->default(0)->after('reason');
            $table->string('approval_step', 10)->nullable()->after('status');
            $table->foreignId('lead_approver_id')->nullable()->after('approval_step')->constrained('users')->nullOnDelete();
            $table->timestamp('lead_approved_at')->nullable()->after('lead_approver_id');
            $table->foreignId('hr_approver_id')->nullable()->after('lead_approved_at')->constrained('users')->nullOnDelete();
            $table->timestamp('hr_approved_at')->nullable()->after('hr_approver_id');
        });
    }

    public function down(): void
    {
        Schema::table('time_corrections', function (Blueprint $table) {
            $table->dropConstrainedForeignId('lead_approver_id');
            $table->dropConstrainedForeignId('hr_approver_id');
            $table->dropColumn(['reason_edit_count', 'approval_step', 'lead_approved_at', 'hr_approved_at']);
        });
    }
};
