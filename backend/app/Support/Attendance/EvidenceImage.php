<?php

namespace App\Support\Attendance;

/**
 * ย่อรูปหลักฐานก่อนเก็บ เพื่อลดพื้นที่ดิสก์ของเซิร์ฟเวอร์ (ผู้ใช้สั่ง 24 ธ.ค. 2569 · test-plan TC7–TC8)
 * ย่อไม่ได้หรือย่อแล้วไม่เล็กลง ให้เก็บต้นฉบับ เพื่อไม่ให้การย่อรูปทำให้ยื่นคำขอไม่ผ่าน
 */
class EvidenceImage
{
    /** ด้านยาวของรูปที่เก็บ (พิกเซล) ยกเว้นรูปแคบยาวซึ่งยึด MIN_SHORT_SIDE */
    private const MAX_SIDE = 1600;

    /** ด้านสั้นไม่ย่อต่ำกว่านี้ เพื่อให้ภาพหน้าจอแบบเลื่อนยาวยังอ่านข้อความได้ */
    private const MIN_SHORT_SIDE = 720;

    private const QUALITY = 80;

    /** GD ใช้ราว 5 ไบต์ต่อพิกเซลตอนคลายรูป */
    private const BYTES_PER_PIXEL = 5;

    /** รูปใหญ่กว่านี้ไม่คลาย กันไฟล์เล็กที่คลายออกแล้วกินหน่วยความจำมาก (มือถือ 48 ล้านพิกเซลยังย่อได้) */
    private const MAX_PIXELS = 50_000_000;

    /** memory_limit ระหว่างย่อรูป ค่าเดียวกับที่ README กำหนด */
    private const MEMORY_LIMIT = '512M';

    /** @return string|null รูป JPEG ที่ย่อแล้ว · null = ให้เก็บต้นฉบับ */
    public static function compress(string $bytes): ?string
    {
        $previousLimit = ini_get('memory_limit');
        if (self::limitBytes() < ini_parse_quantity(self::MEMORY_LIMIT)) {
            @ini_set('memory_limit', self::MEMORY_LIMIT);
        }

        try {
            $jpeg = self::toJpeg($bytes);
        } finally {
            @ini_set('memory_limit', $previousLimit);
        }

        return $jpeg !== null && strlen($jpeg) < strlen($bytes) ? $jpeg : null;
    }

    private static function toJpeg(string $bytes): ?string
    {
        [$width, $height] = @getimagesizefromstring($bytes) ?: [0, 0];
        $pixels = $width * $height;
        if ($pixels < 1 || $pixels > self::MAX_PIXELS) {
            return null;
        }
        $scale = min(1, max(self::MAX_SIDE / max($width, $height), self::MIN_SHORT_SIDE / min($width, $height)));
        $newWidth = max(1, (int) round($width * $scale));
        $newHeight = max(1, (int) round($height * $scale));

        // รูปต้นฉบับกับรูปใหม่อยู่ในหน่วยความจำพร้อมกัน
        $needed = ($pixels + $newWidth * $newHeight) * self::BYTES_PER_PIXEL;
        if (memory_get_usage() + $needed > self::limitBytes() * 0.9) {
            return null;
        }
        $source = @imagecreatefromstring($bytes);
        if ($source === false) {
            return null;
        }

        // พื้นขาวสำหรับรูปโปร่งใส เพราะ JPEG ไม่มีพื้นโปร่งใส
        $target = imagecreatetruecolor($newWidth, $newHeight);
        imagefill($target, 0, 0, imagecolorallocate($target, 255, 255, 255));
        imagecopyresampled($target, $source, 0, 0, 0, 0, $newWidth, $newHeight, $width, $height);
        unset($source);

        ob_start();
        imagejpeg(self::upright($target, self::orientation($bytes)), null, self::QUALITY);

        return ob_get_clean() ?: null;
    }

    /** หมุนตามค่า EXIF เพราะข้อมูลแฝงหายไปหลังสร้างรูปใหม่ รูปจากมือถือจะตะแคงหากไม่หมุนเอง */
    private static function upright(\GdImage $image, int $orientation): \GdImage
    {
        if (in_array($orientation, [2, 5, 7], true)) {
            imageflip($image, IMG_FLIP_HORIZONTAL);
        } elseif ($orientation === 4) {
            imageflip($image, IMG_FLIP_VERTICAL);
        }
        // imagerotate หมุนทวนเข็มนาฬิกา
        $angle = match ($orientation) {
            3 => 180,
            6, 7 => 270,
            5, 8 => 90,
            default => 0,
        };

        return $angle === 0 ? $image : (imagerotate($image, $angle, 0) ?: $image);
    }

    /** ค่า Orientation (1–8) จาก EXIF ของ JPEG · อ่านเองเพราะเซิร์ฟเวอร์ไม่ได้บังคับให้มี extension exif · ไม่มีค่า = 1 */
    private static function orientation(string $bytes): int
    {
        if (! str_starts_with($bytes, "\xFF\xD8")) {
            return 1;
        }
        for ($at = 2; $at + 4 <= strlen($bytes) && $bytes[$at] === "\xFF" && $bytes[$at + 1] !== "\xDA";) {
            $length = unpack('n', $bytes, $at + 2)[1];
            if ($bytes[$at + 1] === "\xE1" && substr($bytes, $at + 4, 6) === "Exif\0\0") {
                return self::orientationTag(substr($bytes, $at + 10, max(0, $length - 8)));
            }
            $at += 2 + $length;
        }

        return 1;
    }

    private static function orientationTag(string $tiff): int
    {
        if (strlen($tiff) < 10) {
            return 1;
        }
        [$short, $long] = str_starts_with($tiff, 'II') ? ['v', 'V'] : ['n', 'N'];
        $directory = unpack($long, $tiff, 4)[1];
        if ($directory + 2 > strlen($tiff)) {
            return 1;
        }
        $count = unpack($short, $tiff, $directory)[1];
        for ($i = 0; $i < $count; $i++) {
            $entry = $directory + 2 + $i * 12;
            if ($entry + 12 > strlen($tiff)) {
                break;
            }
            if (unpack($short, $tiff, $entry)[1] === 0x0112) {
                return unpack($short, $tiff, $entry + 8)[1];
            }
        }

        return 1;
    }

    private static function limitBytes(): int
    {
        $limit = ini_parse_quantity((string) ini_get('memory_limit'));

        return $limit > 0 ? $limit : PHP_INT_MAX;
    }
}
