<?php

namespace App\Support\Mail;

/**
 * หน้าตากลางของอีเมลส่งออก ทุกบริษัทใช้แบบเดียวกัน (Feature 2 · ผู้ใช้สั่ง 28 ธ.ค. 2569 · test-plan EB15)
 * ปรับรายบริษัทได้เฉพาะโลโก้ (BrandedMail) · ค่าทุกตัวต้องตรงกับ emailTheme.js ฝั่ง Frontend
 */
class EmailTheme
{
    public const BASE = [
        'headerColor' => '#F11712',
        'headerTextColor' => '#ffffff',
        'buttonColor' => '#F11712',
        'buttonTextColor' => '#ffffff',
        'backgroundColor' => '#f4f5f7',
        'textColor' => '#1f2937',
        // กว้าง × สูง สูงสุดของโลโก้ (พิกเซล)
        'logoBox' => [140, 36],
        'buttonRadius' => 6,
        'fontSize' => 15,
    ];
}
