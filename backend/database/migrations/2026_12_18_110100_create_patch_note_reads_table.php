<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ER: PATCH_NOTE_READ · บัญชีใดอ่านรายการอัปเดตใดแล้ว (Feature 16 · ผู้ใช้เลือก 18 ธ.ค. 2569)
 * เก็บในฐานข้อมูลเพื่อให้ตัวเลขบนเมนูอัปเดตระบบตรงกันทุกเครื่องของบัญชีเดียวกัน
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('patch_note_reads', function (Blueprint $table) {
            $table->id();
            $table->foreignId('patch_note_id')->constrained('patch_notes')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->dateTime('read_at');

            $table->unique(['user_id', 'patch_note_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('patch_note_reads');
    }
};
