<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * APPROVAL_LOG (Feature 7) ตาม er-diagram.md หมวด D · ประวัติทุกขั้นของคำขอลา แก้เวลา และทรัพย์สิน
 * request_id ไม่มี FK constraint ตรง เพราะชี้ได้หลายตารางตาม request_type
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('approval_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('actor_id')->constrained('users');
            $table->string('request_type', 20);
            $table->unsignedBigInteger('request_id');
            $table->string('action', 20);
            $table->text('comment')->nullable();
            $table->timestamp('acted_at')->useCurrent();

            $table->index(['request_type', 'request_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('approval_logs');
    }
};
