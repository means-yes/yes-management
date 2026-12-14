<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * SYSTEM_SETTING (Feature 14) · 1 บริษัทมี 1 ชุด
 * ไม่มี DEFAULT ของค่ากติกา เพราะค่าเริ่มต้นใส่ได้เฉพาะใน seed (CLAUDE.md)
 * ยังไม่มี carry_over_until เพราะ er-diagram.md หัวข้อ ก. ข้อ 1 ยังรอทีมตัดสินใจ
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('system_settings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->unique()->constrained('companies')->cascadeOnDelete();
            $table->time('work_start');
            $table->time('work_end');
            $table->time('late_threshold');
            $table->unsignedInteger('late_count_limit');
            $table->unsignedInteger('reminder_minutes');
            $table->time('checkin_open_time');
            $table->time('half_day_split');
            $table->unsignedInteger('approval_deadline_days');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('system_settings');
    }
};
