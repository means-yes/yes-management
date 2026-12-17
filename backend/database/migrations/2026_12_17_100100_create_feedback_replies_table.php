<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ER: FEEDBACK_REPLY · คำตอบในกระทู้ข้อเสนอแนะ (Feature 15 · 17 ธ.ค. 2569)
 * ลบกระทู้แล้วคำตอบทั้งหมดถูกลบตาม (ลบจริง · บันทึกเนื้อหาที่ถูกลบใน AUDIT_LOG)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('feedback_replies', function (Blueprint $table) {
            $table->id();
            $table->foreignId('feedback_post_id')->constrained('feedback_posts')->cascadeOnDelete();
            $table->foreignId('author_id')->nullable()->constrained('users')->nullOnDelete();
            $table->text('body');
            $table->timestamps();

            $table->index(['feedback_post_id', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('feedback_replies');
    }
};
