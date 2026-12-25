<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * ผู้ยื่นแก้คำขอของตนเองก่อนอนุมัติขั้นแรก และแนบรูปในคำขอออกก่อนเวลา (ผู้ใช้สั่ง 25 ธ.ค. 2569)
 * - edited_at = เวลาที่ผู้ยื่นแก้หรือแนบไฟล์ล่าสุด แยกจาก updated_at ซึ่งเปลี่ยนเมื่ออนุมัติด้วย
 * - attachments แถวหนึ่งเป็นของใบลา คำขอแก้เวลา หรือคำขอออกก่อนเวลา อย่างใดอย่างหนึ่ง
 */
return new class extends Migration
{
    private const TABLES = ['leave_requests', 'time_corrections', 'early_leave_requests'];

    public function up(): void
    {
        foreach (self::TABLES as $name) {
            Schema::table($name, function (Blueprint $table) {
                $table->dateTime('edited_at')->nullable();
            });
        }

        Schema::table('attachments', function (Blueprint $table) {
            $table->foreignId('early_leave_request_id')->nullable()->after('time_correction_id')
                ->constrained('early_leave_requests')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        // แถวของคำขอออกก่อนเวลาไม่มีเจ้าของอื่น จึงต้องลบก่อนถอดคอลัมน์
        DB::table('attachments')->whereNotNull('early_leave_request_id')->delete();

        Schema::table('attachments', function (Blueprint $table) {
            $table->dropConstrainedForeignId('early_leave_request_id');
        });
        foreach (self::TABLES as $name) {
            Schema::table($name, function (Blueprint $table) {
                $table->dropColumn('edited_at');
            });
        }
    }
};
