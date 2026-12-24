<?php

namespace App\Support\Notifications;

use App\Models\Attendance;
use App\Models\Company;
use App\Models\Employee;
use App\Models\LeaveRequest;
use App\Models\NotificationLog;
use App\Models\NotificationSetting;
use App\Models\SystemSetting;
use App\Support\Approvals\ApprovalService;
use App\Support\Approvals\AwaitingApprovals;
use App\Support\Attendance\AttendanceRecorder;
use App\Support\Attendance\LateRule;
use App\Support\Holidays\CalendarEvents;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;

/** แจ้งเตือนตามเวลา (Feature 11): เตือน check in กำหนดอนุมัติสิ้นเดือน และวันเกิด · กันส่งซ้ำด้วย dedupe_key */
class ScheduledAlerts
{
    /**
     * เตือน check in ตั้งแต่ reminder_minutes ก่อนเวลาเข้างานของบริษัทจนถึงเวลาเข้างาน (เวลาเดียวกับ meta.reminder_at · test-plan L12)
     * ไม่ส่งให้ผู้ที่ check in แล้ว ลาช่วงเช้า หยุด ยกเว้นการลงเวลา หรือยังไม่เริ่มงาน
     */
    public static function checkIn(CarbonInterface $now): int
    {
        if ($now->isWeekend()) {
            return 0;
        }

        $time = $now->format('H:i');
        $today = $now->toDateString();
        $sent = 0;

        foreach (SystemSetting::query()->whereNotNull('work_start')->get() as $setting) {
            $workStart = substr((string) $setting->work_start, 0, 5);
            if ($time < LateRule::reminderTime($setting->work_start, (int) $setting->reminder_minutes) || $time >= $workStart) {
                continue;
            }
            if (! NotificationSetting::rule($setting->company_id, NotificationSetting::CHECK_IN_REMINDER)->enabled) {
                continue;
            }

            $key = "check_in:{$today}";
            $alreadySent = NotificationLog::query()->where('company_id', $setting->company_id)
                ->where('event', NotificationSetting::CHECK_IN_REMINDER)->where('dedupe_key', 'like', "{$key}:%")->pluck('user_id');

            $employees = Employee::query()
                ->where('status', Employee::STATUS_ACTIVE)
                ->whereHas('org', fn (Builder $o) => $o->where('company_id', $setting->company_id)
                    ->where(fn (Builder $d) => $d->whereNull('start_date')->orWhere('start_date', '<=', $today)))
                ->whereHas('user', fn (Builder $u) => $u->where('is_active', true)->whereNotNull('password')->whereNotIn('id', $alreadySent))
                ->whereNotIn('id', Attendance::query()->where('work_date', $today)->whereNotNull('check_in')->select('employee_id'))
                ->whereNotIn('id', LeaveRequest::query()->where('status', LeaveRequest::APPROVED)
                    ->where('start_date', '<=', $today)->where('end_date', '>=', $today)
                    ->where(fn (Builder $q) => $q->whereIn('period', ['full', 'am'])
                        ->orWhere(fn (Builder $h) => $h->where('period', 'hourly')->where('start_time', '<=', $setting->work_start)))
                    ->select('employee_id'))
                ->with(['org', 'employment', 'user'])
                ->get()
                ->filter(fn (Employee $e) => $e->org->requiresAttendance() && ! AttendanceRecorder::isHoliday($e, $now));

            foreach ($employees as $employee) {
                $sent += Notifier::send(NotificationSetting::CHECK_IN_REMINDER, $setting->company_id, [$employee->user], new NotificationMessage(
                    subject: "เตือนลงเวลาเข้างาน {$workStart} น.",
                    summary: "วันนี้ท่านยังไม่ได้ check in เวลาเข้างานคือ {$workStart} น.",
                    details: [],
                    actionLabel: 'เปิดหน้าลงเวลา',
                    path: '/attendance',
                    refType: 'EMPLOYEE',
                    refId: $employee->id,
                    employeeId: $employee->id,
                    groupSafe: false,
                    dedupeKey: $key,
                ));
            }
        }

        return $sent;
    }

    /** เตือนผู้อนุมัติที่ยังมีคำขอค้าง ตั้งแต่กำหนดอนุมัติ (สิ้นเดือน − approval_deadline_days) ถึงสิ้นเดือน เดือนละ 1 ครั้งต่อคน */
    public static function approvalDeadline(CarbonInterface $today): int
    {
        $sent = 0;
        foreach (Company::query()->get() as $company) {
            $deadline = ApprovalService::deadline($today, $company->id);
            if ($deadline === null || $today->toDateString() < $deadline) {
                continue;
            }

            $roles = NotificationSetting::rule($company->id, NotificationSetting::APPROVAL_DEADLINE)->recipient_roles;
            // ผู้ที่เห็นคำขอมากที่สุดก่อน เพื่อให้ข้อความเข้าช่องของบริษัท (ส่งครั้งเดียว) ใช้ยอดเต็ม
            $pending = Notifier::usersWithRoles($company->id, $roles)
                ->map(fn ($user) => [$user, array_sum(array_column(AwaitingApprovals::for($user, $company->id), 'count'))])
                ->filter(fn (array $row) => $row[1] > 0)->sortByDesc(fn (array $row) => $row[1]);
            foreach ($pending as [$user, $total]) {
                $sent += Notifier::send(NotificationSetting::APPROVAL_DEADLINE, $company->id, [$user], new NotificationMessage(
                    subject: "คำขอค้างอนุมัติก่อนสิ้นเดือน {$total} รายการ",
                    summary: "{$company->name} มีคำขอรออนุมัติ {$total} รายการ กรุณาพิจารณาให้ครบก่อนสิ้นเดือน",
                    details: [],
                    actionLabel: 'เปิดหน้าอนุมัติ',
                    path: '/admin/approvals',
                    refType: 'COMPANY',
                    refId: $company->id,
                    dedupeKey: "deadline:{$company->id}:{$today->format('Y-m')}",
                ));
            }
        }

        return $sent;
    }

    /** แจ้งวันเกิดล่วงหน้า lead_time วัน · รวมวันที่ใกล้กว่านั้นเผื่อรอบที่ระบบหยุด · ไม่ส่งปีเกิด และไม่แจ้งเจ้าของวันเกิด */
    public static function birthdays(CarbonInterface $today): int
    {
        $sent = 0;
        $start = Carbon::parse($today->toDateString());

        foreach (Company::query()->pluck('id') as $companyId) {
            $rule = NotificationSetting::rule($companyId, NotificationSetting::BIRTHDAY);
            if (! $rule->enabled) {
                continue;
            }
            $end = $start->copy()->addDays((int) $rule->lead_time);
            $users = Notifier::usersWithRoles($companyId, $rule->recipient_roles);

            $employees = Employee::query()->where('status', Employee::STATUS_ACTIVE)
                ->whereHas('org', fn (Builder $o) => $o->where('company_id', $companyId))
                ->whereHas('profile', fn (Builder $p) => $p->whereNotNull('birth_date'))
                ->with(['profile', 'user', 'org.position'])->get();

            foreach ($employees as $employee) {
                // ช่วงล่วงหน้าคร่อมสิ้นปีได้ จึงดูวันเกิดทั้งปีนี้และปีหน้า
                $date = collect([$start->year, $start->year + 1])
                    ->map(fn (int $year) => CalendarEvents::birthdayIn($year, $employee->profile->birth_date))
                    ->first(fn (Carbon $d) => $d->betweenIncluded($start, $end));
                if ($date === null) {
                    continue;
                }
                $days = (int) $start->diffInDays($date);
                $when = $days === 0 ? 'วันนี้' : "อีก {$days} วัน";

                $sent += Notifier::send(NotificationSetting::BIRTHDAY, $companyId, $users->where('employee_id', '!=', $employee->id), new NotificationMessage(
                    subject: "{$when}วันเกิด {$employee->subjectName()}",
                    summary: "{$when}เป็นวันเกิดของ {$employee->displayName()} (วันที่ {$date->format('d/m')})",
                    details: [],
                    actionLabel: 'เปิดปฏิทิน',
                    path: '/admin/holidays',
                    refType: 'EMPLOYEE',
                    refId: $employee->id,
                    employeeId: $employee->id,
                    dedupeKey: "birthday:{$employee->id}:{$date->year}",
                ));
            }
        }

        return $sent;
    }
}
