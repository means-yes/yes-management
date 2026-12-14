<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// ER: AUDIT_LOG (หมวด E) · หน้าประวัติระบบของ mockup แสดงข้อมูลก่อน–หลังแก้ บริษัท และเหตุผล
// บันทึกแล้วแก้หรือลบไม่ได้ (Immutable Log) จึงไม่มี updated_at
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('audit_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete(); // ผู้ดำเนินการ NULL = ระบบ
            $table->foreignId('company_id')->nullable()->constrained('companies')->nullOnDelete(); // บริษัทของข้อมูลที่ถูกแก้
            $table->string('action', 10); // create / update / delete
            $table->string('target_table', 50); // ชื่อตารางตาม ER เช่น USER_ACCOUNT
            $table->unsignedBigInteger('target_id');
            $table->json('old_values')->nullable();
            $table->json('new_values')->nullable();
            $table->text('reason')->nullable();
            $table->timestamp('acted_at')->useCurrent();

            $table->index(['target_table', 'target_id']);
            $table->index('acted_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('audit_logs');
    }
};
