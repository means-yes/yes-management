<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * EMPLOYEE_ORG (Feature 3, 4) เพิ่ม require_attendance: พนักงานต้องลงเวลาเข้า-ออกงานหรือไม่ (ผู้ดูแลโครงการตัดสิน 17 ธ.ค. 2569)
 * true = ต้องลงเวลา (ค่าเริ่มต้น พนักงานเดิมทุกคนยังต้องลงเวลาเหมือนเดิม) · false = ยกเว้นการลงเวลา
 * Work From Home (work_place = wfh) ไม่ต้องลงเวลาเสมอ ไม่ว่าค่านี้เป็นอะไร (EmployeeOrg::requiresAttendance)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('employee_orgs', function (Blueprint $table) {
            $table->boolean('require_attendance')->default(true)->after('work_place');
        });
    }

    public function down(): void
    {
        Schema::table('employee_orgs', function (Blueprint $table) {
            $table->dropColumn('require_attendance');
        });
    }
};
