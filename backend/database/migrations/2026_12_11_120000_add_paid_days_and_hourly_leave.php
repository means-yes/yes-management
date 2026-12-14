<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * ลาแบบรับ/ไม่รับค่าจ้าง และลารายชั่วโมง (Feature 5, 6, 14 · ทีมตกลง 11 ธ.ค. 2569 แทนการตัดสินใจ B3 เดิม)
 * - LEAVE_TYPE.default_days = วันลาที่ได้รับค่าจ้างต่อปี (โควตาเดิม) · max_days = วันลาสูงสุดต่อปีรวมไม่รับค่าจ้าง (NULL = ไม่จำกัด)
 *   แถวเดิมตั้ง max_days = default_days เพื่อคงพฤติกรรมเดิม (ไม่มีลาไม่รับค่าจ้าง) จนกว่า Super admin จะแก้
 * - LEAVE_REQUEST: period เพิ่ม hourly (start_time, end_time, hours) · paid_days / unpaid_days แยกวันรับและไม่รับค่าจ้าง
 *   days, paid_days, unpaid_days และ LEAVE_QUOTA.used_days เก็บทศนิยม 3 ตำแหน่ง เพราะลารายชั่วโมงหักเป็นเศษของวัน (เช่น 1 ชม. ÷ 8 = 0.125)
 * - SYSTEM_SETTING.leave_hours_per_day: ชั่วโมงทำงานต่อวันที่ใช้แปลงลารายชั่วโมงเป็นวัน (ค่าเริ่มต้นอยู่ใน seed)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('leave_types', function (Blueprint $table) {
            $table->decimal('max_days', 5, 1)->nullable()->after('default_days');
        });
        DB::table('leave_types')->update(['max_days' => DB::raw('default_days')]);

        Schema::table('leave_requests', function (Blueprint $table) {
            $table->time('start_time')->nullable()->after('period');
            $table->time('end_time')->nullable()->after('start_time');
            $table->decimal('hours', 4, 1)->nullable()->after('end_time');
            $table->decimal('days', 7, 3)->nullable()->change();
            $table->decimal('paid_days', 7, 3)->nullable()->after('days');
            $table->decimal('unpaid_days', 7, 3)->nullable()->after('paid_days');
        });

        Schema::table('leave_quotas', function (Blueprint $table) {
            $table->decimal('used_days', 7, 3)->default(0)->change();
        });

        Schema::table('system_settings', function (Blueprint $table) {
            $table->decimal('leave_hours_per_day', 3, 1)->nullable()->after('half_day_split');
        });
    }

    public function down(): void
    {
        Schema::table('system_settings', function (Blueprint $table) {
            $table->dropColumn('leave_hours_per_day');
        });
        Schema::table('leave_quotas', function (Blueprint $table) {
            $table->decimal('used_days', 5, 1)->default(0)->change();
        });
        Schema::table('leave_requests', function (Blueprint $table) {
            $table->dropColumn(['start_time', 'end_time', 'hours', 'paid_days', 'unpaid_days']);
            $table->decimal('days', 5, 1)->nullable()->change();
        });
        Schema::table('leave_types', function (Blueprint $table) {
            $table->dropColumn('max_days');
        });
    }
};
