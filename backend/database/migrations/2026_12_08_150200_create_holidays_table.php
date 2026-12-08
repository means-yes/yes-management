<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * HOLIDAY (Feature 9) · วันหยุดแต่ละวันในปฏิทิน ห้ามซ้ำวันในปฏิทินเดียวกัน
 * type และ source มาจาก er-diagram.md จ.1 ข้อ A6 ที่รับไว้ใน ADR-0007: source แยกแถวที่นำเข้าออกจากแถวที่ HR เพิ่มเอง
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('holidays', function (Blueprint $table) {
            $table->id();
            $table->foreignId('calendar_id')->constrained('holiday_calendars')->cascadeOnDelete();
            $table->date('holiday_date');
            $table->string('name');
            $table->string('type', 20);
            $table->string('source', 20);
            $table->foreignId('thai_holiday_id')->nullable()->constrained('thai_holidays')->nullOnDelete();
            $table->timestamps();

            $table->unique(['calendar_id', 'holiday_date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('holidays');
    }
};
