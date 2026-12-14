<?php

namespace App\Support;

use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\URL;

/**
 * ลิงก์ยืนยันอีเมลและตั้งรหัสผ่านครั้งแรก (Feature 1)
 * - ใช้ signed URL ของ Laravel จึงไม่ต้องมีตารางเก็บ token เพิ่ม
 * - หมดอายุตาม config('auth.verification.expire') (ค่าเริ่มต้น 72 ชั่วโมง)
 * - ใช้ได้ครั้งเดียว: เมื่อตั้งรหัสแล้ว password ไม่เป็น NULL ลิงก์เดิมจึงถูกปฏิเสธ
 * - hash ผูกกับอีเมล ถ้าอีเมลเปลี่ยน ลิงก์เดิมใช้ไม่ได้
 */
class AccountSetupLink
{
    public const ROUTE = 'api.v1.auth.setup-password';

    /** @return array{user: int, hash: string, expires: int, signature: string} */
    public static function parameters(User $user): array
    {
        // absolute: false = ลงลายเซ็นเฉพาะ path ไม่รวมโดเมน เพราะลิงก์ถูกสร้างใน Queue worker (ใช้ APP_URL)
        // แต่ถูกตรวจในคำขอที่ผ่าน Vite หรือ NGINX ซึ่งโดเมนต่างกัน ถ้ารวมโดเมนลายเซ็นจะไม่ตรงกัน
        $signed = URL::temporarySignedRoute(
            self::ROUTE,
            now()->addMinutes((int) config('auth.verification.expire')),
            ['user' => $user->id, 'hash' => self::hash($user)],
            absolute: false,
        );
        parse_str((string) parse_url($signed, PHP_URL_QUERY), $query);

        return [
            'user' => $user->id,
            'hash' => self::hash($user),
            'expires' => (int) $query['expires'],
            'signature' => (string) $query['signature'],
        ];
    }

    /**
     * ลิงก์ไปหน้า React "ยืนยันอีเมลและตั้งรหัสผ่านครั้งแรก" (/verify-email)
     * หน้าจอรับค่าเป็น token เดียว จึงรวม 4 ค่าเป็น user.expires.hash.signature (ทุกค่าไม่มีจุดอยู่ในตัว)
     * หน้าจอแยกกลับเป็น 4 ค่าแล้วส่งที่ POST /api/v1/auth/setup-password
     */
    public static function frontendUrl(User $user): string
    {
        $p = self::parameters($user);

        return rtrim((string) config('app.frontend_url'), '/').'/verify-email?'.http_build_query([
            'token' => implode('.', [$p['user'], $p['expires'], $p['hash'], $p['signature']]),
            'email' => $user->email,
        ]);
    }

    /** ตรวจลายเซ็นและวันหมดอายุของค่าที่หน้า React ส่งกลับมา */
    public static function isValid(int $userId, string $hash, int $expires, string $signature): bool
    {
        if ($expires < now()->getTimestamp()) {
            return false;
        }

        $expected = URL::temporarySignedRoute(
            self::ROUTE,
            Carbon::createFromTimestamp($expires),
            ['user' => $userId, 'hash' => $hash],
            absolute: false,
        );
        parse_str((string) parse_url($expected, PHP_URL_QUERY), $query);

        return hash_equals((string) $query['signature'], $signature);
    }

    public static function hash(User $user): string
    {
        return sha1(mb_strtolower($user->email));
    }
}
