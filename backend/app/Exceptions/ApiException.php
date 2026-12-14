<?php

namespace App\Exceptions;

use RuntimeException;

/**
 * error ที่ตั้งใจส่งให้ผู้ใช้ ตามรูปแบบ ADR-0004: { message, code, errors }
 * ใช้เมื่อต้องการ code เฉพาะ เช่น INVALID_CREDENTIALS แทน VALIDATION_FAILED ทั่วไป
 */
class ApiException extends RuntimeException
{
    /** @param array<string, list<string>> $errors */
    public function __construct(
        public readonly int $status,
        public readonly string $errorCode,
        string $message,
        public readonly array $errors = [],
    ) {
        parent::__construct($message);
    }
}
