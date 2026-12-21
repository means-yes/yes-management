<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * ER: FEEDBACK_POST_READ · บัญชีใดเปิดอ่านกระทู้ข้อเสนอแนะใดแล้ว (Feature 15 · ผู้ใช้สั่ง 21 ธ.ค. 2569)
 * - ตัวเลขบนเมนูข้อเสนอแนะนับเฉพาะกระทู้สถานะ open ที่บัญชีนั้นยังไม่เคยเปิดอ่าน · อ่านครั้งเดียวไม่นับอีกแม้มีคำตอบใหม่
 * - กระทู้ที่มีอยู่ก่อน migration นี้ถือว่าทุกบัญชีที่มีอยู่อ่านแล้ว (ผู้ใช้เลือก) ตัวเลขจึงเริ่มที่ 0
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('feedback_post_reads', function (Blueprint $table) {
            $table->id();
            $table->foreignId('feedback_post_id')->constrained('feedback_posts')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->dateTime('read_at');

            $table->unique(['user_id', 'feedback_post_id']);
        });

        DB::statement(
            'INSERT INTO feedback_post_reads (feedback_post_id, user_id, read_at) SELECT p.id, u.id, ? FROM feedback_posts p CROSS JOIN users u',
            [now()->format('Y-m-d H:i:s')],
        );
    }

    public function down(): void
    {
        Schema::dropIfExists('feedback_post_reads');
    }
};
