<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// ER: OFFICE_LOCATION (หมวด A) · จุด check in ตรวจด้วย IP สาธารณะ + พิกัด GPS + รัศมี (Feature 2 ตั้งค่า, Feature 4 ใช้ตรวจ)
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('office_locations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained('companies');
            $table->string('name');
            // ชื่อ Wi-Fi เป็นป้ายกำกับเท่านั้น เพราะเบราว์เซอร์อ่านชื่อ Wi-Fi ไม่ได้ จึงไม่ใช้ตรวจ
            $table->string('wifi_name')->nullable();
            // IPv6 ยาวสุด 45 ตัวอักษร
            $table->string('wifi_ip', 45);
            $table->decimal('latitude', 10, 7);
            $table->decimal('longitude', 10, 7);
            // ER: DEFAULT 100 · Super admin แก้ได้ และ Feature 4 ต้องอ่านค่านี้จากฐานข้อมูลทุกครั้งที่ check in (test-plan C6)
            $table->unsignedInteger('radius_m')->default(100);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('office_locations');
    }
};
