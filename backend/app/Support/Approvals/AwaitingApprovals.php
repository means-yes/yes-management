<?php

namespace App\Support\Approvals;

use App\Models\AssetRequest;
use App\Models\EarlyLeaveRequest;
use App\Models\LeaveRequest;
use App\Models\ResignationRequest;
use App\Models\Role;
use App\Models\TimeCorrection;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;

/**
 * จำนวนคำขอที่ค้างในหน้ารออนุมัติของผู้ใช้คนนี้ แยกตามประเภท สำหรับหน้าแรกส่วนตัว (ผู้ใช้สั่ง 23 ธ.ค. 2569)
 *
 * นับด้วยเกณฑ์เดียวกับตัวเลขบนแท็บและเมนูของหน้ารออนุมัติ:
 * - Super admin: ใบลา (รวม Intern) และแก้เวลาทุกขั้น รวมคำขอที่รอชี้แจง ออกก่อนเวลา ทรัพย์สิน ลาออก
 * - HR และ Admin: ใบลา Intern และแก้เวลาที่ถึงขั้นตน ออกก่อนเวลา ทรัพย์สิน ของบริษัทตน
 * - Lead: แก้เวลาที่ถึงขั้นตน · ใบลา Intern ไม่ส่งจากที่นี่ เพราะหน้าแรกมีแบนเนอร์ใบลา Intern ของ Lead อยู่แล้ว
 */
class AwaitingApprovals
{
    /**
     * @param  int|null  $companyId  จำกัดเฉพาะบริษัทเดียว (Feature 11 ส่งแจ้งเตือนแยกบริษัท) · null = ทุกบริษัทที่เห็น
     * @return list<array{type: string, count: int}> เฉพาะประเภทที่มีคำขอค้าง
     */
    public static function for(User $actor, ?int $companyId = null): array
    {
        $inCompany = fn (Builder $q) => $q->when($companyId !== null, fn (Builder $w) => $w->whereHas('org', fn (Builder $o) => $o->where('company_id', $companyId)));
        $visible = fn (Builder $q) => $inCompany($q->visibleTo($actor));

        if ($actor->isSuperAdmin()) {
            $counts = [
                'leave' => LeaveRequest::whereHas('employee', $visible)
                    ->whereIn('status', [LeaveRequest::PENDING, LeaveRequest::NEED_REASON])->count(),
                'time_correction' => TimeCorrection::whereHas('attendance.employee', $visible)
                    ->whereIn('status', TimeCorrection::OPEN_STATUSES)->count(),
            ];
        } elseif ($actor->hasRole(Role::ADMIN, Role::HR)) {
            $counts = [
                'intern_leave' => self::internLeavesAtStep($actor, $visible),
                'time_correction' => self::correctionsAtStep($actor, $visible),
            ];
        } elseif ($actor->hasRole(Role::LEAD)) {
            $count = self::correctionsAtStep($actor, $visible);

            return $count > 0 ? [['type' => 'time_correction', 'count' => $count]] : [];
        } else {
            return [];
        }

        $counts['early_leave'] = EarlyLeaveRequest::query()->visibleTo($actor)->whereHas('employee', $inCompany)->where('status', EarlyLeaveRequest::PENDING)->count();
        $counts['asset'] = AssetRequest::query()->visibleTo($actor)->whereHas('employee', $inCompany)->where('status', AssetRequest::PENDING)->count();
        if ($actor->isSuperAdmin()) {
            $counts['resignation'] = ResignationRequest::query()->visibleTo($actor)->whereHas('employee', $inCompany)->where('status', ResignationRequest::PENDING)->count();
        }

        return collect($counts)->filter()->map(fn (int $count, string $type) => ['type' => $type, 'count' => $count])->values()->all();
    }

    /** จำนวนรวมของบริษัทเดียว สำหรับอีเมลเตือนก่อนถึงกำหนดอนุมัติ · ของ Lead รวมใบลา Intern ที่หน้าแรกแยกเป็นแบนเนอร์ (24 ธ.ค. 2569) */
    public static function totalFor(User $actor, int $companyId): int
    {
        $total = array_sum(array_column(self::for($actor, $companyId), 'count'));

        return $actor->hasRole(Role::LEAD)
            ? $total + self::internLeavesAtStep($actor, fn (Builder $q) => $q->visibleTo($actor)->whereHas('org', fn (Builder $o) => $o->where('company_id', $companyId)))
            : $total;
    }

    /**
     * ใบลา Intern ที่ถึงขั้นของผู้ใช้คนนี้ (InternLeaveFlow)
     *
     * @param  \Closure(Builder): Builder  $visible
     */
    private static function internLeavesAtStep(User $actor, \Closure $visible): int
    {
        return LeaveRequest::with('employee.org')->whereNotNull('approval_step')
            ->whereHas('employee', $visible)->where('status', LeaveRequest::PENDING)->get()
            ->filter(fn (LeaveRequest $l) => $l->employee_id !== $actor->employee_id && InternLeaveFlow::canDecide($l, $actor))->count();
    }

    /**
     * คำขอแก้เวลาที่ถึงขั้นของผู้ใช้คนนี้ (TimeCorrectionFlow) · เกณฑ์เดียวกับ meta.awaiting_me_count ของ /approvals/time-corrections
     *
     * @param  \Closure(Builder): Builder  $visible
     */
    public static function correctionsAtStep(User $actor, \Closure $visible): int
    {
        return TimeCorrection::with(['attendance.employee' => fn ($q) => $q->with(['org', 'user.role'])])
            ->whereHas('attendance.employee', $visible)->where('status', TimeCorrection::PENDING)->get()
            ->filter(fn (TimeCorrection $c) => $c->attendance->employee_id !== $actor->employee_id && TimeCorrectionFlow::canDecide($c, $actor))->count();
    }
}
