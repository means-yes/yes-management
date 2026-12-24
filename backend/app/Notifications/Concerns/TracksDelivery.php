<?php

namespace App\Notifications\Concerns;

use App\Models\NotificationLog;
use App\Support\Notifications\SlackException;
use Throwable;

/** ผูกแจ้งเตือนกับแถวประวัติ (Feature 11) · ส่งสำเร็จบันทึกที่ NotificationSent ใน AppServiceProvider */
trait TracksDelivery
{
    public ?int $logId = null;

    public function tracked(int $logId): static
    {
        $this->logId = $logId;

        return $this;
    }

    /** Laravel เรียกเมื่อลองส่งครบจำนวนครั้งแล้วยังไม่สำเร็จ */
    public function failed(?Throwable $e): void
    {
        if ($this->logId !== null) {
            NotificationLog::markFailed($this->logId, $e instanceof SlackException ? $e->reason : 'delivery_failed');
        }
    }
}
