<?php

namespace App\Support\Probation;

use App\Models\Employee;
use App\Models\Probation;
use App\Models\Role;
use App\Models\User;
use App\Notifications\ProbationDueNotification;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Notification;

/**
 * ส่งอีเมลแจ้ง HR ของบริษัทเมื่อถึงวันแจ้งเตือน (Feature 8) · คนไทยก่อนครบ 20 วัน คนต่างชาติช่วงแรกก่อนครบ 5 วัน
 * ใช้ alert_date <= วันนี้ เพื่อให้รอบที่ระบบหยุดทำงานในวันแจ้งเตือนยังถูกส่งในวันถัดไป และ alerted_at กันส่งซ้ำ
 */
final class ProbationAlerts
{
    /** @return list<string> บรรทัดสรุปสำหรับแสดงในคำสั่ง artisan */
    public static function send(CarbonInterface $today): array
    {
        $lines = [];
        $due = Probation::query()
            ->with(['employee.profile', 'employee.user', 'period'])
            ->where('status', Probation::STATUS_IN)
            ->whereNull('alerted_at')
            ->whereDate('alert_date', '<=', $today->toDateString())
            ->whereHas('employee', fn (Builder $e) => $e->where('status', Employee::STATUS_ACTIVE))
            ->whereHas('period', fn (Builder $p) => $p->whereNull('end_date'))
            ->get();

        foreach ($due as $probation) {
            $recipients = User::query()
                ->where('is_active', true)
                ->whereNotNull('password')
                ->whereHas('role', fn (Builder $r) => $r->where('code', Role::HR))
                ->whereHas('employee.org', fn (Builder $o) => $o->where('company_id', $probation->period->company_id))
                ->get();

            // ไม่มี HR ที่ใช้งานได้: ยังไม่ตั้ง alerted_at เพื่อให้ส่งอีกครั้งเมื่อมี HR
            if ($recipients->isEmpty()) {
                $lines[] = "ข้าม {$probation->employee->employee_code}: บริษัทยังไม่มี HR ที่ใช้งานได้";

                continue;
            }

            Notification::send($recipients, new ProbationDueNotification($probation));
            $probation->update(['alerted_at' => now()]);
            $lines[] = "แจ้งเตือน {$probation->employee->employee_code} ({$probation->stage}) ถึง HR {$recipients->count()} คน";
        }

        return $lines === [] ? ['ไม่มีทดลองงานที่ถึงวันแจ้งเตือน'] : $lines;
    }
}
