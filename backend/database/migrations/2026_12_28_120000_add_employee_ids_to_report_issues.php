<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * REPORT_ISSUE.employee_ids · พนักงานที่เลือกในชุด Performance รายบุคคล (ผู้ใช้สั่ง 28 ธ.ค. 2569 · test-plan MR19)
 * NULL = ทุกคนในขอบเขตรายงาน หรือไม่ได้เลือกชุดรายบุคคล
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('report_issues', function (Blueprint $table) {
            $table->json('employee_ids')->nullable()->after('sections');
        });
    }

    public function down(): void
    {
        Schema::table('report_issues', function (Blueprint $table) {
            $table->dropColumn('employee_ids');
        });
    }
};
