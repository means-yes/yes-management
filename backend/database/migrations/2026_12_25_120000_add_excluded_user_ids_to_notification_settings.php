<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Feature 11 · ปิดการส่งรายบุคคลแยกตามเหตุการณ์ (ผู้ใช้สั่ง 25 ธ.ค. 2569) · NULL = ไม่ปิดผู้ใด */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('notification_settings', function (Blueprint $table) {
            $table->json('excluded_user_ids')->nullable()->after('recipient_roles');
        });
    }

    public function down(): void
    {
        Schema::table('notification_settings', function (Blueprint $table) {
            $table->dropColumn('excluded_user_ids');
        });
    }
};
