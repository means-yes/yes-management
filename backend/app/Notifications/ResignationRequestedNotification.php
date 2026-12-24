<?php

namespace App\Notifications;

use App\Models\ResignationRequest;
use App\Notifications\Concerns\TracksDelivery;
use App\Support\Employees\EmployeeOptions;
use App\Support\Mail\BrandedMail;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/** แจ้ง Super admin (CEO) เมื่อมีคำขอลาออกรออนุมัติ (Feature 3 · 18 ธ.ค. 2569) */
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

        return BrandedMail::for($employee->org?->company)
            ->subject("คำขอลาออกรออนุมัติ {$employee->employee_code} {$employee->subjectName()}")
            ->greeting('เรียน ผู้บริหาร')
            ->line("มีคำขอลาออกของพนักงาน {$employee->employee_code} {$employee->displayName()} รอการพิจารณาอนุมัติ")
            ->line("วันที่มีผลลาออก {$this->request->end_date->format('d/m/Y')} · เหตุผล {$reason}")
            ->line('การลาออกจะมีผลเมื่อท่านอนุมัติแล้วเท่านั้น')
            ->action('เปิดหน้าอนุมัติ', rtrim((string) config('app.frontend_url'), '/').'/admin/approvals')
            ->salutation('ขอแสดงความนับถือ ระบบ Yes Attendance');
    }
}
