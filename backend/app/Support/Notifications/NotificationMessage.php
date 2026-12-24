<?php

namespace App\Support\Notifications;

/**
 * เนื้อหาแจ้งเตือน 1 เรื่อง ใช้ร่วมกันทุกช่องทาง (Feature 11)
 * summary คือบรรทัดเดียวที่ส่งเข้าช่องของบริษัทได้ · details ส่งถึงรายบุคคลเท่านั้น (ADR-0008)
 */
final readonly class NotificationMessage
{
    /**
     * @param  list<string>  $details
     * @param  bool  $groupSafe  false = ห้ามส่งเข้าช่องของบริษัท เช่น คำขอลาออก
     * @param  string|null  $dedupeKey  เรื่องเดียวกันส่งถึงผู้รับเดิมได้ครั้งเดียว · null = ผู้เรียกกันซ้ำเอง
     */
    public function __construct(
        public string $subject,
        public string $summary,
        public array $details,
        public string $actionLabel,
        public string $path,
        public ?string $refType = null,
        public ?int $refId = null,
        public ?int $employeeId = null,
        public bool $groupSafe = true,
        public ?string $dedupeKey = null,
    ) {}

    public function url(): string
    {
        return rtrim((string) config('app.frontend_url'), '/').$this->path;
    }
}
