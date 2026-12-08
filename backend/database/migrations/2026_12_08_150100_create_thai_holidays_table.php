<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * รายการวันสำคัญของไทยจาก feed (ADR-0007) และการเลือกของแต่ละบริษัทว่าหยุดวันใด (ตั้งครั้งเดียว ใช้ทุกปี)
 * kind = public (วันหยุดนักขัตฤกษ์) / observance (วันสำคัญที่ไม่ใช่วันหยุดราชการ)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('thai_holidays', function (Blueprint $table) {
            $table->id();
            $table->string('name')->unique();
            $table->string('kind', 20);
            $table->timestamps();
        });

        Schema::create('company_thai_holidays', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained('companies')->cascadeOnDelete();
            $table->foreignId('thai_holiday_id')->constrained('thai_holidays')->cascadeOnDelete();
            $table->boolean('observed');
            $table->timestamps();

            $table->unique(['company_id', 'thai_holiday_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('company_thai_holidays');
        Schema::dropIfExists('thai_holidays');
    }
};
