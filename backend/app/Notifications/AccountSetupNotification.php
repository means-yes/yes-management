<?php

namespace App\Notifications;

use App\Models\User;
use App\Support\AccountSetupLink;
use App\Support\Mail\BrandedMail;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/** อีเมลยืนยันอีเมลและตั้งรหัสผ่านครั้งแรกของพนักงานใหม่ (Feature 1) */
class AccountSetupNotification extends Notification implements ShouldQueue
{
    use Queueable;

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(User $notifiable): MailMessage
    {
        $hours = intdiv((int) config('auth.verification.expire'), 60);

        return BrandedMail::for($notifiable->employee?->org?->company, 'EMAIL VERIFICATION • ยืนยันตัวตน', [
            'preheader' => 'กรุณายืนยันอีเมลและตั้งรหัสผ่านเพื่อเริ่มใช้งาน Yes Attendance',
            'badge' => 'บัญชีผู้ใช้',
            'statusLabel' => 'ยืนยันตัวตน',
            'statusColor' => '#1D4ED8',
            'headline' => 'ยืนยันอีเมลและตั้งรหัสผ่านเพื่อเริ่มใช้งาน',
            'subheadline' => "ลิงก์มีอายุ {$hours} ชั่วโมง",
        ])
            ->subject('ยืนยันอีเมลและตั้งรหัสผ่าน Yes Attendance')
            ->greeting('เรียน ผู้ใช้งาน')
            ->line('ฝ่ายบุคคลได้สร้างบัญชี Yes Attendance ให้ท่านแล้ว กรุณายืนยันอีเมลและตั้งรหัสผ่านเพื่อเริ่มใช้งาน')
            ->action('ยืนยันอีเมลและตั้งรหัสผ่าน', AccountSetupLink::frontendUrl($notifiable))
            ->line("ลิงก์นี้ใช้ได้ครั้งเดียวและหมดอายุใน {$hours} ชั่วโมง หากลิงก์หมดอายุ กรุณาติดต่อฝ่ายบุคคลเพื่อขอลิงก์ใหม่")
            ->salutation('ขอแสดงความนับถือ ระบบ Yes Attendance');
    }
}
