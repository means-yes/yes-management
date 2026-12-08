<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// ER: TEAM (หมวด A) · สังกัด (ทีม) และ Lead ใช้ตรวจการลาซ้อนและขอบเขตที่ Lead มองเห็น (Feature 2)
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('teams', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained('companies');
            // Lead ของทีม NULL ได้ (ทีมที่ยังไม่มีหัวหน้า)
            $table->foreignId('lead_employee_id')->nullable()->constrained('employees')->nullOnDelete();
            $table->string('name');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('teams');
    }
};
