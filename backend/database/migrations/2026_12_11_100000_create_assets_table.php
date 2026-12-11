<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ER: ASSET (Feature 10) · ทะเบียนทรัพย์สินของบริษัท เลขประจำ (asset_code) ใช้สร้าง QR
 * assigned_at และค่าของ type มาจาก er-diagram.md จ.1 ข้อ A7 (ทีมรับเมื่อ 11 ธ.ค. 2569)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('assets', function (Blueprint $table) {
            $table->id();
            $table->string('asset_code', 30)->unique();
            $table->foreignId('company_id')->constrained('companies');
            // ผู้ถือครอง · NULL = อยู่คลัง
            $table->foreignId('holder_id')->nullable()->constrained('employees')->nullOnDelete();
            $table->string('name', 150);
            // laptop / monitor / tablet / accessory
            $table->string('type', 20);
            // available / in_use / repair / retired
            $table->string('status', 20);
            $table->string('condition', 255);
            $table->date('warranty_end')->nullable();
            // วันที่รับมอบให้ผู้ถือครองปัจจุบัน
            $table->date('assigned_at')->nullable();
            $table->timestamps();

            $table->index(['company_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('assets');
    }
};
