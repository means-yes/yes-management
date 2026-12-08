<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** HOLIDAY_CALENDAR (Feature 9) · ปฏิทินวันหยุดรายปี 1 บริษัทมีได้หลายปฏิทินต่อปี · status = draft / active / archived */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('holiday_calendars', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained('companies');
            $table->string('name');
            $table->unsignedSmallInteger('year');
            $table->string('status', 20);
            $table->string('source_file')->nullable();
            $table->timestamps();

            $table->unique(['company_id', 'name', 'year']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('holiday_calendars');
    }
};
