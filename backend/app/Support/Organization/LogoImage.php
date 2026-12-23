<?php

namespace App\Support\Organization;

/** สร้างไฟล์โลโก้ใหม่ก่อนเก็บ: ย่อขนาดให้อีเมลเบา และตัดข้อมูลแฝงในไฟล์ · PNG คงพื้นโปร่งใสไว้ */
class LogoImage
{
    /** ด้านที่ยาวที่สุดของโลโก้ที่เก็บ (พิกเซล) */
    private const MAX_SIDE = 480;

    /** @return array{mime: string, content: string}|null อ่านเป็นรูปไม่ได้ = null */
    public static function normalize(string $bytes): ?array
    {
        $mime = (@getimagesizefromstring($bytes) ?: [])['mime'] ?? null;
        $source = in_array($mime, ['image/png', 'image/jpeg'], true) ? @imagecreatefromstring($bytes) : false;
        if ($source === false) {
            return null;
        }

        $width = imagesx($source);
        $height = imagesy($source);
        $scale = min(1, self::MAX_SIDE / max($width, $height));
        $newWidth = max(1, (int) round($width * $scale));
        $newHeight = max(1, (int) round($height * $scale));

        $target = imagecreatetruecolor($newWidth, $newHeight);
        imagealphablending($target, false);
        imagesavealpha($target, true);
        imagecopyresampled($target, $source, 0, 0, 0, 0, $newWidth, $newHeight, $width, $height);

        ob_start();
        $mime === 'image/png' ? imagepng($target) : imagejpeg($target, null, 90);
        $content = ob_get_clean();

        return $content ? ['mime' => $mime, 'content' => $content] : null;
    }
}
