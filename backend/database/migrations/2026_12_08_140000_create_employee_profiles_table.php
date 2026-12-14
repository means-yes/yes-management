<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * EMPLOYEE_PROFILE (Feature 3 ฟอร์มหน้า 1) · 1 ต่อ 1 กับ EMPLOYEE
 * national_id และ passport_no เก็บแบบเข้ารหัส (text เพราะ ciphertext ยาวกว่าข้อความเดิม)
 * national_id_hash เป็น HMAC ใช้ตรวจเลขบัตรซ้ำ เพราะค่าที่เข้ารหัสตั้ง UNIQUE ไม่ได้
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('employee_profiles', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->unique()->constrained('employees')->cascadeOnDelete();
            $table->string('nationality_type', 10);
            $table->string('title_prefix', 20);
            $table->string('first_name_th');
            $table->string('last_name_th');
            $table->string('first_name_en');
            $table->string('last_name_en');
            $table->string('nickname_th')->nullable();
            $table->string('nickname_en')->nullable();
            $table->date('birth_date');
            $table->string('gender', 10);
            $table->text('national_id')->nullable();
            $table->string('national_id_hash', 64)->nullable()->unique();
            $table->text('passport_no')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('employee_profiles');
    }
};
