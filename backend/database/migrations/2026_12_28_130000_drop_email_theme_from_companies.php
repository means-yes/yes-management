<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ER: COMPANY · ยกเลิกธีมอีเมลรายบริษัท ทุกบริษัทใช้แม่แบบกลางแบบเดียว ปรับได้เฉพาะโลโก้ (Feature 2 · ผู้ใช้สั่ง 28 ธ.ค. 2569 · test-plan EB15)
 * - ลบ email_primary_color และ 15 คอลัมน์จาก 2026_12_24_130000 พร้อมค่าที่เก็บไว้ · ตาราง company_logos คงเดิม
 * - down() สร้างคอลัมน์คืนเป็น NULL เท่านั้น ค่าที่ถูกลบกู้คืนไม่ได้
 */
return new class extends Migration
{
    private const COLORS = ['email_button_color', 'email_button_text_color', 'email_header_text_color', 'email_background_color', 'email_text_color'];

    private const CHOICES = ['email_header_align', 'email_header_content', 'email_logo_size', 'email_button_shape', 'email_button_width', 'email_font_size', 'email_contact'];

    public function up(): void
    {
        Schema::table('companies', function (Blueprint $table) {
            $table->dropColumn(['email_primary_color', ...self::COLORS, ...self::CHOICES, 'email_sender_name', 'email_signature', 'email_footer_text']);
        });
    }

    public function down(): void
    {
        Schema::table('companies', function (Blueprint $table) {
            $table->string('email_primary_color', 7)->nullable()->after('email');
            foreach (self::COLORS as $column) {
                $table->string($column, 7)->nullable();
            }
            foreach (self::CHOICES as $column) {
                $table->string($column, 10)->nullable();
            }
            $table->string('email_sender_name', 100)->nullable();
            $table->string('email_signature', 500)->nullable();
            $table->string('email_footer_text', 500)->nullable();
        });
    }
};
