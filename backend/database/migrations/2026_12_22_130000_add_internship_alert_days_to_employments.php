<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * จำนวนวันแจ้งเตือนก่อนครบฝึกงานรายคน (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan IN32, IN33)
 * EMPLOYMENT.internship_alert_days: NULL = ใช้ SYSTEM_SETTING.internship_alert_days ของบริษัท (อ่านตอนใช้งาน) · แถวเดิมเป็น NULL ทั้งหมด
 * แก้ได้ที่หน้าทดลองงาน แท็บนักศึกษาฝึกงาน (PUT /api/v1/probations/internships/{employee})
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('employments', function (Blueprint $table) {
            $table->unsignedSmallInteger('internship_alert_days')->nullable()->after('internship_end_mode');
        });
    }

    public function down(): void
    {
        Schema::table('employments', function (Blueprint $table) {
            $table->dropColumn('internship_alert_days');
        });
    }
};
