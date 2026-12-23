<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * รูปหลักฐานของคำขอแก้เวลา (Feature 4 · ผู้ใช้สั่ง 23 ธ.ค. 2569) ใช้ตาราง ATTACHMENT ร่วมกับใบลา
 * แถวหนึ่งเป็นของใบลา (leave_request_id) หรือคำขอแก้เวลา (time_correction_id) อย่างใดอย่างหนึ่ง
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('attachments', function (Blueprint $table) {
            $table->unsignedBigInteger('leave_request_id')->nullable()->change();
            $table->foreignId('time_correction_id')->nullable()->after('leave_request_id')
                ->constrained('time_corrections')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        // แถวของคำขอแก้เวลาไม่มี leave_request_id จึงต้องลบก่อนคืนเป็น NOT NULL
        DB::table('attachments')->whereNull('leave_request_id')->delete();

        Schema::table('attachments', function (Blueprint $table) {
            $table->dropConstrainedForeignId('time_correction_id');
        });
        Schema::table('attachments', function (Blueprint $table) {
            $table->unsignedBigInteger('leave_request_id')->nullable(false)->change();
        });
    }
};
