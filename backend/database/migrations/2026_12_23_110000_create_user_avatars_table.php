<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ER: USER_AVATAR · รูปโปรไฟล์ของบัญชี (Feature 1 · ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan AV1–AV4)
 * - 1 บัญชีมี 1 รูป · ลบบัญชีแล้วรูปถูกลบตาม
 * - content เก็บตัวรูปแบบเข้ารหัส (ย่อเป็น JPEG ไม่เกิน 512px แล้ว) จึงใช้ mediumText
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('user_avatars', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->unique()->constrained('users')->cascadeOnDelete();
            $table->string('version', 16);
            $table->mediumText('content');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('user_avatars');
    }
};
