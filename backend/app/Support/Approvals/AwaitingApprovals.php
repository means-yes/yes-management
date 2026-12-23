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
 * - Super admin: ใบลา (รวม Intern ทุกขั้น และใบที่รอชี้แจง) แก้เวลา ออกก่อนเวลา ทรัพย์สิน ลาออก
 * - HR และ Admin: ใบลา Intern ที่ถึงขั้นตน ออกก่อนเวลา ทรัพย์สิน ของบริษัทตน
 * - Lead: ไม่ส่งจากที่นี่ เพราะหน้าแรกมีแบนเนอร์ใบลา Intern ของ Lead อยู่แล้ว
 */
class AwaitingApprovals
{
    /** @return list<array{type: string, count: int}> เฉพาะประเภทที่มีคำขอค้าง */
    public static function for(User $actor): array
    {
        $visible = fn (Builder $q) => $q->visibleTo($actor);

        if ($actor->isSuperAdmin()) {
            $counts = [
                'leave' => LeaveRequest::whereHas('employee', $visible)
                    ->whereIn('status', [LeaveRequest::PENDING, LeaveRequest::NEED_REASON])->count(),
                'time_correction' => TimeCorrection::whereHas('attendance.employee', $visible)
                    ->where('status', TimeCorrection::PENDING)->count(),
            ];
        } elseif ($actor->hasRole(Role::ADMIN, Role::HR)) {
            $counts = [
                'intern_leave' => LeaveRequest::with('employee.org')->whereNotNull('approval_step')
                    ->whereHas('employee', $visible)->where('status', LeaveRequest::PENDING)->get()
                    ->filter(fn (LeaveRequest $l) => $l->employee_id !== $actor->employee_id && InternLeaveFlow::canDecide($l, $actor))->count(),
            ];
        } else {
            return [];
        }

        $counts['early_leave'] = EarlyLeaveRequest::query()->visibleTo($actor)->where('status', EarlyLeaveRequest::PENDING)->count();
        $counts['asset'] = AssetRequest::query()->visibleTo($actor)->where('status', AssetRequest::PENDING)->count();
        if ($actor->isSuperAdmin()) {
            $counts['resignation'] = ResignationRequest::query()->visibleTo($actor)->where('status', ResignationRequest::PENDING)->count();
        }

        return collect($counts)->filter()->map(fn (int $count, string $type) => ['type' => $type, 'count' => $count])->values()->all();
    }
}
