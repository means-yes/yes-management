<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Feature 2 + 4 (ตัดสินใจ 15 ธ.ค. 2569)
 * - OFFICE_LOCATION.require_ip / require_gps: เปิดปิดการตรวจ IP สาธารณะและพิกัด GPS แยกรายจุด ปิดได้ทั้งคู่ (จุดนั้น check in ได้จากทุกที่)
 *   ค่าเริ่มต้น true ทั้งคู่ จุดเดิมจึงตรวจทั้ง IP และ GPS เหมือนก่อน · เป็นสวิตช์ของ schema ไม่ใช่ค่ากติกาเชิงตัวเลข
 *   wifi_ip, latitude, longitude เป็น NULL ได้ เพราะจุดที่ปิดการตรวจนั้นไม่ต้องกรอก
 * - ATTENDANCE.early_leave_reason: check out ก่อนเวลาเลิกงานของบริษัทต้องกรอกเหตุผล (มีค่า = ออกก่อนเวลา) ไม่มีผลต่อสถานะสายหรือขาด
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('office_locations', function (Blueprint $table) {
            $table->boolean('require_ip')->default(true)->after('wifi_ip');
            $table->boolean('require_gps')->default(true)->after('longitude');
            $table->string('wifi_ip', 45)->nullable()->change();
            $table->decimal('latitude', 10, 7)->nullable()->change();
            $table->decimal('longitude', 10, 7)->nullable()->change();
        });

        Schema::table('attendances', function (Blueprint $table) {
            $table->text('early_leave_reason')->nullable()->after('check_out');
        });
    }

    public function down(): void
    {
        Schema::table('attendances', function (Blueprint $table) {
            $table->dropColumn('early_leave_reason');
        });

        Schema::table('office_locations', function (Blueprint $table) {
            $table->dropColumn(['require_ip', 'require_gps']);
        });
    }
};
