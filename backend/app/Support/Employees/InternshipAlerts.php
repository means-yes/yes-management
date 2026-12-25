<?php

namespace App\Support\Employees;

use App\Models\Employee;
use App\Models\Employment;
use App\Models\NotificationSetting;
use App\Models\SystemSetting;
use App\Notifications\InternshipDueNotification;
use App\Support\Notifications\NotificationMessage;
use App\Support\Notifications\Notifier;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;

/**
 * แจ้ง HR เมื่อนักศึกษาฝึกงานใกล้ครบกำหนดฝึกงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN17)
 * ใช้กลไกเดียวกับทดลองงาน (ProbationAlerts): ถึงวันแจ้งเตือน = วันสิ้นสุด − internship_alert_days ของบริษัท
 * ใช้ "วันแจ้งเตือน <= วันนี้" เพื่อให้วันที่ระบบหยุดทำงานยังถูกส่งในวันถัดไป และ internship_alerted_at กันส่งซ้ำ
 * จำนวนวันแจ้งเตือนอ่านจาก SYSTEM_SETTING ทุกครั้ง (ห้ามเก็บวันแจ้งเตือนไว้ในแถว) จึงตามค่าที่ Super admin แก้ได้ทันที
 * ไม่เก็บเป็นแถวในตาราง PROBATION เพื่อไม่ให้ไปโผล่ในหน้าทดลองงานหรือส่ง ProbationPassed (ที่จะสร้างโควตาลา)
 */
final class InternshipAlerts
{
    /**
     * นักศึกษาฝึกงานที่ยังทำงานอยู่และถึงวันแจ้งเตือนแล้ว
     *
     * @param  iterable<int>|null  $employeeIds  null = ทุกคน (ใช้กับคำสั่ง artisan) · ไม่ null = จำกัดตามขอบเขตที่ผู้ใช้เห็น (Dashboard)
     * @return Collection<int, Employment>
     */
    public static function due(CarbonInterface $today, ?iterable $employeeIds = null, bool $onlyNotAlerted = false): Collection
    {
        $settings = SystemSetting::query()->get(['company_id', 'internship_days', 'internship_alert_days'])->keyBy('company_id');

        return Employment::query()
            ->with(['employee.profile', 'employee.user', 'employee.org', 'employee.currentPeriod'])
            ->where('employee_type', Employment::INTERN)
            ->when($onlyNotAlerted, fn (Builder $q) => $q->whereNull('internship_alerted_at'))
            ->when($employeeIds !== null, fn (Builder $q) => $q->whereIn('employee_id', $employeeIds))
            ->whereHas('employee', fn (Builder $e) => $e->where('status', Employee::STATUS_ACTIVE))
            ->get()
            ->filter(function (Employment $employment) use ($settings, $today) {
                $companyId = $employment->employee->org?->company_id;
                $setting = $companyId !== null ? $settings->get($companyId) : null;
                // จำนวนวันแจ้งเตือนรายคนก่อน ไม่มีใช้ค่าบริษัท (22 ธ.ค. 2569 · IN33)
                $days = $employment->internshipAlertDays($setting);
                // นักศึกษาฝึกงานที่ยังไม่มีวันสิ้นสุด (เพิ่มก่อนมีระบบคำนวณ) ให้ระบบคำนวณให้ เหมือนหน้าทดลองงาน (21 ธ.ค. 2569)
                // ยกเว้นวันสิ้นสุดแบบกำหนดเองที่ยังไม่ทราบ ไม่แจ้งเตือนจนกว่า HR จะเลือกวัน (22 ธ.ค. 2569 · IN29)
                $end = InternshipPeriod::effectiveEnd(
                    $employment->internship_end_date,
                    $employment->internship_start_date ?? $employment->employee->org?->start_date,
                    $setting?->internship_days,
                    $employment->hasCustomInternshipEnd(),
                );
                if ($days === null || $end === null || $employment->employee->currentPeriod?->end_date !== null) {
                    return false;
                }
                // อีเมลแจ้งเตือนอ่านวันสิ้นสุดจากแถว จึงใส่ค่าที่คำนวณไว้ (บันทึกลงฐานข้อมูลเมื่ออัปเดต internship_alerted_at)
                $employment->internship_end_date = $end;

                return $end->copy()->subDays((int) $days)->toDateString() <= $today->toDateString();
            })
            ->values();
    }

    /** @return list<string> บรรทัดสรุปสำหรับแสดงในคำสั่ง artisan */
    public static function send(CarbonInterface $today): array
    {
        $lines = [];

        foreach (self::due($today, null, true) as $employment) {
            $employee = $employment->employee;
            $companyId = $employee->org->company_id;
            // กติกาของบริษัท (Feature 11) · ปิดอยู่จะไม่ตั้ง internship_alerted_at เพื่อให้ส่งเมื่อเปิดอีกครั้ง
            $rule = NotificationSetting::rule($companyId, NotificationSetting::INTERNSHIP_DUE);
            if (! $rule->enabled) {
                $lines[] = "ข้าม {$employee->employee_code}: บริษัทปิดการแจ้งเตือนนี้";

                continue;
            }
            $recipients = Notifier::usersWithRoles($companyId, $rule->recipient_roles);

            // ไม่มีผู้รับที่ใช้งานได้: ยังไม่ตั้ง internship_alerted_at เพื่อให้ส่งอีกครั้งเมื่อมีผู้รับ
            if ($recipients->isEmpty()) {
                $lines[] = "ข้าม {$employee->employee_code}: บริษัทยังไม่มีผู้รับที่ใช้งานได้";

                continue;
            }

            $sent = Notifier::send(NotificationSetting::INTERNSHIP_DUE, $companyId, $recipients, new NotificationMessage(
                subject: "แจ้งเตือนครบกำหนดฝึกงาน {$employee->employee_code} {$employee->subjectName()}",
                summary: "{$employee->employee_code} {$employee->displayName()} จะครบกำหนดฝึกงานในวันที่ {$employment->internship_end_date->format('d/m/Y')}",
                details: ['กรุณาบันทึกสิ้นสุดการจ้าง หรือแปลงเป็นพนักงานประจำหากได้รับเข้าทำงานต่อ'],
                actionLabel: 'เปิดหน้ารายชื่อพนักงาน',
                path: '/admin/employees',
                refType: 'EMPLOYMENT',
                refId: $employment->id,
                employeeId: $employee->id,
            ), fn () => new InternshipDueNotification($employment));
            if ($sent === 0) {
                $lines[] = "ข้าม {$employee->employee_code}: ยังไม่มีช่องทางที่พร้อมส่ง หรือปิดการแจ้งเตือนผู้รับทุกคน";

                continue;
            }
            $employment->update(['internship_alerted_at' => now()]);
            $lines[] = "แจ้งเตือนครบกำหนดฝึกงาน {$employee->employee_code} ถึงผู้รับ {$recipients->count()} คน";
        }

        return $lines === [] ? ['ไม่มีนักศึกษาฝึกงานที่ถึงวันแจ้งเตือน'] : $lines;
    }
}
