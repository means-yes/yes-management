<?php

namespace App\Notifications;

use App\Models\ResignationRequest;
use App\Models\User;
use App\Notifications\Concerns\TracksDelivery;
use App\Support\Employees\EmployeeOptions;
use App\Support\Mail\BrandedMail;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/** แจ้งผู้อนุมัติของขั้นปัจจุบันเมื่อมีคำขอลาออกรออนุมัติ (Feature 3 · 18 ธ.ค. 2569) */
class ResignationRequestedNotification extends Notification implements ShouldQueue
{
    use Queueable, TracksDelivery;

    public function __construct(public readonly ResignationRequest $request) {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $employee = $this->request->employee;
        $reason = EmployeeOptions::label(EmployeeOptions::END_REASONS, $this->request->end_reason) ?? $this->request->end_reason;

        return BrandedMail::for($employee->org?->company, 'คำขอลาออก', [
            'preheader' => "รออนุมัติ: มีคำขอลาออกของ {$employee->employee_code} {$employee->displayName()}",
            'badge' => 'ลาออก',
            'statusLabel' => 'รออนุมัติ',
            'statusColor' => '#9A3412',
            'headline' => "มีคำขอลาออกของ {$employee->employee_code} {$employee->displayName()} รอการพิจารณาอนุมัติ",
            'subheadline' => 'กรุณาตรวจสอบและพิจารณาคำขอ',
        ])
            ->subject("คำขอลาออกรออนุมัติ {$employee->employee_code} {$employee->subjectName()}")
            ->greeting($notifiable instanceof User && ! $notifiable->isSuperAdmin() ? 'เรียน ผู้อนุมัติ' : 'เรียน ผู้บริหาร')
            ->line("มีคำขอลาออกของพนักงาน {$employee->employee_code} {$employee->displayName()} รอการพิจารณาอนุมัติ")
            ->line("วันที่มีผลลาออก {$this->request->end_date->format('d/m/Y')} · เหตุผล {$reason}")
            ->line('การลาออกจะมีผลเมื่อได้รับอนุมัติครบทุกขั้นแล้วเท่านั้น')
            ->action('เปิดหน้าอนุมัติ', rtrim((string) config('app.frontend_url'), '/').'/admin/approvals')
            ->salutation('ขอแสดงความนับถือ ระบบ Yes Attendance');
    }
}
