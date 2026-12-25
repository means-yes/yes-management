<?php

namespace App\Support\Probation;

use App\Models\Employee;
use App\Models\NotificationSetting;
use App\Models\Probation;
use App\Notifications\ProbationDueNotification;
use App\Support\Notifications\NotificationMessage;
use App\Support\Notifications\Notifier;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;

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
            $companyId = $probation->period->company_id;
            $employee = $probation->employee;
            $isPre = $probation->stage === Probation::STAGE_PRE;
            $event = $isPre ? NotificationSetting::PRE_PROBATION_DUE : NotificationSetting::PROBATION_DUE;
            // กติกาของบริษัท (Feature 11) · ปิดอยู่จะไม่ตั้ง alerted_at เพื่อให้ส่งเมื่อเปิดอีกครั้ง
            $rule = NotificationSetting::rule($companyId, $event);
            if (! $rule->enabled) {
                $lines[] = "ข้าม {$employee->employee_code}: บริษัทปิดการแจ้งเตือนนี้";

                continue;
            }
            $recipients = Notifier::usersWithRoles($companyId, $rule->recipient_roles);

            // ไม่มีผู้รับที่ใช้งานได้: ยังไม่ตั้ง alerted_at เพื่อให้ส่งอีกครั้งเมื่อมีผู้รับ
            if ($recipients->isEmpty()) {
                $lines[] = "ข้าม {$probation->employee->employee_code}: บริษัทยังไม่มีผู้รับที่ใช้งานได้";

                continue;
            }

            $stage = $isPre ? 'ช่วงทดลองแรก' : 'การทดลองงาน';
            $sent = Notifier::send($event, $companyId, $recipients, new NotificationMessage(
                subject: "แจ้งเตือนครบกำหนด{$stage} {$employee->employee_code} {$employee->subjectName()}",
                summary: "{$employee->employee_code} {$employee->displayName()} จะครบกำหนด{$stage}ในวันที่ {$probation->end_date->format('d/m/Y')}",
                details: ['กรุณาประเมินและบันทึกผลในหน้าทดลองงาน'],
                actionLabel: 'เปิดหน้าทดลองงาน',
                path: '/admin/probation',
                refType: 'PROBATION',
                refId: $probation->id,
                employeeId: $employee->id,
            ), fn () => new ProbationDueNotification($probation));
            if ($sent === 0) {
                $lines[] = "ข้าม {$employee->employee_code}: ยังไม่มีช่องทางที่พร้อมส่ง หรือปิดการแจ้งเตือนผู้รับทุกคน";

                continue;
            }
            $probation->update(['alerted_at' => now()]);
            $lines[] = "แจ้งเตือน {$probation->employee->employee_code} ({$probation->stage}) ถึงผู้รับ {$recipients->count()} คน";
        }

        return $lines === [] ? ['ไม่มีทดลองงานที่ถึงวันแจ้งเตือน'] : $lines;
    }
}
