<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * PROBATION (Feature 8) · คนไทยมี 1 แถว (probation) คนต่างชาติมีได้ 2 แถว (pre_probation แล้ว probation)
 * ผูกกับรอบการจ้าง (period_id) เพื่อให้ผู้กลับมาร่วมงานเริ่มทดลองงานรอบใหม่ (test-plan E5)
 * alerted_at ไม่อยู่ใน ER: ใช้กันส่งอีเมลแจ้งเตือนซ้ำเมื่อคำสั่งรายวันรันหลายครั้ง
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('probations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->constrained('employees')->cascadeOnDelete();
            $table->foreignId('period_id')->constrained('employment_periods')->cascadeOnDelete();
            $table->string('stage', 20);
            $table->string('status', 20);
            $table->unsignedInteger('days');
            $table->date('start_date');
            $table->date('end_date');
            $table->date('alert_date');
            $table->string('result', 500)->nullable();
            $table->timestamp('alerted_at')->nullable();
            $table->timestamps();

            $table->unique(['period_id', 'stage']);
            $table->index(['status', 'alert_date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('probations');
    }
};
