<?php

namespace App\Support\Employees;

use Illuminate\Support\Str;

/**
 * เลขบัตรประชาชน หนังสือเดินทาง และใบขับขี่: จัดรูปแบบ ตรวจซ้ำผ่าน HMAC และปิดบังก่อนส่งออก
 * คีย์ HMAC แยกจากคีย์เข้ารหัสโดย derive จาก APP_KEY ด้วยชื่อวัตถุประสงค์ จึงไม่ต้องเก็บความลับเพิ่มใน .env
 */
class SensitiveNumber
{
    /** เก็บเฉพาะตัวเลขและตัวอักษร ตัดขีดและช่องว่างที่ผู้ใช้พิมพ์มา */
    public static function normalize(mixed $value): ?string
    {
        if (! is_string($value) || trim($value) === '') {
            return null;
        }

        return Str::upper((string) preg_replace('/[\s\-]/', '', $value));
    }

    public static function nationalIdHash(string $nationalId): string
    {
        $key = hash_hmac('sha256', 'employee-national-id-hash', (string) config('app.key'));

        return hash_hmac('sha256', $nationalId, $key);
    }

    /** แสดงเฉพาะ 4 ตัวท้าย เพื่อให้ HR ตรวจว่าตรงกับเอกสารได้โดยไม่เปิดเผยเลขเต็ม */
    public static function mask(?string $value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        return str_repeat('•', max(strlen($value) - 4, 0)).substr($value, -4);
    }
}
