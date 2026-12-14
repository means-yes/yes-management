<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * LEAVE_TYPE (Feature 14) · ใช้ร่วมกันทุกบริษัท ตาม ER ที่ไม่มี company_id
 * ยังไม่มี is_active เพราะ er-diagram.md จ.1 ข้อ A4 ยังเป็นข้อเสนอ
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('leave_types', function (Blueprint $table) {
            $table->id();
            $table->string('name')->unique();
            $table->boolean('team_overlap_ok');
            $table->unsignedInteger('cert_required_days')->nullable();
            $table->decimal('default_days', 5, 1);
            $table->boolean('probation_exempt')->default(false);
            $table->boolean('counts_holidays')->default(false);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('leave_types');
    }
};
