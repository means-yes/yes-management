<?php

namespace App\Support\Notifications;

use App\Models\ApprovalLog;
use App\Models\AssetRequest;
use App\Models\EarlyLeaveRequest;
use App\Models\Employee;
use App\Models\LeaveRequest;
use App\Models\NotificationSetting;
use App\Models\ResignationRequest;
use App\Models\Role;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Notifications\ResignationRequestedNotification;
use App\Support\Approvals\InternLeaveFlow;
use App\Support\Approvals\RecentlyApproved;
use App\Support\Approvals\TimeCorrectionFlow;
use App\Support\RoleCatalog;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * แจ้งผู้อนุมัติเมื่อมีคำขอใหม่ และแจ้งผลถึงผู้ยื่น (Feature 11)
 * ส่งหลัง commit เท่านั้น และแจ้งเตือนล้มต้องไม่ทำให้การยื่นหรืออนุมัติล้ม
 */
class RequestAlerts
{
    private const LABELS = [
        ApprovalLog::TYPE_LEAVE => 'ใบลา',
        ApprovalLog::TYPE_TIME_CORRECTION => 'คำขอแก้เวลา',
        ApprovalLog::TYPE_EARLY_LEAVE => 'คำขอออกก่อนเวลา',
        ApprovalLog::TYPE_ASSET => 'คำขอทรัพย์สิน',
        ApprovalLog::TYPE_RESIGNATION => 'คำขอลาออก',
    ];

    private const MODELS = [
        ApprovalLog::TYPE_LEAVE => LeaveRequest::class,
        ApprovalLog::TYPE_TIME_CORRECTION => TimeCorrection::class,
        ApprovalLog::TYPE_EARLY_LEAVE => EarlyLeaveRequest::class,
        ApprovalLog::TYPE_ASSET => AssetRequest::class,
        ApprovalLog::TYPE_RESIGNATION => ResignationRequest::class,
    ];

    public static function submitted(string $type, int $id): void
    {
        self::later(fn () => self::notifyApprovers($type, $id));
    }

    public static function decided(string $type, int $id, string $action): void
    {
        self::later(function () use ($type, $id, $action) {
            $request = self::MODELS[$type]::query()->find($id);
            // อนุมัติขั้นต้นของใบลา Intern หรือคำขอแก้เวลาแล้ว คำขอยังไม่จบ จึงแจ้งผู้อนุมัติขั้นถัดไปแทนการแจ้งผล
            $isMultiStep = $request instanceof LeaveRequest || $request instanceof TimeCorrection;
            if ($action === ApprovalLog::APPROVE && $isMultiStep && $request->status === $request::PENDING) {
                self::notifyApprovers($type, $id);
            } elseif ($request !== null) {
                self::notifyResult($type, $request, $action);
            }
        });
    }

    private static function later(callable $callback): void
    {
        DB::afterCommit(fn () => rescue($callback));
    }

    private static function notifyApprovers(string $type, int $id): void
    {
        $request = self::MODELS[$type]::query()->find($id);
        $employee = $request !== null ? self::employeeOf($request) : null;
        $companyId = $employee?->org?->company_id;
        if ($companyId === null) {
            return;
        }

        $roles = NotificationSetting::rule($companyId, NotificationSetting::PENDING_APPROVAL)->recipient_roles;
        // ผู้ยื่นไม่ต้องได้รับแจ้งคำขอของตนเอง · คำขอลาออกยึดผู้ยื่นแทนพนักงาน (HR ยื่นให้)
        $users = self::approvers($type, $request, $employee, $companyId, $roles)
            ->reject(fn (User $u) => $u->employee_id === $employee->id
                || ($request instanceof ResignationRequest && $u->id === $request->requested_by));

        $label = self::LABELS[$type];
        $isResignation = $type === ApprovalLog::TYPE_RESIGNATION;
        $message = new NotificationMessage(
            subject: "{$label}รออนุมัติ {$employee->employee_code} {$employee->subjectName()}",
            summary: "มี{$label}ของ {$employee->employee_code} {$employee->displayName()} รอการพิจารณาอนุมัติ",
            details: self::details($request),
            actionLabel: 'เปิดหน้าอนุมัติ',
            path: '/admin/approvals',
            refType: strtoupper($request->getTable()),
            refId: $request->id,
            employeeId: $employee->id,
            groupSafe: ! $isResignation,
        );

        Notifier::send(NotificationSetting::PENDING_APPROVAL, $companyId, $users, $message,
            $isResignation ? fn () => new ResignationRequestedNotification($request) : null);
    }

    /**
     * ผู้ที่ตัดสินคำขอนี้ได้จริงตามกติกาอนุมัติ · บทบาทในกติกาแจ้งเตือนทำได้เพียงลดผู้รับ
     *
     * @param  list<string>  $roles
     * @return Collection<int, User>
     */
    private static function approvers(string $type, Model $request, Employee $employee, int $companyId, array $roles): Collection
    {
        $step = match (true) {
            $request instanceof LeaveRequest => InternLeaveFlow::currentStep($request),
            $request instanceof TimeCorrection => TimeCorrectionFlow::currentStep($request),
            default => null,
        };
        if ($step === LeaveRequest::STEP_LEAD) {
            // หัวหน้าทีมมี role ใดก็ได้ จึงเทียบกับตัวเลือก "Lead" ของกติกา
            return in_array(Role::LEAD, $roles, true)
                ? Notifier::usable()->where('employee_id', InternLeaveFlow::teamLeadIdOf($employee))->get()
                : collect();
        }

        $targetRole = $employee->user?->roleCode();
        $canDecide = match (true) {
            // ขั้น 2 ของคำขอแก้เวลาเป็นของ HR และ Admin เท่านั้น (Super admin ตัดสินขั้น 3)
            $request instanceof TimeCorrection && $step === TimeCorrection::STEP_HR => [Role::ADMIN, Role::HR],
            $request instanceof LeaveRequest && $step === LeaveRequest::STEP_HR,
            $type === ApprovalLog::TYPE_ASSET => [Role::SUPER_ADMIN, Role::ADMIN, Role::HR],
            // HR และ Admin ตัดสินคำขอออกก่อนเวลาได้เฉพาะ role ทั่วไป (EarlyLeaveService::ensureCanDecide)
            $type === ApprovalLog::TYPE_EARLY_LEAVE && ($targetRole === null || in_array($targetRole, RoleCatalog::GENERAL_ROLES, true)) => [Role::SUPER_ADMIN, Role::ADMIN, Role::HR],
            default => [Role::SUPER_ADMIN],
        };

        return Notifier::usersWithRoles($companyId, array_values(array_intersect($canDecide, $roles)));
    }

    private static function notifyResult(string $type, Model $request, string $action): void
    {
        $employee = self::employeeOf($request);
        $companyId = $employee?->org?->company_id;
        // ผลคำขอลาออกแจ้งผู้ยื่น (HR) ไม่แจ้งพนักงาน เพราะพนักงานไม่ใช่ผู้ยื่น
        $recipientId = $request instanceof ResignationRequest ? $request->requested_by : $employee?->user?->id;
        if ($companyId === null || $recipientId === null) {
            return;
        }

        $label = self::LABELS[$type];
        $result = match ($action) {
            ApprovalLog::APPROVE => 'ได้รับการอนุมัติแล้ว',
            ApprovalLog::REJECT => 'ไม่ได้รับการอนุมัติ',
            default => 'ต้องชี้แจงเหตุผลเพิ่ม',
        };
        $of = $request instanceof ResignationRequest ? "{$label}ของ {$employee->employee_code} {$employee->displayName()}" : "{$label}ของท่าน";

        Notifier::send(NotificationSetting::REQUEST_RESULT, $companyId, Notifier::usable()->whereKey($recipientId)->get(), new NotificationMessage(
            subject: "{$label}{$result} {$employee->employee_code} {$employee->subjectName()}",
            summary: "{$of}{$result}",
            details: self::details($request),
            actionLabel: 'ดูรายละเอียด',
            path: RecentlyApproved::HISTORY_PAGES[$type] ?? '/admin/employees',
            refType: strtoupper($request->getTable()),
            refId: $request->id,
            employeeId: $employee->id,
            groupSafe: false,
        ));
    }

    /** รายละเอียดที่ส่งถึงรายบุคคล · ไม่ใส่เหตุผลหรือความเห็นผู้อนุมัติ ให้เปิดดูในระบบ @return list<string> */
    private static function details(Model $request): array
    {
        $date = fn ($value) => $value->format('d/m/Y');

        return match (true) {
            $request instanceof LeaveRequest => ["{$request->leaveType?->name} วันที่ {$date($request->start_date)}"
                .($request->end_date->ne($request->start_date) ? " ถึง {$date($request->end_date)}" : '')],
            $request instanceof TimeCorrection => ["วันที่ลงเวลา {$date($request->attendance->work_date)}"],
            $request instanceof EarlyLeaveRequest => ["วันที่ {$date($request->work_date)} เวลา ".substr((string) $request->leave_time, 0, 5).' น.'],
            $request instanceof AssetRequest => [AssetRequest::TYPE_LABELS[$request->type]." {$request->asset?->name}"],
            $request instanceof ResignationRequest => ["วันที่มีผลลาออก {$date($request->end_date)}"],
            default => [],
        };
    }

    private static function employeeOf(Model $request): ?Employee
    {
        return $request instanceof TimeCorrection ? $request->attendance?->employee : $request->employee;
    }
}
