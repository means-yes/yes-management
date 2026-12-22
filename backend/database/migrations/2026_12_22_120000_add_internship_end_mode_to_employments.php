<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * กำหนดวันสิ้นสุดการฝึกงานเองได้ (ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan IN26–IN30)
 * EMPLOYMENT.internship_end_mode: auto = วันเริ่ม + SYSTEM_SETTING.internship_days (เหมือนเดิม)
 * custom = HR เลือกวันสิ้นสุดเอง · วันสิ้นสุดว่าง = ยังไม่ทราบ (ไม่คำนวณให้ ไม่แจ้งเตือน)
 * แถวเดิมเป็น auto ทั้งหมด จึงทำงานเหมือนเดิม (auto + วันสิ้นสุดว่าง = แถวเก่าที่ระบบคำนวณให้)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('employments', function (Blueprint $table) {
            $table->string('internship_end_mode', 10)->default('auto')->after('internship_end_date');
        });
    }

    public function down(): void
    {
        Schema::table('employments', function (Blueprint $table) {
            $table->dropColumn('internship_end_mode');
        });
    }
};
