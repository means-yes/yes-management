<?php

namespace App\Support\Mail;

use App\Models\Company;
use App\Models\CompanyLogo;
use Illuminate\Notifications\Messages\MailMessage;

/**
 * แม่แบบอีเมลกลางของระบบ ใช้โลโก้และสีหลักของบริษัท (Feature 2 · ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan EB6–EB9)
 * เรียกใน toMail() เท่านั้น เพื่อให้อีเมลที่รอใน queue ใช้ค่าล่าสุดตอนส่ง
 * หน้าตาต้องตรงกับตัวอย่างอีเมลใน CompaniesTab.jsx
 */
class BrandedMail
{
    /** สีเริ่มต้นเมื่อบริษัทยังไม่ตั้งสี ต้องตรงกับ DEFAULT_PREVIEW_COLOR ใน CompaniesTab.jsx */
    public const DEFAULT_COLOR = '#F11712';

    private const DEFAULT_NAME = 'Yes Web Management';

    private const LOGO_MAX_WIDTH = 140;

    private const LOGO_MAX_HEIGHT = 36;

    /** @param string|null $strip ข้อความแถบใต้หัวอีเมล · null = ไม่แสดงแถบ */
    public static function for(?Company $company, ?string $strip = null): MailMessage
    {
        return (new MailMessage)->view(['html' => 'mail.branded', 'text' => 'mail.branded-text'], [
            'brandName' => $company?->name ?? self::DEFAULT_NAME,
            'brandColor' => $company?->email_primary_color ?? self::DEFAULT_COLOR,
            'brandLogo' => self::logo($company),
            'strip' => $strip,
        ]);
    }

    /**
     * ฝังตัวรูปไปกับอีเมล (CID) เพราะ logo_url ต้อง login ก่อน และ Gmail ไม่แสดงรูปแบบ data URI
     * ส่ง width / height เป็นตัวเลขเพราะ Outlook ไม่รองรับ max-width / max-height
     *
     * @return array{content: string, mime: string, name: string, width: int, height: int}|null
     */
    private static function logo(?Company $company): ?array
    {
        $logo = $company !== null ? CompanyLogo::firstWhere('company_id', $company->id) : null;
        $size = $logo !== null ? @getimagesizefromstring($logo->content) : false;
        if ($size === false) {
            return null;
        }
        $scale = min(1, self::LOGO_MAX_WIDTH / $size[0], self::LOGO_MAX_HEIGHT / $size[1]);

        return [
            'content' => $logo->content,
            'mime' => $logo->mime,
            'name' => $logo->mime === 'image/png' ? 'logo.png' : 'logo.jpg',
            'width' => max(1, (int) round($size[0] * $scale)),
            'height' => max(1, (int) round($size[1] * $scale)),
        ];
    }
}
