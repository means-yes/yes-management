<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// ER: EMPLOYEE_ORG (หมวด C) · Feature 2 เพิ่มสังกัด ตำแหน่ง และสถานที่ทำงาน เมื่อตารางที่อ้างถึงมีแล้ว
// NULL ได้ เพราะบัญชีที่สร้างก่อน Feature 3 ยังไม่มีข้อมูลเหล่านี้ · job_level และ start_date เพิ่มใน Feature 3
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('employee_orgs', function (Blueprint $table) {
            // ไม่ใส่ cascade: ห้ามลบทีม ตำแหน่ง หรือจุด check in ที่ยังมีพนักงานใช้อยู่ (API ตอบ 409)
            $table->foreignId('team_id')->nullable()->after('company_id')->constrained('teams');
            $table->foreignId('position_id')->nullable()->after('team_id')->constrained('positions');
            $table->foreignId('location_id')->nullable()->after('position_id')->constrained('office_locations');
        });
    }

    public function down(): void
    {
        Schema::table('employee_orgs', function (Blueprint $table) {
            $table->dropConstrainedForeignId('location_id');
            $table->dropConstrainedForeignId('position_id');
            $table->dropConstrainedForeignId('team_id');
        });
    }
};
