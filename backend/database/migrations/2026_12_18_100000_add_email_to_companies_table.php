<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// ER: COMPANY.email (ผู้ใช้สั่งเพิ่ม 18 ธ.ค. 2569) · ไม่บังคับกรอก บริษัทที่มีอยู่แล้วจึงเป็น NULL
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('companies', function (Blueprint $table) {
            $table->string('email')->nullable()->after('phone');
        });
    }

    public function down(): void
    {
        Schema::table('companies', function (Blueprint $table) {
            $table->dropColumn('email');
        });
    }
};
