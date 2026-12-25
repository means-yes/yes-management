<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** หมายเลขเครื่อง (S/N) ของทรัพย์สิน · หน้าจอมีช่องกรอกอยู่แล้วแต่ยังไม่มีที่เก็บ (25 ธ.ค. 2569) */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('assets', function (Blueprint $table) {
            $table->string('serial_number', 100)->nullable()->after('asset_code');
        });
    }

    public function down(): void
    {
        Schema::table('assets', function (Blueprint $table) {
            $table->dropColumn('serial_number');
        });
    }
};
