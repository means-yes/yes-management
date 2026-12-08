<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// ER: COMPANY (หมวด A) · สร้างตอน Feature 1 เพราะการแยกสิทธิ์ตามบริษัท (ADR-0006) ต้องใช้ หน้าจัดการบริษัทอยู่ใน Feature 2
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('companies', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('branch');
            $table->text('address')->nullable();
            $table->string('phone', 50)->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('companies');
    }
};
