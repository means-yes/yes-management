<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * APPROVAL_LOG.actor_id เป็น NULL ได้ และเป็น NULL เมื่อบัญชีผู้อนุมัติถูกลบ (Feature 3 ลบพนักงานถาวรโดย Super admin)
 * ประวัติที่ผู้ถูกลบเคยอนุมัติให้ผู้อื่นยังคงอยู่ แต่ไม่ระบุผู้อนุมัติ
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('approval_logs', function (Blueprint $table) {
            $table->dropForeign(['actor_id']);
        });
        Schema::table('approval_logs', function (Blueprint $table) {
            $table->unsignedBigInteger('actor_id')->nullable()->change();
            $table->foreign('actor_id')->references('id')->on('users')->nullOnDelete();
        });
    }

    public function down(): void
    {
        // แถวที่ไม่มีผู้อนุมัติย้อนกลับเป็นคอลัมน์ NOT NULL ไม่ได้ จึงลบออกก่อน
        DB::table('approval_logs')->whereNull('actor_id')->delete();

        Schema::table('approval_logs', function (Blueprint $table) {
            $table->dropForeign(['actor_id']);
        });
        Schema::table('approval_logs', function (Blueprint $table) {
            $table->unsignedBigInteger('actor_id')->nullable(false)->change();
            $table->foreign('actor_id')->references('id')->on('users');
        });
    }
};
