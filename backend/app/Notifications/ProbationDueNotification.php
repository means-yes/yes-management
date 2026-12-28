<?php

namespace App\Notifications;

use App\Models\Probation;
use App\Notifications\Concerns\TracksDelivery;
use App\Support\Mail\BrandedMail;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * แจ้ง HR ก่อนครบทดลองงาน (Feature 8) · event probation_due / pre_probation_due ของ Feature 12
 * ช่วง 15 วันของคนต่างชาติแจ้งเพื่อให้ HR จัดการเอกสารได้ทัน
 */
class ProbationDueNotification extends Notification implements ShouldQueue
{
    use Queueable, TracksDelivery;

    public function __construct(public readonly Probation $probation) {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $employee = $this->probation->employee;
        $stage = $this->probation->stage === Probation::STAGE_PRE ? 'ช่วงทดลองแรก' : 'การทดลองงาน';
        $endDate = $this->probation->end_date->format('d/m/Y');

        return BrandedMail::for($employee->org?->company, 'ทดลองงาน', [
            'preheader' => "แจ้งเตือนครบกำหนด{$stage} {$employee->employee_code} {$employee->displayName()}",
            'badge' => 'ทดลองงาน',
            'statusLabel' => 'ใกล้ครบกำหนด',
            'statusColor' => '#9A3412',
            'headline' => "พนักงาน {$employee->employee_code} {$employee->displayName()} จะครบกำหนด{$stage}",
            'subheadline' => "ครบกำหนดวันที่ {$endDate} ({$this->probation->days} วัน)",
        ])
            ->subject("แจ้งเตือนครบกำหนด{$stage} {$employee->employee_code} {$employee->subjectName()}")
            ->greeting('เรียน ฝ่ายบุคคล')
            ->line("พนักงาน {$employee->employee_code} {$employee->displayName()} จะครบกำหนด{$stage} ({$this->probation->days} วัน) ในวันที่ {$endDate}")
            ->line('กรุณาประเมินและบันทึกผลผ่านหรือไม่ผ่านในหน้าทดลองงาน')
            ->action('เปิดหน้าทดลองงาน', rtrim((string) config('app.frontend_url'), '/').'/admin/probation')
            ->salutation('ขอแสดงความนับถือ ระบบ Yes Attendance');
    }
}
