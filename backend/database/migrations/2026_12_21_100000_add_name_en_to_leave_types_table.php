<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * LEAVE_TYPE (Feature 14) · เพิ่มชื่อภาษาอังกฤษ (name_en, nullable)
 * หน้าตั้งค่ามีช่อง "ชื่อภาษาอังกฤษ" และหน้าจอโหมด EN อ่านค่านี้ แต่เดิมไม่มีคอลัมน์เก็บ ทำให้บันทึกแล้วค่าหาย (ผู้ใช้แจ้ง 21 ธ.ค. 2569)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('leave_types', function (Blueprint $table) {
            $table->string('name_en', 100)->nullable()->after('name');
        });
    }

    public function down(): void
    {
        Schema::table('leave_types', function (Blueprint $table) {
            $table->dropColumn('name_en');
        });
    }
};
