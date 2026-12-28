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
        $meta = self::resolveMeta($this->message);
        $mail = BrandedMail::for(Company::find($this->companyId), $meta['badge'], $meta)
            ->subject($this->message->subject)
            ->greeting('เรียน ท่านผู้เกี่ยวข้อง')
            ->line($this->message->summary);
        foreach ($this->message->details as $line) {
            $mail->line($line);
        }

        return $mail->action($this->message->actionLabel, $this->message->url())
            ->salutation('ขอแสดงความนับถือ ระบบ Yes Attendance');
    }

    /**
     * แปลงหัวข้อ/สรุปจาก NotificationMessage เป็นข้อมูลหัวอีเมล (badge + status + color)
     *
     * @return array{preheader: string, badge: string|null, statusLabel: string|null, statusColor: string, headline: string, subheadline: string|null}
     */
    private static function resolveMeta(NotificationMessage $msg): array
    {
        $subject = $msg->subject;
        $badge = match (true) {
            str_contains($subject, 'ใบลา') => 'ใบลา',
            str_contains($subject, 'แก้เวลา') => 'แก้เวลา',
            str_contains($subject, 'ออกก่อนเวลา') => 'ออกก่อนเวลา',
            str_contains($subject, 'ทรัพย์สิน') => 'ทรัพย์สิน',
            str_contains($subject, 'ลาออก') => 'ลาออก',
            default => 'แจ้งเตือน',
        };

        [$statusLabel, $statusColor, $subheadline] = match (true) {
            str_contains($subject, 'ไม่อนุมัติ') || str_contains($subject, 'ปฏิเสธ') || str_contains($subject, 'ไม่ได้รับการอนุมัติ') => ['ไม่อนุมัติ', '#B91C1C', 'คำขอของท่านไม่ได้รับการอนุมัติ'],
            str_contains($subject, 'ชี้แจง') || str_contains($subject, 'เหตุผลเพิ่ม') => ['ต้องชี้แจงเพิ่ม', '#B45309', 'กรุณาชี้แจงเหตุผลเพิ่มเติม'],
            str_contains($subject, 'อนุมัติแล้ว') || str_contains($subject, 'ได้รับการอนุมัติ') => ['อนุมัติแล้ว', '#0E8557', 'คำขอของท่านได้รับการอนุมัติเรียบร้อยแล้ว'],
            str_contains($subject, 'รออนุมัติ') => ['รออนุมัติ', '#9A3412', 'กรุณาตรวจสอบและพิจารณาคำขอ'],
            default => [null, '#1F2937', null],
        };

        return [
            'preheader' => $msg->summary,
            'badge' => $badge,
            'statusLabel' => $statusLabel,
            'statusColor' => $statusColor,
            'headline' => $msg->summary,
            'subheadline' => $subheadline,
        ];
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
