<?php

namespace App\Notifications;

use App\Models\User;
use App\Support\Mail\BrandedMail;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/** อีเมลลิงก์ตั้งรหัสผ่านใหม่เมื่อลืมรหัสผ่าน (Feature 1) ลิงก์ไปหน้า React /forgot-password ซึ่งเปลี่ยนเป็นฟอร์มตั้งรหัสใหม่เมื่อมี token */
class ResetPasswordNotification extends Notification implements ShouldQueue
{
    use Queueable;

    public function __construct(public readonly string $token) {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(User $notifiable): MailMessage
    {
        $url = rtrim((string) config('app.frontend_url'), '/').'/forgot-password?'.http_build_query([
            'token' => $this->token,
            'email' => $notifiable->email,
        ]);
        $minutes = (int) config('auth.passwords.users.expire');

        return BrandedMail::for($notifiable->employee?->org?->company, 'ตั้งรหัสผ่านใหม่', [
            'preheader' => 'ระบบได้รับคำขอตั้งรหัสผ่านใหม่สำหรับบัญชีของท่าน',
            'badge' => 'บัญชีผู้ใช้',
            'statusLabel' => 'ตั้งรหัสผ่านใหม่',
            'statusColor' => '#1D4ED8',
            'headline' => 'ระบบได้รับคำขอตั้งรหัสผ่านใหม่สำหรับบัญชีของท่าน',
            'subheadline' => "ลิงก์มีอายุ {$minutes} นาที",
        ])
            ->subject('ตั้งรหัสผ่านใหม่ Yes Attendance')
            ->greeting('เรียน ผู้ใช้งาน')
            ->line('ระบบได้รับคำขอตั้งรหัสผ่านใหม่สำหรับบัญชีของท่าน')
            ->action('ตั้งรหัสผ่านใหม่', $url)
            ->line("ลิงก์นี้ใช้ได้ครั้งเดียวและหมดอายุใน {$minutes} นาที")
            ->line('หากท่านไม่ได้ขอตั้งรหัสผ่านใหม่ ไม่ต้องดำเนินการใด ๆ รหัสผ่านเดิมยังใช้ได้ตามปกติ')
            ->salutation('ขอแสดงความนับถือ ระบบ Yes Attendance');
    }
}
