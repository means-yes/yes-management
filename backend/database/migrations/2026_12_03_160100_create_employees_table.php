<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// ER: EMPLOYEE (หมวด B) · แกนกลางของพนักงาน ข้อมูลรายละเอียดอยู่ในตารางของ Feature 3
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('employees', function (Blueprint $table) {
            $table->id();
            // UNIQUE ทั้งระบบ ใช้ร่วมกัน 2 บริษัท และไม่นำรหัสของผู้ลาออกไปให้คนอื่น
            $table->string('employee_code', 10)->unique();
            $table->string('status', 20)->default('active'); // active / resigned
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('employees');
    }
};
