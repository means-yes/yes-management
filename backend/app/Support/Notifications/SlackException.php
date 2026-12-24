<?php

namespace App\Support\Notifications;

use RuntimeException;

/** ส่ง Slack ไม่สำเร็จ · reason เป็นรหัสสั้นที่บันทึกในประวัติได้ ไม่มี token หรืออีเมล */
class SlackException extends RuntimeException
{
    /** ข้อผิดพลาดชั่วคราวของ Slack ที่ควรลองใหม่ */
    private const RETRYABLE = ['ratelimited', 'rate_limited', 'internal_error', 'fatal_error', 'service_unavailable', 'request_timeout', 'connection_failed'];

    public function __construct(public readonly string $reason)
    {
        parent::__construct("Slack: {$reason}");
    }

    public function isRetryable(): bool
    {
        return in_array($this->reason, self::RETRYABLE, true);
    }
}
