<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** EMPLOYEE_ADDRESS (Feature 3 ฟอร์มหน้า 2) · 1 คนมีได้ 2 แถว: registered (ทะเบียนบ้าน) และ current (ปัจจุบัน) */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('employee_addresses', function (Blueprint $table) {
            $table->id();
            $table->foreignId('employee_id')->constrained('employees')->cascadeOnDelete();
            $table->string('address_type', 20);
            $table->string('country', 100);
            $table->text('address_line');
            $table->string('subdistrict', 100);
            $table->string('district', 100);
            $table->string('province', 100);
            $table->string('postal_code', 20);
            $table->timestamps();

            $table->unique(['employee_id', 'address_type']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('employee_addresses');
    }
};
