<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ER: ASSET_REQUEST (Feature 10) · คำขอยืม คืน เปลี่ยน ให้ HR, Admin หรือ Super admin อนุมัติ
 * replacement_asset_id, returned_status, returned_condition มาจาก er-diagram.md จ.1 ข้อ A8 (ทีมรับเมื่อ 11 ธ.ค. 2569)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('asset_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('asset_id')->constrained('assets');
            $table->foreignId('employee_id')->constrained('employees')->cascadeOnDelete();
            $table->foreignId('approver_id')->nullable()->constrained('users')->nullOnDelete();
            // borrow / return / change (เปลี่ยน = คืนชิ้นเดิมแล้วยืมชิ้นใหม่)
            $table->string('type', 20);
            $table->text('reason');
            // pending / approved / rejected
            $table->string('status', 20);
            // ชิ้นใหม่ที่จ่ายแทน (คำขอเปลี่ยน)
            $table->foreignId('replacement_asset_id')->nullable()->constrained('assets')->nullOnDelete();
            // สถานะและสภาพของชิ้นที่รับคืน บันทึกตอนอนุมัติคืนหรือเปลี่ยน
            $table->string('returned_status', 20)->nullable();
            $table->string('returned_condition', 255)->nullable();
            $table->timestamps();

            $table->index(['asset_id', 'status']);
            $table->index(['employee_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('asset_requests');
    }
};
