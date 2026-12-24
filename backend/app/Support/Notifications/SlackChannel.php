<?php

namespace App\Support\Notifications;

use App\Models\NotificationChannel;
use App\Models\NotificationLog;
use App\Models\User;
use App\Notifications\SystemNotification;

/**
 * ช่องทาง Slack ของ Laravel Notification · อ่านการตั้งค่าและ token ตอนส่งจริง
 * error ถาวร (เช่น token ผิด) บันทึกว่าไม่สำเร็จทันที · error ชั่วคราวโยนต่อให้ queue ลองใหม่
 */
class SlackChannel
{
    public function send(object $notifiable, SystemNotification $notification): void
    {
        $config = NotificationChannel::slackFor($notification->companyId);
        $user = $notifiable instanceof User ? $notifiable : null;
        $toGroup = $user === null;

        try {
            // ปิดหรือเปลี่ยนปลายทางระหว่างรอใน queue: ห้ามส่งข้อความรายบุคคลเข้าช่องของบริษัท
            if (! $config->isReady() || $toGroup !== ($config->target === NotificationChannel::GROUP)) {
                throw new SlackException('channel_disabled');
            }
            SlackClient::send($config, $user?->email, $notification->toSlack($toGroup));
        } catch (SlackException $e) {
            if ($e->isRetryable()) {
                throw $e;
            }
            if ($notification->logId !== null) {
                NotificationLog::markFailed($notification->logId, $e->reason);
            }
        }
    }
}
