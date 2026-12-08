<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * EMPLOYMENT_PERIOD (Feature 3) · ประวัติการจ้างแต่ละรอบ ผู้กลับมาร่วมงานได้แถวใหม่ รอบเดิมไม่ถูกเขียนทับ
 * แถวที่ end_date เป็น NULL (รอบปัจจุบัน) มีได้ 1 แถวต่อคน ตรวจในโค้ดเพราะ MySQL ทำ partial unique index ไม่ได้
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('employment_periods', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->constrained('employees')->cascadeOnDelete();
            $table->foreignId('company_id')->constrained('companies');
            $table->date('start_date');
            $table->date('end_date')->nullable();
            $table->string('end_reason', 30)->nullable();
            $table->timestamps();

            $table->index(['employee_id', 'end_date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('employment_periods');
    }
};
