<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ER: COMPANY · ตัวเลือกปรับแต่งอีเมลส่งออกรายบริษัท (Feature 2 · ผู้ใช้สั่ง 24 ธ.ค. 2569 · test-plan EB10–EB13)
 * ทุกคอลัมน์เป็น NULL ได้ · NULL = ใช้ค่าเริ่มต้นของแม่แบบอีเมล (App\Support\Mail\EmailTheme)
 */
return new class extends Migration
{
    private const COLORS = ['email_button_color', 'email_button_text_color', 'email_header_text_color', 'email_background_color', 'email_text_color'];

    private const CHOICES = ['email_header_align', 'email_header_content', 'email_logo_size', 'email_button_shape', 'email_button_width', 'email_font_size', 'email_contact'];

    public function up(): void
    {
        Schema::table('companies', function (Blueprint $table) {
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

    public function down(): void
    {
        Schema::table('companies', function (Blueprint $table) {
            $table->dropColumn([...self::COLORS, ...self::CHOICES, 'email_sender_name', 'email_signature', 'email_footer_text']);
        });
    }
};
