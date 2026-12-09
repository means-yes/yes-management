<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * er-diagram.md จ.1 ข้อ A3 (ทีมตกลง 10 ธ.ค. 2569) · LEAVE_REQUEST
 * - status เพิ่มค่า cancelled (เป็น varchar อยู่แล้ว ไม่ต้องแก้คอลัมน์)
 * - days: จำนวนวันที่หักตอนยื่น ใบลาเดิมที่ยื่นก่อน migration นี้เป็น NULL และระบบคำนวณจากปฏิทินแทน
 * - original_period, period_change_reason: เก็บว่าใบนี้ยื่นแทนใบครึ่งวันเดิม (ลาครึ่งวันกลับไม่ทัน)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('leave_requests', function (Blueprint $table) {
            $table->decimal('days', 5, 1)->nullable()->after('period');
            $table->string('original_period', 10)->nullable()->after('days');
            $table->text('period_change_reason')->nullable()->after('original_period');
        });
    }

    public function down(): void
    {
        Schema::table('leave_requests', function (Blueprint $table) {
            $table->dropColumn(['days', 'original_period', 'period_change_reason']);
        });
    }
};
