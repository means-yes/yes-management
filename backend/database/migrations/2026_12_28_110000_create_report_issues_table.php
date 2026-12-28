<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * REPORT_ISSUE · ประวัติการออกรายงานรายเดือน (Feature 13 · ผู้ใช้กำหนด 28 ธ.ค. 2569 · test-plan MR10, MR11)
 * ออกซ้ำได้และเก็บทุกครั้ง จึงไม่มี UNIQUE ของเดือน · ไม่เก็บไฟล์ PDF
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('report_issues', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained('companies');
            $table->foreignId('team_id')->nullable()->constrained('teams')->nullOnDelete();
            $table->char('month', 7);
            $table->json('sections');
            $table->boolean('is_draft');
            $table->foreignId('issued_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('issued_at');
            $table->index(['company_id', 'month']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('report_issues');
    }
};
