<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// ER: EMPLOYEE_ORG (หมวด C) · Feature 1 สร้างเฉพาะคอลัมน์บริษัท เพื่อแยกสิทธิ์ตามบริษัท (ADR-0006)
// team_id, position_id, location_id, job_level และ start_date เพิ่มใน Feature 2 และ 3 เมื่อตารางที่อ้างถึงมีแล้ว
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('employee_orgs', function (Blueprint $table) {
            $table->id();
            // UNIQUE: พนักงาน 1 คนสังกัดได้ 1 บริษัท
            $table->foreignId('employee_id')->unique()->constrained('employees');
            $table->foreignId('company_id')->constrained('companies');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('employee_orgs');
    }
};
