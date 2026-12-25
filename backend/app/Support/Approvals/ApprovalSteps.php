<?php

namespace App\Support\Approvals;

use App\Exceptions\ApiException;
use App\Models\ApprovalFlow;
use App\Models\ApprovalLog;
use App\Models\AssetRequest;
use App\Models\EarlyLeaveRequest;
use App\Models\Employee;
use App\Models\LeaveRequest;
use App\Models\ResignationRequest;
use App\Models\Role;
use App\Models\Team;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Support\Notifications\Notifier;
use App\Support\RoleCatalog;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Collection;

/**
 * ตัวตัดสินขั้นอนุมัติของคำขอทุกประเภท (ผู้ใช้สั่ง 25 ธ.ค. 2569 · ADR-0009 · test-plan AF1–AF12)
 * ลำดับขั้นอ่านจาก APPROVAL_FLOW ทุกครั้ง ค่าที่ Super admin แก้จึงมีผลกับคำขอที่รออยู่ทันที
 *
 * - LEAD = หัวหน้าของทีมที่ผู้ยื่นสังกัด (TEAM.lead_employee_id) ไม่ว่าหัวหน้าจะมี role ใด
 * - HR และ ADMIN = เฉพาะบริษัทของผู้ยื่น และตัดสินได้เฉพาะผู้ยื่นที่เป็น role ทั่วไป (ADR-0006) ยกเว้นคำขอทรัพย์สิน
 * - อนุมัติโดยผู้อนุมัติคนใดคนหนึ่งในขั้นก็ผ่านขั้นนั้น · คนที่ไม่ได้ถูกเลือกในขั้นตัดสินแทนไม่ได้ รวมถึง Super admin
 * - ขั้นที่รออยู่ = ขั้นแรกที่ยังไม่ผ่านและมีผู้อนุมัติ · ขั้นที่ไม่มีผู้อนุมัติถูกข้าม ยกเว้นขั้นของ Super admin
 * - ไม่เหลือขั้นใดที่มีผู้อนุมัติ คำขอไปที่ Super admin เพื่อไม่ให้ค้าง · การแก้ลำดับขั้นไม่ทำให้คำขอจบเอง
 */
class ApprovalSteps
{
    /** คำขอที่ HR และ Admin ดูได้อยู่แล้วจากงานดูแลพนักงานและทรัพย์สิน แม้ไม่ได้เป็นผู้อนุมัติ */
    private const HR_READABLE = [ApprovalLog::TYPE_EARLY_LEAVE, ApprovalLog::TYPE_ASSET];

    private const APPROVER_LABELS = [
        Role::LEAD => 'หัวหน้าทีม',
        Role::HR => 'HR',
        Role::ADMIN => 'Admin',
        Role::SUPER_ADMIN => 'ประธานเจ้าหน้าที่บริหาร',
    ];

    public static function typeOf(Model $request): string
    {
        return match (true) {
            // approval_step ของใบลาบันทึกตอนยื่น และเป็น NULL เสมอสำหรับใบลาทั่วไป (test-plan IN37)
            $request instanceof LeaveRequest => $request->approval_step !== null ? ApprovalFlow::TYPE_INTERN_LEAVE : ApprovalLog::TYPE_LEAVE,
            $request instanceof TimeCorrection => ApprovalLog::TYPE_TIME_CORRECTION,
            $request instanceof EarlyLeaveRequest => ApprovalLog::TYPE_EARLY_LEAVE,
            $request instanceof AssetRequest => ApprovalLog::TYPE_ASSET,
            $request instanceof ResignationRequest => ApprovalLog::TYPE_RESIGNATION,
        };
    }

    /** รหัสพนักงานของหัวหน้าทีมที่อนุมัติได้ · null = ไม่มีทีม ไม่มีหัวหน้าที่ยังทำงาน หรือผู้ยื่นเป็นหัวหน้าเอง */
    public static function teamLeadIdOf(Employee $requester): ?int
    {
        $teamId = $requester->org?->team_id;
        if ($teamId === null) {
            return null;
        }
        $leadId = Team::whereKey($teamId)->value('lead_employee_id');
        if ($leadId === null || (int) $leadId === $requester->id) {
            return null;
        }

        return Employee::whereKey($leadId)->where('status', Employee::STATUS_ACTIVE)->exists() ? (int) $leadId : null;
    }

    /** ชื่อย่อของขั้นที่บันทึกใน approval_step: lead / hr / sa */
    public static function keyOf(array $approvers): string
    {
        return match (true) {
            in_array(Role::LEAD, $approvers, true) => TimeCorrection::STEP_LEAD,
            array_intersect([Role::HR, Role::ADMIN], $approvers) !== [] => TimeCorrection::STEP_HR,
            default => TimeCorrection::STEP_SA,
        };
    }

    /** บันทึกขั้นเริ่มต้นของคำขอที่เพิ่งยื่น · ขั้นที่ไม่มีผู้อนุมัติตอนยื่นถูกข้ามเลย แต่งตั้งผู้อนุมัติภายหลังไม่ย้อนกลับ */
    public static function start(Model $request): void
    {
        $request->step_approvals = [];
        $current = self::current($request);
        $request->step_approvals = self::withSkipped(self::typeOf($request), [], $current['number']);
        if (self::storesStepKey($request)) {
            $request->approval_step = self::keyOf($current['approvers']);
        }
        $request->save();
    }

    /** ชื่อย่อของขั้นที่คำขอรออยู่จริง ณ ตอนนี้ */
    public static function currentKey(Model $request): string
    {
        return self::keyOf(self::current($request)['approvers']);
    }

    /** @return array{number: int, total: int, approvers: list<string>} ขั้นที่คำขอรออยู่จริง ณ ตอนนี้ */
    public static function current(Model $request): array
    {
        $type = self::typeOf($request);

        return self::remaining($type, $request, $request->passedSteps()) ?? self::superAdminStep($type);
    }

    /** ผู้ใช้คนนี้ตัดสินคำขอในขั้นปัจจุบันได้หรือไม่ (ไม่ตรวจสถานะของคำขอ) */
    public static function canDecide(Model $request, User $actor): bool
    {
        return ! self::isOwnOf($request, $actor->id, $actor->employee_id, $actor->isSuperAdmin())
            && self::capacities(self::current($request)['approvers'], $request, $actor) !== [];
    }

    /** ห้ามตัดสินคำขอของตนเอง · ตรวจก่อนสถานะของคำขอ */
    public static function ensureNotOwn(Model $request, User $actor): void
    {
        if (self::isOwnOf($request, $actor->id, $actor->employee_id, $actor->isSuperAdmin())) {
            throw new ApiException(403, 'CANNOT_DECIDE_SELF', 'ไม่สามารถอนุมัติหรือปฏิเสธคำขอของตนเองได้');
        }
    }

    /** ตัดสินได้เฉพาะผู้อนุมัติของขั้นปัจจุบัน */
    public static function ensureCurrentApprover(Model $request, User $actor): void
    {
        $approvers = self::current($request)['approvers'];
        if (self::capacities($approvers, $request, $actor) !== []) {
            return;
        }
        if ($actor->hasRole(Role::HR, Role::ADMIN) && in_array($actor->roleCode(), $approvers, true) && ! self::withinHrReach($request)) {
            throw new ApiException(403, 'FORBIDDEN', 'ท่านพิจารณาคำขอได้เฉพาะพนักงานที่มีบทบาท Employee หรือ Lead');
        }

        $labels = implode(' หรือ ', array_map(fn (string $a) => self::APPROVER_LABELS[$a], $approvers));
        throw new ApiException(403, 'NOT_CURRENT_APPROVER', "คำขอนี้รอ{$labels}อนุมัติ ท่านจึงดำเนินการไม่ได้");
    }

    /**
     * บันทึกว่าขั้นปัจจุบันผ่านแล้วลงใน $request (ผู้เรียกเป็นผู้ save ใน transaction ที่ล็อกแถวไว้)
     *
     * @return bool true = เป็นขั้นสุดท้าย คำขอได้รับอนุมัติครบ
     */
    public static function pass(Model $request, User $actor): bool
    {
        $type = self::typeOf($request);
        $current = self::current($request);
        $as = self::capacities($current['approvers'], $request, $actor);
        $passed = self::withSkipped($type, $request->passedSteps(), $current['number']);
        $passed[] = ['as' => $as, 'by' => $actor->id, 'at' => now()->toDateTimeString()];
        $request->step_approvals = $passed;

        $next = self::remaining($type, $request, $passed);
        if (self::storesStepKey($request)) {
            $request->approval_step = self::keyOf(($next ?? $current)['approvers']);
            // ช่องเดิมสำหรับแสดงชื่อผู้อนุมัติในขั้นหัวหน้าทีมและขั้น HR
            $column = in_array(Role::LEAD, $as, true) ? 'lead' : (array_intersect([Role::HR, Role::ADMIN], $as) !== [] ? 'hr' : null);
            if ($column === 'lead' || ($column === 'hr' && $request instanceof TimeCorrection)) {
                $request->{"{$column}_approver_id"} = $actor->id;
                $request->{"{$column}_approved_at"} = now();
            }
        }

        return $next === null;
    }

    /** ข้อมูลขั้นอนุมัติของคำขอที่ส่งให้หน้าจอ (เหมือนกันทุกประเภท) · คำขอที่จบแล้ว approvers เป็น null */
    public static function present(Model $request, ?User $viewer): array
    {
        // ใช้สำเนา เพื่อไม่ให้ความสัมพันธ์ที่โหลดระหว่างคำนวณ (เช่น employee) ติดไปใน response ของผู้เรียก
        $request = clone $request;
        $type = self::typeOf($request);
        $open = in_array($request->status, ['pending', 'need_reason'], true);
        $current = $open ? self::current($request) : null;
        $done = collect($request->passedSteps())->reject(fn (array $s) => ! empty($s['skipped']))->values();
        $names = $done->isEmpty() ? collect() : User::with('employee.profile')->findMany($done->pluck('by')->filter()->unique())->keyBy('id');

        return [
            'number' => $current['number'] ?? null,
            'total' => $current['total'] ?? max(1, count(ApprovalFlow::stepsFor($type))),
            'approvers' => $current === null ? null : self::reachable($current['approvers'], $request),
            // อนุมัติขั้นนี้แล้วคำขอจบหรือไม่ · หน้าจอทรัพย์สินใช้ตัดสินว่าต้องกรอกข้อมูลการรับคืนหรือยัง
            'is_final' => $current !== null && self::remaining($type, $request, [
                ...self::withSkipped($type, $request->passedSteps(), $current['number']),
                ['as' => $current['approvers'], 'by' => null, 'at' => null],
            ]) === null,
            'can_decide' => $open && $viewer !== null && self::canDecide($request, $viewer),
            'passed' => $done->map(fn (array $s) => [
                'as' => $s['as'],
                'name' => ($user = $names->get($s['by'])) ? ($user->employee?->labelName() ?? $user->email) : null,
            ])->all(),
        ];
    }

    /**
     * บัญชีที่ตัดสินขั้นปัจจุบันได้ ใช้ส่งแจ้งเตือน · $roles = ผู้รับที่กติกาแจ้งเตือนของบริษัทเลือกไว้
     *
     * @param  list<string>  $roles
     * @return Collection<int, User>
     */
    public static function approversOf(Model $request, array $roles = ApprovalFlow::APPROVERS): Collection
    {
        return self::usersIn(array_values(array_intersect(self::current($request)['approvers'], $roles)), $request);
    }

    /** ผู้ใช้คนนี้เป็นผู้อนุมัติของประเภทนี้ในขั้นใดขั้นหนึ่งหรือไม่ · หน้าจอใช้เลือกแผงที่แสดง */
    public static function handles(string $type, User $actor): bool
    {
        return match (true) {
            $actor->isSuperAdmin() => true,
            $actor->hasRole(Role::LEAD) => ApprovalFlow::includes($type, Role::LEAD),
            $actor->hasRole(Role::HR, Role::ADMIN) => ApprovalFlow::includes($type, $actor->roleCode())
                || (ApprovalFlow::includes($type, Role::LEAD) && Team::where('lead_employee_id', $actor->employee_id ?? 0)->exists()),
            default => false,
        };
    }

    /** เปิดกล่องอนุมัติของประเภทนี้ได้หรือไม่ (ตรวจที่ route ผ่าน middleware approver) */
    public static function canOpen(string $type, User $actor): bool
    {
        return self::handles($type, $actor) || ($actor->hasRole(Role::HR, Role::ADMIN) && in_array($type, self::HR_READABLE, true));
    }

    /** คำขอประเภทนี้ที่ผู้ใช้คนนี้เห็นในกล่องอนุมัติ (ทุกสถานะ) · ทรัพย์สินยึดบริษัทของทรัพย์สิน ยกเว้น Lead ที่เห็นเฉพาะทีมตน */
    public static function inbox(string $type, User $actor): Builder
    {
        $requesters = fn (Builder $q) => self::scopeRequesters($q, $type, $actor);

        return match ($type) {
            ApprovalLog::TYPE_LEAVE => LeaveRequest::query()->whereNull('approval_step')->whereHas('employee', $requesters),
            ApprovalFlow::TYPE_INTERN_LEAVE => LeaveRequest::query()->whereNotNull('approval_step')->whereHas('employee', $requesters),
            ApprovalLog::TYPE_TIME_CORRECTION => TimeCorrection::query()->whereHas('attendance.employee', $requesters),
            ApprovalLog::TYPE_EARLY_LEAVE => EarlyLeaveRequest::query()->whereHas('employee', $requesters),
            ApprovalLog::TYPE_ASSET => $actor->hasRole(Role::LEAD)
                ? AssetRequest::query()->whereHas('employee', $requesters) : AssetRequest::query()->visibleTo($actor),
            ApprovalLog::TYPE_RESIGNATION => ResignationRequest::query()->whereHas('employee', $requesters),
        };
    }

    /**
     * จำกัดพนักงานเจ้าของคำขอที่ผู้ใช้คนนี้เห็นในกล่องอนุมัติของประเภทนี้
     * ผู้ที่อนุมัติในฐานะหัวหน้าทีมเท่านั้น เห็นเฉพาะทีมที่ตนเป็นหัวหน้า ไม่รวมทีมที่ตนเพียงสังกัด (test-plan IN10)
     *
     * @param  Builder<Employee>  $employees
     */
    public static function scopeRequesters(Builder $employees, string $type, User $actor): Builder
    {
        $employees->visibleTo($actor);
        $wholeCompany = $actor->isSuperAdmin() || ($actor->hasRole(Role::HR, Role::ADMIN)
            && (in_array($type, self::HR_READABLE, true) || ApprovalFlow::includes($type, $actor->roleCode())));

        return $wholeCompany ? $employees : $employees->whereHas('org', fn (Builder $o) => $o->whereIn(
            'team_id', Team::where('lead_employee_id', $actor->employee_id ?? 0)->select('id'),
        ));
    }

    /** คำขอที่มีช่อง approval_step · ใบลาทั่วไปต้องเป็น NULL เสมอ เพราะใช้แยกจากใบลาของ Intern */
    private static function storesStepKey(Model $request): bool
    {
        return $request instanceof TimeCorrection || self::typeOf($request) === ApprovalFlow::TYPE_INTERN_LEAVE;
    }

    /** @return array{number: int, total: int, approvers: list<string>}|null null = ผ่านครบแล้ว */
    private static function remaining(string $type, Model $request, array $passed): ?array
    {
        $steps = ApprovalFlow::stepsFor($type);
        $waiting = array_filter($steps, fn (array $approvers) => ! self::isPassed($approvers, $passed));
        foreach ($waiting as $index => $approvers) {
            if (in_array(Role::SUPER_ADMIN, $approvers, true) || self::usersIn($approvers, $request)->isNotEmpty()) {
                return ['number' => $index + 1, 'total' => count($steps), 'approvers' => $approvers];
            }
        }

        // เหลือเฉพาะขั้นที่ไม่มีผู้อนุมัติ: Super admin พิจารณาแทน เว้นแต่ Super admin อนุมัติไปแล้ว
        return $waiting !== [] && ! self::isPassed([Role::SUPER_ADMIN], $passed) ? self::superAdminStep($type) : null;
    }

    /** @return array{number: int, total: int, approvers: list<string>} */
    private static function superAdminStep(string $type): array
    {
        $total = max(1, count(ApprovalFlow::stepsFor($type)));

        return ['number' => $total, 'total' => $total, 'approvers' => [Role::SUPER_ADMIN]];
    }

    private static function isPassed(array $approvers, array $passed): bool
    {
        return collect($passed)->contains(fn (array $step) => array_intersect($step['as'], $approvers) !== []);
    }

    /** ขั้นก่อนหน้าที่ไม่มีผู้อนุมัติถือว่าข้ามแล้ว แต่งตั้งผู้อนุมัติภายหลังคำขอจึงไม่ย้อนกลับ */
    private static function withSkipped(string $type, array $passed, int $currentNumber): array
    {
        foreach (array_slice(ApprovalFlow::stepsFor($type), 0, $currentNumber - 1) as $approvers) {
            if (! self::isPassed($approvers, $passed)) {
                $passed[] = ['as' => $approvers, 'by' => null, 'at' => null, 'skipped' => true];
            }
        }

        return $passed;
    }

    /**
     * ผู้อนุมัติในขั้นที่ตัดสินคำขอนี้ได้จริง ใช้แสดงผลเท่านั้น เช่น คำขอของ Admin ในขั้น HR / Admin / Super admin รอเฉพาะ Super admin
     *
     * @return list<string>
     */
    private static function reachable(array $approvers, Model $request): array
    {
        $reachable = array_values(array_filter($approvers, fn (string $approver) => match ($approver) {
            Role::LEAD => self::teamLeadIdOf(self::requesterOf($request)) !== null,
            Role::SUPER_ADMIN => true,
            default => self::withinHrReach($request),
        }));

        return $reachable ?: $approvers;
    }

    /** @return list<string> ฐานะที่ผู้ใช้คนนี้ใช้ตัดสินขั้นนี้ได้ */
    private static function capacities(array $approvers, Model $request, User $actor): array
    {
        return array_values(array_filter($approvers, fn (string $approver) => match ($approver) {
            Role::LEAD => $actor->employee_id !== null && (int) $actor->employee_id === self::teamLeadIdOf(self::requesterOf($request)),
            Role::SUPER_ADMIN => $actor->isSuperAdmin(),
            default => $actor->hasRole($approver) && $actor->companyId() !== null
                && (int) $actor->companyId() === self::companyIdOf($request) && self::withinHrReach($request),
        }));
    }

    /** @return Collection<int, User> บัญชีที่ใช้งานได้ของผู้อนุมัติชุดนี้ ไม่รวมผู้ยื่นเอง */
    private static function usersIn(array $approvers, Model $request): Collection
    {
        $requester = self::requesterOf($request);
        $users = collect();
        if (in_array(Role::LEAD, $approvers, true) && ($leadId = self::teamLeadIdOf($requester)) !== null) {
            // หัวหน้าทีมที่ยังไม่มีบัญชีใช้งานอนุมัติไม่ได้ จึงถือว่าไม่มีผู้อนุมัติ
            $users = $users->concat(Notifier::usable()->where('employee_id', $leadId)->with('role')->get());
        }
        $roles = array_values(array_diff($approvers, [Role::LEAD], self::withinHrReach($request) ? [] : [Role::HR, Role::ADMIN]));
        $companyId = self::companyIdOf($request);
        if ($roles !== [] && $companyId !== null) {
            $users = $users->concat(Notifier::usersWithRoles($companyId, $roles));
        }

        return $users->unique('id')
            ->reject(fn (User $u) => self::isOwnOf($request, $u->id, $u->employee_id, $u->isSuperAdmin()))->values();
    }

    /** คำขอของตนเอง · คำขอลาออกนับ HR และ Admin ที่ยื่นแทนพนักงานด้วย (Super admin ที่ยื่นเองอนุมัติได้ · test-plan RS3) */
    private static function isOwnOf(Model $request, int $userId, ?int $employeeId, bool $isSuperAdmin): bool
    {
        return ($employeeId !== null && $employeeId === self::requesterOf($request)->id)
            || ($request instanceof ResignationRequest && ! $isSuperAdmin && $request->requested_by === $userId);
    }

    /** HR และ Admin ตัดสินได้เฉพาะผู้ยื่นที่เป็น role ทั่วไป · คำขอทรัพย์สินตัดสินได้ทุก role */
    private static function withinHrReach(Model $request): bool
    {
        $role = self::requesterOf($request)->user?->roleCode();

        return $request instanceof AssetRequest || $role === null || in_array($role, RoleCatalog::GENERAL_ROLES, true);
    }

    private static function companyIdOf(Model $request): ?int
    {
        $id = $request instanceof AssetRequest ? $request->asset?->company_id : self::requesterOf($request)->org?->company_id;

        return $id === null ? null : (int) $id;
    }

    private static function requesterOf(Model $request): Employee
    {
        return $request instanceof TimeCorrection ? $request->attendance->employee : $request->employee;
    }
}
