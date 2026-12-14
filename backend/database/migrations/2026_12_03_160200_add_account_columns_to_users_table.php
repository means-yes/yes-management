<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// ER: USER_ACCOUNT ใช้ตาราง users ของ Laravel (ADR-0003)
// - ชื่อพนักงานอยู่ใน EMPLOYEE_PROFILE จึงตัด name ออก
// - password เป็น NULL จนกว่าพนักงานจะตั้งรหัสผ่านจากลิงก์ในอีเมล
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('name');
        });

        Schema::table('users', function (Blueprint $table) {
            $table->foreignId('employee_id')->after('id')->unique()->constrained('employees');
            $table->foreignId('role_id')->after('employee_id')->constrained('roles');
            $table->string('password')->nullable()->change();
            $table->boolean('is_active')->default(true)->after('password');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropConstrainedForeignId('role_id');
            $table->dropConstrainedForeignId('employee_id');
            $table->dropColumn('is_active');
            $table->string('password')->nullable(false)->change();
            $table->string('name')->after('id')->default('');
        });
    }
};
