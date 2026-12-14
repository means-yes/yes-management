<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * EMPLOYEE_ORG (Feature 3, 4) เพิ่ม work_place: สถานที่ทำงานของพนักงาน (ทีมตกลง 11 ธ.ค. 2569)
 * office = บริษัทที่สังกัด (ค่าเริ่มต้น · check in ต้องผ่าน IP + GPS + รัศมีของจุดลงเวลาบริษัท)
 * wfh = Work From Home (check in ไม่ตรวจจุดลงเวลา แต่ยังคิดสายตามกติกาเดิม)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('employee_orgs', function (Blueprint $table) {
            $table->string('work_place', 10)->default('office')->after('location_id');
        });
    }

    public function down(): void
    {
        Schema::table('employee_orgs', function (Blueprint $table) {
            $table->dropColumn('work_place');
        });
    }
};
