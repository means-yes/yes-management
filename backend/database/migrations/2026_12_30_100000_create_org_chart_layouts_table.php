<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ORG_CHART_LAYOUT · การจัดแผนผังองค์กรเองของแต่ละบริษัท (Feature 2 · ผู้ใช้สั่ง 30 ธ.ค. 2569)
 * เก็บเฉพาะส่วนที่ต่างจากแผนผังอัตโนมัติ ใช้แสดงผลเท่านั้น ไม่กระทบทีม หัวหน้าทีม role และผู้อนุมัติจริง
 * version เพิ่มทุกครั้งที่บันทึกหรือคืนค่า ใช้กันการบันทึกทับกัน
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('org_chart_layouts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->unique()->constrained('companies')->cascadeOnDelete();
            $table->json('layout');
            $table->unsignedInteger('version')->default(0);
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('org_chart_layouts');
    }
};
