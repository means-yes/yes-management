<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** ชื่อมหาวิทยาลัยของนักศึกษาฝึกงาน · ฟอร์มเพิ่มพนักงานมีช่องกรอกอยู่แล้วแต่ยังไม่มีที่เก็บ (25 ธ.ค. 2569) */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('employee_profiles', function (Blueprint $table) {
            $table->string('university_name', 150)->nullable()->after('nickname_en');
        });
    }

    public function down(): void
    {
        Schema::table('employee_profiles', function (Blueprint $table) {
            $table->dropColumn('university_name');
        });
    }
};
