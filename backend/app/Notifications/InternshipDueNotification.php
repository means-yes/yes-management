<?php

namespace App\Notifications;

use App\Models\Employment;
use App\Notifications\Concerns\TracksDelivery;
use App\Support\Mail\BrandedMail;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * แจ้ง HR ก่อนนักศึกษาฝึกงานครบกำหนดฝึกงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569) · กลไกเดียวกับ ProbationDueNotification
 */
class InternshipDueNotification extends Notification implements ShouldQueue
{
    use Queueable, TracksDelivery;

    public function __construct(public readonly Employment $employment) {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $employee = $this->employment->employee;
        $endDate = $this->employment->internship_end_date->format('d/m/Y');

        return BrandedMail::for($employee->org?->company, 'นักศึกษาฝึกงาน', [
            'preheader' => "แจ้งเตือนครบกำหนดฝึกงาน {$employee->employee_code} {$employee->displayName()}",
            'badge' => 'ฝึกงาน',
            'statusLabel' => 'ใกล้ครบกำหนด',
            'statusColor' => '#9A3412',
            'headline' => "นักศึกษาฝึกงาน {$employee->employee_code} {$employee->displayName()} จะครบกำหนดฝึกงาน",
            'subheadline' => "ครบกำหนดวันที่ {$endDate}",
        ])
            ->subject("แจ้งเตือนครบกำหนดฝึกงาน {$employee->employee_code} {$employee->subjectName()}")
            ->greeting('เรียน ฝ่ายบุคคล')
            ->line("นักศึกษาฝึกงาน {$employee->employee_code} {$employee->displayName()} จะครบกำหนดฝึกงานในวันที่ {$endDate}")
            ->line('กรุณาตรวจสอบและบันทึกสิ้นสุดการจ้างที่หน้ารายชื่อพนักงานเมื่อครบกำหนด หรือแปลงเป็นพนักงานประจำหากได้รับเข้าทำงานต่อ')
            ->action('เปิดหน้ารายชื่อพนักงาน', rtrim((string) config('app.frontend_url'), '/').'/admin/employees')
            ->salutation('ขอแสดงความนับถือ ระบบ Yes Attendance');
    }
}
