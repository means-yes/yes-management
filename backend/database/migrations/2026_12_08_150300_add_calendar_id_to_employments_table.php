<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** EMPLOYMENT.calendar_id (Feature 3 หน้า 3) ที่รอตาราง HOLIDAY_CALENDAR ของ Feature 9 · NULL ได้สำหรับพนักงานที่เพิ่มก่อนมีปฏิทิน */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('employments', function (Blueprint $table) {
            $table->foreignId('calendar_id')->nullable()->after('supervisor_id')->constrained('holiday_calendars');
        });
    }

    public function down(): void
    {
        Schema::table('employments', function (Blueprint $table) {
            $table->dropConstrainedForeignId('calendar_id');
        });
    }
};
