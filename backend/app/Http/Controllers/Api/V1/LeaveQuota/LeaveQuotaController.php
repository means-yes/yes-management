<?php

namespace App\Http\Controllers\Api\V1\LeaveQuota;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Models\LeaveQuota;
use App\Models\Role;
use App\Models\User;
use App\Support\LeaveQuota\QuotaManager;
use App\Support\LeaveQuota\QuotaRule;
use App\Support\LeaveQuota\QuotaView;
use App\Support\RoleCatalog;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * โควตาวันลา (Feature 6) · รูปแบบ response ตรงกับ frontend/src/api/leaveQuota.js
 * ADR-0006 ชั้นที่ 1 ตรวจ role ที่ route · ชั้นที่ 2 Employee::visibleTo (บริษัทอื่นและทีมอื่นของ Lead ได้ 404)
 * ชั้นที่ 3 HR และ Admin ปรับยอดได้เฉพาะพนักงานที่บัญชีเป็น Employee หรือ Lead และห้ามปรับของตนเอง
 */
class LeaveQuotaController extends Controller
{
    /** โควตาของตนเอง (ทุก role) */
    public function mine(Request $request): array
    {
        $employee = $request->user()->employee;
        if ($employee === null) {
            throw new ApiException(404, 'EMPLOYEE_NOT_FOUND', 'ไม่พบข้อมูลพนักงานในระบบ');
        }

        return ['data' => $this->envelope($employee, $this->year($request), true)];
    }

    /** โควตาของพนักงานรายคน (SA, ADMIN, HR บริษัทตน · LEAD ทีมตน) · HR ขึ้นไปเห็นทุกประเภท */
    public function show(Request $request, int $employee): array
    {
        $byGender = ! $request->user()->hasRole(Role::SUPER_ADMIN, Role::ADMIN, Role::HR);

        return ['data' => $this->envelope($this->findVisible($request, $employee), $this->year($request), $byGender)];
    }

    /** ปรับยอดสิทธิ์ทั้งปี (SA, ADMIN, HR) */
    public function adjust(Request $request, int $employee, int $quota): array
    {
        $target = $this->findVisible($request, $employee);
        /** @var User $actor */
        $actor = $request->user();

        if ($target->id === $actor->employee_id) {
            throw new ApiException(403, 'FORBIDDEN_ROLE', 'ไม่สามารถปรับยอดโควตาวันลาของตนเองได้');
        }
        $targetRole = $target->user?->roleCode();
        if (! $actor->isSuperAdmin() && $targetRole !== null && ! in_array($targetRole, RoleCatalog::GENERAL_ROLES, true)) {
            throw new ApiException(403, 'FORBIDDEN_ROLE', 'ท่านปรับยอดโควตาได้เฉพาะพนักงานที่มีบทบาท Employee หรือ Lead');
        }

        $record = LeaveQuota::with(['leaveType', 'employee.org'])->where('employee_id', $target->id)->find($quota);
        if ($record === null) {
            throw new ApiException(404, 'QUOTA_NOT_FOUND', 'ไม่พบรายการโควตาวันลาที่ต้องการปรับยอด');
        }

        $halfDay = fn (string $attr, mixed $value, \Closure $fail) => fmod((float) $value * 2, 1.0) !== 0.0
            ? $fail('จำนวนวันต้องเป็นทวีคูณของครึ่งวัน (0.5)') : null;
        $data = $request->validate([
            'mode' => ['required', Rule::in(['set', 'delta'])],
            'new_entitled_days' => ['required_if:mode,set', 'nullable', 'numeric', 'min:0', 'max:365', $halfDay],
            'delta_days' => ['required_if:mode,delta', 'nullable', 'numeric', 'between:-365,365', 'not_in:0', $halfDay],
            'reason' => ['required', 'string', 'max:500'],
        ], [
            'mode.*' => 'กรุณาเลือกวิธีปรับยอด (set หรือ delta)',
            'new_entitled_days.required_if' => 'กรุณาระบุสิทธิ์ต่อปีใหม่',
            'new_entitled_days.min' => 'กรุณาระบุสิทธิ์ต่อปีใหม่ตั้งแต่ 0 ขึ้นไป',
            'delta_days.required_if' => 'กรุณาระบุจำนวนวันที่ต้องการปรับเพิ่มหรือลด',
            'delta_days.not_in' => 'กรุณาระบุจำนวนวันที่ต้องการปรับเพิ่มหรือลด (ต้องไม่เป็น 0)',
            '*.numeric' => 'กรุณาระบุจำนวนวันเป็นตัวเลข',
            'reason.required' => 'กรุณาระบุเหตุผลในการปรับยอดวันลา',
            'reason.max' => 'เหตุผลยาวได้ไม่เกิน 500 ตัวอักษร',
        ]);
        if (trim($data['reason']) === '') {
            throw new ApiException(422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', ['reason' => ['กรุณาระบุเหตุผลในการปรับยอดวันลา']]);
        }

        $value = (float) ($data['mode'] === 'set' ? $data['new_entitled_days'] : $data['delta_days']);
        QuotaManager::adjust($record, $data['mode'], $value, trim($data['reason']), $actor);

        $record = $record->fresh('leaveType');

        return ['data' => $this->item($record, QuotaView::unpaidUsed([$record->employee_id], $record->year)), 'message' => 'ปรับยอดโควตาวันลาเรียบร้อยแล้ว'];
    }

    /** ภาพรวมรายบุคคล (SA, ADMIN, HR บริษัทตน · LEAD ทีมตน) */
    public function summary(Request $request): array
    {
        $data = $request->validate([
            'year' => ['nullable', 'integer', 'between:2000,2100'],
            'company_id' => ['nullable', 'integer'],
            'team_id' => ['nullable', 'integer'],
        ]);
        $year = (int) ($data['year'] ?? now()->year);

        $employees = Employee::query()->visibleTo($request->user())
            ->with(['profile', 'user', 'currentPeriod'])
            ->where('status', Employee::STATUS_ACTIVE)
            ->when(isset($data['company_id']), fn (Builder $q) => $q->whereHas('org', fn (Builder $o) => $o->where('company_id', $data['company_id'])))
            ->when(isset($data['team_id']), fn (Builder $q) => $q->whereHas('org', fn (Builder $o) => $o->where('team_id', $data['team_id'])))
            ->orderBy('employee_code')
            ->get()
            // ปีที่ยังไม่ได้เริ่มงานไม่มีโควตา จึงไม่แสดงในภาพรวม
            ->filter(fn (Employee $e) => in_array($year, QuotaManager::availableYears($e), true));
        $unpaid = QuotaView::unpaidUsed($employees->pluck('id')->all(), $year);

        return ['data' => [
            'year' => $year,
            'current_year' => now()->year,
            'available_years' => range(now()->year, now()->year - 2),
            'items' => $employees->map(fn (Employee $e) => [
                'employee_id' => $e->id,
                'employee_code' => $e->employee_code,
                'full_name_th' => $e->displayName(),
                'is_probation' => QuotaManager::inProbation($e, now()),
                'quotas' => QuotaManager::forYear($e, $year)
                    ->filter(fn (LeaveQuota $q) => QuotaRule::allows($q->leaveType, $e) && $this->isUsable($q, $unpaid))
                    ->map(fn (LeaveQuota $q) => $this->item($q, $unpaid))->values()->all(),
            ])->values()->all(),
        ]];
    }

    private function year(Request $request): int
    {
        $request->validate(['year' => ['nullable', 'integer', 'between:2000,2100']], ['year.*' => 'ปีไม่ถูกต้อง']);

        return $request->filled('year') ? $request->integer('year') : now()->year;
    }

    private function findVisible(Request $request, int $id): Employee
    {
        $employee = Employee::query()->visibleTo($request->user())->with(['user', 'currentPeriod', 'org'])->find($id);
        if ($employee === null) {
            throw new ApiException(404, 'EMPLOYEE_NOT_FOUND', 'ไม่พบข้อมูลพนักงานในระบบ');
        }

        return $employee;
    }

    /** @param  bool  $byGender  ซ่อนประเภทที่ใช้กับเพศของพนักงานไม่ได้ (ลาคลอดเฉพาะพนักงานหญิง) */
    private function envelope(Employee $employee, int $year, bool $byGender): array
    {
        $unpaid = QuotaView::unpaidUsed([$employee->id], $year);
        $inProbation = QuotaManager::inProbation($employee, now());
        // ลาคลอดเห็นเฉพาะพนักงานหญิงทุกมุมมอง และประเภทสำหรับ Intern เห็นเฉพาะ Intern (Intern เห็นเฉพาะประเภทนี้ · 21 ธ.ค. 2569)
        // มุมมองที่ไม่ใช่ HR ขึ้นไป (พนักงานดูของตนเองหรือ Lead ดูทีม) ซ่อนแถวที่ใช้ไม่ได้
        // (สิทธิ์ ยกมา ใช้ไปเป็น 0 และลาไม่รับค่าจ้างไม่ได้ เช่น ประเภทที่ยังไม่ได้สิทธิ์ช่วงทดลองงาน) · HR ขึ้นไปเห็นแถว 0 เพื่อใช้ปรับยอด
        $quotas = QuotaManager::forYear($employee, $year)
            ->filter(fn (LeaveQuota $q) => QuotaRule::allows($q->leaveType, $employee))
            ->filter(fn (LeaveQuota $q) => ! $byGender || $this->isUsable($q, $unpaid));

        return [
            'employee_id' => $employee->id,
            'year' => $year,
            'current_year' => now()->year,
            'available_years' => QuotaManager::availableYears($employee),
            'is_probation' => $inProbation,
            // วันหมดอายุของวันยกมายังไม่เปิดใช้ (er-diagram.md หัวข้อ ง.)
            'carry_over_until' => null,
            'quotas' => $quotas->map(fn (LeaveQuota $q) => $this->item($q, $unpaid))->values()->all(),
        ];
    }

    /**
     * แถวโควตานี้ใช้งานได้จริงหรือมีประวัติ: มีสิทธิ์ ยกมา หรือใช้ไปแล้ว หรือลาแบบไม่รับค่าจ้างได้
     *
     * @param  array<int, array<int, float>>  $unpaid  ผลจาก QuotaView::unpaidUsed()
     */
    private function isUsable(LeaveQuota $q, array $unpaid): bool
    {
        return (float) $q->entitled_days > 0 || (float) $q->carried_days > 0 || (float) $q->used_days > 0
            || QuotaView::fields($q, $unpaid)['allows_unpaid'];
    }

    /** @param  array<int, array<int, float>>  $unpaid  ผลจาก QuotaView::unpaidUsed() */
    private function item(LeaveQuota $quota, array $unpaid): array
    {
        return [
            'id' => $quota->id,
            'leave_type_id' => $quota->leave_type_id,
            'leave_type_name' => $quota->leaveType?->name,
            'year' => $quota->year,
            'entitled_days' => $quota->entitled_days,
            'carried_days' => $quota->carried_days,
            'used_days' => $quota->used_days,
            // entitled / used / remaining เป็นวันรับค่าจ้าง · ด้านล่างคือวันสูงสุดรวมไม่รับค่าจ้าง (11 ธ.ค. 2569)
            'remaining_days' => $quota->remaining(),
            ...QuotaView::fields($quota, $unpaid),
            'source' => $quota->source,
            'carry_over_until' => null,
            'updated_at' => $quota->updated_at?->toIso8601String(),
        ];
    }
}
