<?php

namespace App\Notifications;

use App\Models\User;
use App\Support\Mail\BrandedMail;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/** แจ้งเจ้าของบัญชีเมื่อรหัสผ่านถูกเปลี่ยนหรือตั้งใหม่ (เทสต์ R21) เพื่อให้รู้ทันทีหากไม่ได้เปลี่ยนเอง */
class PasswordChangedNotification extends Notification implements ShouldQueue
{
    use Queueable;

    public function __construct(public readonly string $changedAt) {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(User $notifiable): MailMessage
    {
        return BrandedMail::for($notifiable->employee?->org?->company)
            ->subject('รหัสผ่านของท่านถูกเปลี่ยนแล้ว Yes Web Management')
            ->greeting('เรียน ผู้ใช้งาน')
            ->line("รหัสผ่านของบัญชีท่านถูกเปลี่ยนเมื่อ {$this->changedAt} และระบบได้ออกจากระบบในอุปกรณ์อื่นทั้งหมดแล้ว")
            ->line('หากท่านไม่ได้เปลี่ยนรหัสผ่านเอง กรุณาใช้เมนูลืมรหัสผ่านทันที และแจ้งฝ่ายบุคคล')
            ->salutation('ขอแสดงความนับถือ ระบบ Yes Web Management');
    }
}
