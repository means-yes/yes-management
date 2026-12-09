<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * LEAVE_QUOTA (Feature 6) ตาม er-diagram.md หมวด D · ยอดวันลาของแต่ละคน แยกตามประเภทและปี
 * ไม่มีวันหมดอายุของวันยกมา (carried_expires_on) เพราะ er-diagram.md หัวข้อ ก. ข้อ 1 ยังรอทีมตัดสินใจ
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('leave_quotas', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->constrained('employees')->cascadeOnDelete();
            $table->foreignId('leave_type_id')->constrained('leave_types');
            $table->unsignedSmallInteger('year');
            $table->decimal('entitled_days', 5, 1);
            $table->decimal('used_days', 5, 1)->default(0);
            $table->decimal('carried_days', 5, 1)->default(0);
            $table->string('source', 10);
            $table->timestamps();

            $table->unique(['employee_id', 'leave_type_id', 'year']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('leave_quotas');
    }
};
