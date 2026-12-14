<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** EMPLOYEE_CONTACT (Feature 3 ฟอร์มหน้า 2) · 1 ต่อ 1 กับ EMPLOYEE · อีเมลบริษัทอยู่ที่ users.email */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('employee_contacts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->unique()->constrained('employees')->cascadeOnDelete();
            $table->string('work_phone', 50)->nullable();
            $table->string('personal_email');
            $table->string('personal_phone', 30);
            $table->string('line_id', 100)->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('employee_contacts');
    }
};
