<?php

namespace App\Support\Approvals;

use App\Models\ApprovalFlow;
use App\Models\ApprovalLog;
use App\Models\AssetRequest;
use App\Models\EarlyLeaveRequest;
use App\Models\LeaveRequest;
use App\Models\ResignationRequest;
use App\Models\Role;
use App\Models\TimeCorrection;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/**
 * จำนวนคำขอที่ค้างในหน้ารออนุมัติของผู้ใช้คนนี้ แยกตามประเภท สำหรับหน้าแรกส่วนตัว (ผู้ใช้สั่ง 23 ธ.ค. 2569)
 *
 * นับด้วยเกณฑ์เดียวกับตัวเลขบนแท็บและเมนูของหน้ารออนุมัติ:
 * - Super admin: คำขอทุกประเภทที่ยังเปิดอยู่ทุกขั้น รวมคำขอที่รอชี้แจง
 * - HR, Admin และ Lead: ประเภทที่ตนอยู่ในลำดับขั้น (APPROVAL_FLOW) นับเฉพาะคำขอที่ถึงขั้นตน
 * - ใบลา Intern ของ Lead ไม่ส่งจากที่นี่ เพราะหน้าแรกมีแบนเนอร์ใบลา Intern ของ Lead อยู่แล้ว
 */
class AwaitingApprovals
{
    /**
     * @param  int|null  $companyId  จำกัดเฉพาะบริษัทเดียว (Feature 11 ส่งแจ้งเตือนแยกบริษัท) · null = ทุกบริษัทที่เห็น
     * @return list<array{type: string, count: int}> เฉพาะประเภทที่มีคำขอค้าง
     */
    public static function for(User $actor, ?int $companyId = null): array
    {
        if ($actor->isSuperAdmin()) {
            $counts = self::allOpen($actor, $companyId);
        } else {
            $types = array_filter(ApprovalFlow::TYPES, fn (string $type) => ! ($type === ApprovalFlow::TYPE_INTERN_LEAVE && $actor->hasRole(Role::LEAD)));
            $counts = [];
            foreach ($types as $type) {
                $counts[$type] = self::countFor($type, $actor, $companyId);
            }
        }

        return collect($counts)->filter()->map(fn (int $count, string $type) => ['type' => $type, 'count' => $count])->values()->all();
    }

    /** จำนวนรวมของบริษัทเดียว สำหรับอีเมลเตือนก่อนถึงกำหนดอนุมัติ · ของ Lead รวมใบลา Intern ที่หน้าแรกแยกเป็นแบนเนอร์ (24 ธ.ค. 2569) */
    public static function totalFor(User $actor, int $companyId): int
    {
        $total = array_sum(array_column(self::for($actor, $companyId), 'count'));

        return $actor->hasRole(Role::LEAD) ? $total + self::countFor(ApprovalFlow::TYPE_INTERN_LEAVE, $actor, $companyId) : $total;
    }

    /** จำนวนคำขอที่รออนุมัติและผู้ใช้คนนี้ตัดสินได้ในขั้นปัจจุบัน (ไม่นับคำขอของตนเอง) */
    public static function countFor(string $type, User $actor, ?int $companyId = null): int
    {
        if (! ApprovalSteps::handles($type, $actor)) {
            return 0;
        }

        return self::inCompany(ApprovalSteps::inbox($type, $actor), $type, $companyId)
            ->with(self::employeePath($type).'.org')->where('status', 'pending')->get()
            ->filter(fn (Model $request) => ApprovalSteps::canDecide($request, $actor))->count();
    }

    /** @return array<string, int> คำขอที่ยังเปิดอยู่ทุกขั้นของ Super admin · ใบลารวมใบของ Intern */
    private static function allOpen(User $actor, ?int $companyId): array
    {
        return [
            ApprovalLog::TYPE_LEAVE => self::inCompany(LeaveRequest::query(), ApprovalLog::TYPE_LEAVE, $companyId)
                ->whereIn('status', [LeaveRequest::PENDING, LeaveRequest::NEED_REASON])->count(),
            ApprovalLog::TYPE_TIME_CORRECTION => self::inCompany(TimeCorrection::query(), ApprovalLog::TYPE_TIME_CORRECTION, $companyId)
                ->whereIn('status', TimeCorrection::OPEN_STATUSES)->count(),
            ApprovalLog::TYPE_EARLY_LEAVE => self::inCompany(EarlyLeaveRequest::query()->visibleTo($actor), ApprovalLog::TYPE_EARLY_LEAVE, $companyId)
                ->where('status', EarlyLeaveRequest::PENDING)->count(),
            ApprovalLog::TYPE_ASSET => self::inCompany(AssetRequest::query()->visibleTo($actor), ApprovalLog::TYPE_ASSET, $companyId)
                ->where('status', AssetRequest::PENDING)->count(),
            ApprovalLog::TYPE_RESIGNATION => self::inCompany(ResignationRequest::query()->visibleTo($actor), ApprovalLog::TYPE_RESIGNATION, $companyId)
                ->where('status', ResignationRequest::PENDING)->count(),
        ];
    }

    private static function inCompany(Builder $query, string $type, ?int $companyId): Builder
    {
        return $query->when($companyId !== null, fn (Builder $q) => $q->whereHas(self::employeePath($type).'.org',
            fn (Builder $org) => $org->where('company_id', $companyId)));
    }

    private static function employeePath(string $type): string
    {
        return $type === ApprovalLog::TYPE_TIME_CORRECTION ? 'attendance.employee' : 'employee';
    }
}
