<?php

namespace App\Notifications;

use App\Models\Company;
use App\Models\NotificationSetting;
use App\Notifications\Concerns\TracksDelivery;
use App\Support\Mail\BrandedMail;
use App\Support\Notifications\NotificationMessage;
use App\Support\Notifications\SlackChannel;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/** แจ้งเตือนกลางของ Feature 11 · 1 งานใน queue ต่อผู้รับและช่องทาง จึงส่งซ้ำเฉพาะช่องทางที่ล้ม */
class SystemNotification extends Notification implements ShouldQueue
{
    use Queueable, TracksDelivery;

    public function __construct(
        public readonly int $companyId,
        public readonly NotificationMessage $message,
        public readonly string $deliverVia = NotificationSetting::EMAIL,
    ) {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return [$this->deliverVia === NotificationSetting::SLACK ? SlackChannel::class : 'mail'];
    }

    /** @return list<int> วินาทีก่อนลองส่งใหม่ */
    public function backoff(): array
    {
        return [30, 120];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $mail = BrandedMail::for(Company::find($this->companyId))
            ->subject($this->message->subject)
            ->greeting('เรียน ท่านผู้เกี่ยวข้อง')
            ->line($this->message->summary);
        foreach ($this->message->details as $line) {
            $mail->line($line);
        }

        return $mail->action($this->message->actionLabel, $this->message->url())
            ->salutation('ขอแสดงความนับถือ ระบบ Yes Web Management');
    }

    /** ข้อความ Slack · ส่งเข้าช่องของบริษัทมีเฉพาะบรรทัดสรุป */
    public function toSlack(bool $toGroup): string
    {
        $escape = fn (string $text) => strtr($text, ['&' => '&amp;', '<' => '&lt;', '>' => '&gt;']);
        $lines = [$this->message->summary, ...($toGroup ? [] : $this->message->details)];

        return implode("\n", array_map($escape, $lines))
            ."\n<{$this->message->url()}|{$escape($this->message->actionLabel)}>";
    }
}
