<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Feature 11 · การแจ้งเตือน (ADR-0008 · ผู้ใช้สั่ง 24 ธ.ค. 2569)
 * กติกาของบริษัทเดิมและบริษัทใหม่สร้างจาก NotificationSeeder::DEFAULTS เมื่ออ่านครั้งแรก (NotificationSetting::rule)
 * จึงไม่ต้องเติมแถวที่นี่ แม้โปรดักชันไม่รัน seeder
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('notification_settings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->cascadeOnDelete();
            $table->string('event', 40);
            $table->json('recipient_roles');
            $table->unsignedSmallInteger('lead_time')->nullable();
            $table->boolean('enabled')->default(true);
            $table->json('channels');
            $table->timestamps();
            $table->unique(['company_id', 'event']);
        });

        Schema::create('notification_channels', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->cascadeOnDelete();
            $table->string('channel', 20);
            $table->boolean('enabled')->default(false);
            $table->string('target', 20)->default('group');
            $table->text('access_token')->nullable(); // เข้ารหัสด้วย cast encrypted
            $table->string('destination_id', 50)->nullable();
            $table->timestamps();
            $table->unique(['company_id', 'channel']);
        });

        Schema::create('notifications', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->cascadeOnDelete();
            $table->foreignId('setting_id')->nullable()->constrained('notification_settings')->nullOnDelete();
            // ผู้รับ · NULL = ส่งเข้าช่องของบริษัท
            $table->foreignId('user_id')->nullable()->constrained()->cascadeOnDelete();
            // พนักงานในเรื่องที่แจ้ง · ลบพนักงานถาวรแล้วชื่อในหัวข้อต้องหายไปด้วย
            $table->foreignId('employee_id')->nullable()->constrained()->cascadeOnDelete();
            $table->string('event', 40);
            $table->string('channel', 20)->default('email');
            $table->string('subject');
            $table->string('ref_type', 50)->nullable();
            $table->unsignedBigInteger('ref_id')->nullable();
            $table->string('status', 20)->default('queued');
            $table->string('error', 100)->nullable();
            $table->string('dedupe_key', 150)->nullable()->unique();
            $table->timestamp('sent_at')->nullable();
            $table->timestamps();
            $table->index(['company_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('notifications');
        Schema::dropIfExists('notification_channels');
        Schema::dropIfExists('notification_settings');
    }
};
