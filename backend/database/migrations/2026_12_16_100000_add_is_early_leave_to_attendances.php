<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * ผู้ดูแลโครงการตัดสิน 16 ธ.ค. 2569: check out ได้ทุกเวลาหลัง check in โดยไม่บังคับเหตุผล
 * - ATTENDANCE.is_early_leave: บันทึก ณ เวลาที่กด check out ว่าก่อนเวลาเลิกงานของบริษัท (SYSTEM_SETTING.work_end) หรือไม่
 *   เก็บค่าไว้ ไม่คำนวณย้อน เพื่อให้ประวัติไม่เปลี่ยนเมื่อ Super admin แก้เวลาเลิกงานภายหลัง (แบบเดียวกับ status สาย)
 * - early_leave_reason คงไว้เป็นเหตุผลที่ไม่บังคับ · แถวเดิมที่มีเหตุผล (กติกา 15 ธ.ค.) ถือว่าออกก่อนเวลา
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('attendances', function (Blueprint $table) {
            $table->boolean('is_early_leave')->default(false)->after('check_out');
        });

        DB::table('attendances')->whereNotNull('early_leave_reason')->update(['is_early_leave' => true]);
    }

    public function down(): void
    {
        Schema::table('attendances', function (Blueprint $table) {
            $table->dropColumn('is_early_leave');
        });
    }
};
