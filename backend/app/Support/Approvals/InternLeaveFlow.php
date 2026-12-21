<?php

namespace App\Support\Approvals;

use App\Models\Employee;
use App\Models\LeaveRequest;
use App\Models\Role;
use App\Models\Team;
use App\Models\User;

/**
 * ขั้นอนุมัติใบลาของนักศึกษาฝึกงาน (ผู้ใช้สั่ง 21 ธ.ค. 2569 · test-plan IN6–IN9)
 *
 * - ขั้น 1 (lead): หัวหน้าของทีมที่ Intern สังกัด (TEAM.lead_employee_id) ไม่ว่าหัวหน้าจะมี role ใด
 * - ขั้น 2 (hr): HR, Admin หรือ Super admin ของบริษัทเดียวกับ Intern (Super admin ทุกบริษัท)
 * - Intern ที่ไม่มีทีม หรือทีมไม่มีหัวหน้าที่ยังทำงานอยู่ เริ่มที่ขั้น hr ทันที
 * - ใบที่รอขั้น lead แต่ภายหลังทีมไม่มีหัวหน้าแล้ว (ย้ายทีม ปลดหัวหน้า) ถือเป็นขั้น hr เพื่อไม่ให้ใบค้าง
 * - หักโควตาเฉพาะตอนอนุมัติขั้นสุดท้าย · ปฏิเสธขั้นใดก็จบที่ปฏิเสธ
 */
class InternLeaveFlow
{
    /** รหัสพนักงานของหัวหน้าทีมที่อนุมัติขั้น 1 ได้ · null = ไม่มีหัวหน้าที่อนุมัติได้ */
    public static function teamLeadIdOf(Employee $intern): ?int
    {
        $teamId = $intern->org?->team_id;
        if ($teamId === null) {
            return null;
        }
        $leadId = Team::whereKey($teamId)->value('lead_employee_id');
        if ($leadId === null || (int) $leadId === $intern->id) {
            return null;
        }

        return Employee::whereKey($leadId)->where('status', Employee::STATUS_ACTIVE)->exists() ? (int) $leadId : null;
    }

    public static function initialStep(Employee $intern): string
    {
        return self::teamLeadIdOf($intern) !== null ? LeaveRequest::STEP_LEAD : LeaveRequest::STEP_HR;
    }

    /** ขั้นที่ใบลารออยู่จริง ณ ตอนนี้ · null = ใบลาทั่วไป (ไม่ใช่ขั้นตอนของ Intern) */
    public static function currentStep(LeaveRequest $leave): ?string
    {
        if ($leave->approval_step === LeaveRequest::STEP_LEAD && self::teamLeadIdOf($leave->employee) === null) {
            return LeaveRequest::STEP_HR;
        }

        return $leave->approval_step;
    }

    /** ผู้ใช้คนนี้ตัดสินใบลา Intern ในขั้นปัจจุบันได้หรือไม่ (ไม่รวมกติกาห้ามตัดสินใบของตนเอง ซึ่งตรวจใน ApprovalService) */
    public static function canDecide(LeaveRequest $leave, User $actor): bool
    {
        return match (self::currentStep($leave)) {
            LeaveRequest::STEP_LEAD => $actor->employee_id !== null && (int) $actor->employee_id === self::teamLeadIdOf($leave->employee),
            LeaveRequest::STEP_HR => $actor->isSuperAdmin()
                || ($actor->hasRole(Role::ADMIN, Role::HR) && $actor->companyId() !== null
                    && (int) $actor->companyId() === (int) $leave->employee->org?->company_id),
            default => false,
        };
    }
}
