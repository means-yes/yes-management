<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ER: COMPANY, COMPANY_LOGO · โลโก้และสีหลักของอีเมลแยกรายบริษัท (Feature 2 · ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan EB1–EB9)
 * - email_primary_color NULL = ใช้สีเริ่มต้นของแม่แบบอีเมล
 * - โลโก้แยกตาราง เพราะแถว companies ถูกโหลดในหลายหน้า ไม่ควรพ่วงตัวรูปไปด้วย
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('companies', function (Blueprint $table) {
            $table->string('email_primary_color', 7)->nullable()->after('email');
        });

        Schema::create('company_logos', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->unique()->constrained('companies')->cascadeOnDelete();
            $table->string('version', 16);
            $table->string('mime', 20);
            $table->mediumText('content');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('company_logos');
        Schema::table('companies', function (Blueprint $table) {
            $table->dropColumn('email_primary_color');
        });
    }
};
