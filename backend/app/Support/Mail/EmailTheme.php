<?php

namespace App\Support\Mail;

use App\Models\Company;

/**
 * ตัวเลือกปรับแต่งอีเมลส่งออกรายบริษัท (Feature 2 · ผู้ใช้สั่ง 24 ธ.ค. 2569 · test-plan EB10–EB13)
 * คอลัมน์ใดเป็น NULL ใช้ค่าเริ่มต้นของแม่แบบ · ค่าทุกตัวต้องตรงกับ emailTheme.js ฝั่ง Frontend
 */
class EmailTheme
{
    /** สีเริ่มต้นเมื่อบริษัทยังไม่ตั้งสี */
    public const DEFAULT_COLOR = '#F11712';

    /** รับเฉพาะ #RRGGBB เพราะค่าถูกใส่ใน style ของอีเมล */
    public const COLORS = [
        'email_button_color', 'email_button_text_color', 'email_header_text_color', 'email_background_color', 'email_text_color',
    ];

    public const CHOICES = [
        'email_header_align' => ['left', 'center', 'right'],
        'email_header_content' => ['logo', 'name', 'both'],
        'email_logo_size' => ['small', 'medium', 'large'],
        'email_button_shape' => ['square', 'rounded', 'pill'],
        'email_button_width' => ['auto', 'full'],
        'email_font_size' => ['small', 'medium', 'large'],
        'email_contact' => ['hide', 'show'],
    ];

    /** ช่องข้อความ => ความยาวสูงสุด */
    public const TEXTS = ['email_sender_name' => 100, 'email_signature' => 500, 'email_footer_text' => 500];

    /** @return list<string> */
    public static function fields(): array
    {
        return [...self::COLORS, ...array_keys(self::CHOICES), ...array_keys(self::TEXTS)];
    }

    /**
     * ค่าที่แม่แบบใช้จริง · แปลงตัวเลือกเป็นตัวเลขที่นี่ ไม่นำค่าจากฐานข้อมูลไปใส่ใน style โดยตรง
     *
     * @return array<string, mixed>
     */
    public static function resolve(?Company $company): array
    {
        $primary = $company?->email_primary_color ?? self::DEFAULT_COLOR;

        return [
            'headerColor' => $primary,
            'headerTextColor' => $company?->email_header_text_color ?? '#ffffff',
            'buttonColor' => $company?->email_button_color ?? $primary,
            'buttonTextColor' => $company?->email_button_text_color ?? '#ffffff',
            'backgroundColor' => $company?->email_background_color ?? '#f4f5f7',
            'textColor' => $company?->email_text_color ?? '#1f2937',
            'align' => match ($company?->email_header_align) {
                'left' => 'left',
                'right' => 'right',
                default => 'center',
            },
            'headerContent' => match ($company?->email_header_content) {
                'name' => 'name',
                'logo' => 'logo',
                default => 'both',
            },
            'logoBox' => match ($company?->email_logo_size) {
                'small' => [100, 26],
                'large' => [220, 60],
                default => [140, 36],
            },
            'buttonRadius' => match ($company?->email_button_shape) {
                'square' => 0,
                'pill' => 24,
                default => 6,
            },
            'buttonFull' => $company?->email_button_width === 'full',
            'fontSize' => match ($company?->email_font_size) {
                'small' => 14,
                'large' => 17,
                default => 15,
            },
            'signature' => $company?->email_signature,
            'footerText' => $company?->email_footer_text,
            'contact' => $company?->email_contact === 'show'
                ? array_values(array_filter([$company->address, implode(' · ', array_filter([$company->phone, $company->email]))]))
                : [],
        ];
    }
}
