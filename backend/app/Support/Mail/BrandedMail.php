<?php

namespace App\Support\Mail;

use App\Models\Company;
use App\Models\CompanyLogo;
use Illuminate\Notifications\Messages\MailMessage;

/**
 * แม่แบบอีเมลกลางของระบบ ใช้โลโก้และสีหลักของบริษัท (Feature 2 · ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan EB6–EB9)
 * เรียกใน toMail() เท่านั้น เพื่อให้อีเมลที่รอใน queue ใช้ค่าล่าสุดตอนส่ง
 * หน้าตาต้องตรงกับตัวอย่างอีเมลใน EmailPreview.jsx
 */
class BrandedMail
{
    private const DEFAULT_NAME = 'Yes Attendance';

    /**
     * @param string|null $strip ข้อความแถบ/ป้ายหมวดหมู่ใต้หัวอีเมล · null = ไม่แสดง
     * @param array{preheader?: string|null, badge?: string|null, statusLabel?: string|null, statusColor?: string|null, headline?: string|null, subheadline?: string|null} $meta
     */
    public static function for(?Company $company, ?string $strip = null, array $meta = []): MailMessage
    {
        $brand = EmailTheme::resolve($company);
        $mail = (new MailMessage)->view(['html' => 'mail.branded', 'text' => 'mail.branded-text'], [
            'brandName' => $company?->name ?? self::DEFAULT_NAME,
            'brandLogo' => $brand['headerContent'] === 'name' ? null : self::logo($company, ...$brand['logoBox']),
            'brand' => $brand,
            'strip' => $strip,
            'meta' => $meta,
        ]);

        // เปลี่ยนเฉพาะชื่อผู้ส่ง ที่อยู่อีเมลยังเป็นบัญชี SMTP ของระบบ
        return $company?->email_sender_name !== null
            ? $mail->from(config('mail.from.address'), $company->email_sender_name)
            : $mail;
    }

    /**
     * ฝังตัวรูปไปกับอีเมล (CID) เพราะ logo_url ต้อง login ก่อน และ Gmail ไม่แสดงรูปแบบ data URI
     * ส่ง width / height เป็นตัวเลขเพราะ Outlook ไม่รองรับ max-width / max-height
     *
     * บริษัทที่ยังไม่มีโลโก้ใช้โลโก้ Yes Attendance (ผู้ใช้สั่ง 24 ธ.ค. 2569)
     *
     * @return array{content: string, mime: string, name: string, width: int, height: int}
     */
    private static function logo(?Company $company, int $maxWidth, int $maxHeight): array
    {
        $logo = $company !== null ? CompanyLogo::firstWhere('company_id', $company->id) : null;
        $content = $logo?->content;
        $size = $content !== null ? @getimagesizefromstring($content) : false;
        if ($size === false) {
            $content = file_get_contents(resource_path('images/yes-attendance.png'));
            $size = getimagesizefromstring($content);
            $logo = null;
        }
        $scale = min(1, $maxWidth / $size[0], $maxHeight / $size[1]);
        $mime = $logo?->mime ?? 'image/png';

        return [
            'content' => $content,
            'mime' => $mime,
            'name' => $mime === 'image/png' ? 'logo.png' : 'logo.jpg',
            'width' => max(1, (int) round($size[0] * $scale)),
            'height' => max(1, (int) round($size[1] * $scale)),
        ];
    }
}
