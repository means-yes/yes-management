<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ER: FEEDBACK_POST · กระทู้ในกระดานข้อเสนอแนะ (Feature 15 · ผู้ดูแลโครงการตัดสิน 17 ธ.ค. 2569)
 * - กระดานเดียวใช้ร่วมกันทั้ง 2 บริษัท (ข้อยกเว้นของ ADR-0006 ชั้นที่ 2) ทุก role ตั้งกระทู้ได้
 * - Super admin, Admin และ HR เปลี่ยนสถานะ ปักหมุด และลบกระทู้ของผู้อื่นได้
 * - author_id เป็นค่าว่างเมื่อบัญชีผู้เขียนถูกลบถาวร (กระทู้และคำตอบของผู้อื่นยังอยู่)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('feedback_posts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('author_id')->nullable()->constrained('users')->nullOnDelete();
            // bug / feature / ui / general
            $table->string('category', 20);
            // open / in_progress / resolved / closed
            $table->string('status', 20)->default('open');
            $table->boolean('is_pinned')->default(false);
            $table->string('title', 200);
            $table->text('body');
            $table->timestamps();

            $table->index(['is_pinned', 'created_at']);
            $table->index('status');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('feedback_posts');
    }
};
