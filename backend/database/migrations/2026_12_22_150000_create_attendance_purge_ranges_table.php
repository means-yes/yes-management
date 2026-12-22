<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ER: ATTENDANCE_PURGE_RANGE · ช่วงที่ Super admin ล้างข้อมูลการลงเวลา (Feature 4 · ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan AP8–AP10)
 * - แถวขาดงานทั้งวันคำนวณตอนเรียกจากการไม่มีการลงเวลา หลังล้างจึงกลายเป็นขาดงานทั้งช่วง ผู้ใช้เลือกให้ช่วงที่ล้างไม่นับขาดงาน
 * - company_id NULL = ทุกบริษัท · employee_ids NULL = ทุกคน · date_from NULL = ตั้งแต่แรก · date_to ไม่เกินวันที่ล้าง (วันหลังจากนั้นยังนับขาดงานตามปกติ)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('attendance_purge_ranges', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->nullable()->constrained('companies')->cascadeOnDelete();
            $table->json('employee_ids')->nullable();
            $table->date('date_from')->nullable();
            $table->date('date_to');
            $table->foreignId('purged_by')->nullable()->constrained('users')->nullOnDelete();
            $table->dateTime('purged_at');

            $table->index('date_to');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('attendance_purge_ranges');
    }
};
