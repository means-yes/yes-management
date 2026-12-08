<?php

namespace App\Support;

use Closure;
use Illuminate\Validation\Rules\Password;

/**
 * กติการหัสผ่านตาม "กติกาความปลอดภัยของบัญชี" (docs/feature-summary.md Feature 1)
 * อย่างน้อย 8 ตัว มีทั้งตัวอักษรและตัวเลข และต้องไม่เหมือนอีเมล
 */
class PasswordRules
{
    /** @return list<mixed> */
    public static function for(?string $email): array
    {
        return [
            'required',
            'string',
            'confirmed',
            Password::min(8)->letters()->numbers(),
            function (string $attribute, mixed $value, Closure $fail) use ($email) {
                if ($email === null || ! is_string($value)) {
                    return;
                }
                $password = mb_strtolower($value);
                $email = mb_strtolower($email);
                if ($password === $email || $password === strstr($email, '@', true)) {
                    $fail('รหัสผ่านต้องไม่เหมือนอีเมล');
                }
            },
        ];
    }

    /** @return array<string, string> */
    public static function messages(string $field = 'password'): array
    {
        return [
            "{$field}.required" => 'กรุณากรอกรหัสผ่าน',
            "{$field}.confirmed" => 'รหัสผ่านและการยืนยันรหัสผ่านไม่ตรงกัน',
            "{$field}.min" => 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร',
            "{$field}.letters" => 'รหัสผ่านต้องมีตัวอักษรอย่างน้อย 1 ตัว',
            "{$field}.numbers" => 'รหัสผ่านต้องมีตัวเลขอย่างน้อย 1 ตัว',
        ];
    }
}
