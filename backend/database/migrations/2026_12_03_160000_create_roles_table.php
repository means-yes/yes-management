<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// ER: ROLE (หมวด B) · สิทธิ์ 5 แบบ ค่าคงที่ตั้งตอนติดตั้งระบบ (ดู RoleSeeder)
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('roles', function (Blueprint $table) {
            $table->id();
            $table->string('code', 20)->unique(); // SA / ADMIN / HR / LEAD / EMP
            $table->string('name');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('roles');
    }
};
