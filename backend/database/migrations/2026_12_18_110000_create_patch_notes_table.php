<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ER: PATCH_NOTE · รายการอัปเดตระบบ (Feature 16 · ผู้ใช้สั่งเพิ่ม 18 ธ.ค. 2569)
 * - ใช้ร่วมกันทั้ง 2 บริษัท (ข้อยกเว้นของ ADR-0006 ชั้นที่ 2) จึงไม่มี company_id
 * - audience: personal = ทุก role เห็น · admin = เฉพาะ Super admin, Admin และ HR เห็น
 * - Super admin เพิ่ม แก้ และลบในระบบได้ · ทีมพัฒนาเพิ่มผ่าน PatchNoteSeeder โดยใช้ slug กันรายการซ้ำ
 * - published_at ในอนาคต = ตั้งเวลาไว้ ผู้ใช้ทั่วไปยังไม่เห็นจนถึงเวลานั้น
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('patch_notes', function (Blueprint $table) {
            $table->id();
            // รหัสของรายการที่ทีมพัฒนาเพิ่มผ่าน seeder (รายการที่เพิ่มในระบบเป็น NULL)
            $table->string('slug', 100)->nullable()->unique();
            // personal / admin
            $table->string('audience', 20);
            // feature / improvement / fix
            $table->string('type', 20);
            // เมนูที่เกี่ยวข้อง ค่าตาม PatchNote::MENUS
            $table->string('menu', 30);
            $table->string('title', 200);
            // รายการที่แก้หรือเพิ่ม 1 บรรทัดต่อ 1 ข้อ
            $table->text('body');
            $table->dateTime('published_at');
            $table->foreignId('author_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['audience', 'published_at']);
            $table->index('published_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('patch_notes');
    }
};
