<?php

namespace App\Support\Approvals;

use App\Models\Employee;
use App\Models\Role;
use App\Models\TimeCorrection;
use App\Models\User;
use App\Support\Notifications\Notifier;
use App\Support\RoleCatalog;

/**
 * ขั้นอนุมัติคำขอแก้เวลา (ผู้ใช้สั่ง 24 ธ.ค. 2569 · test-plan TF1–TF9)
 *
 * - ขั้น 1 (lead): หัวหน้าของทีมที่ผู้ยื่นสังกัด (TEAM.lead_employee_id) ไม่ว่าหัวหน้าจะมี role ใด
 * - ขั้น 2 (hr): HR หรือ Admin ของบริษัทเดียวกับผู้ยื่น
 * - ขั้น 3 (sa): Super admin · เวลาใน ATTENDANCE เปลี่ยนเฉพาะเมื่ออนุมัติขั้นนี้ และ Super admin ตัดสินขั้น 1 และ 2 แทนไม่ได้
 * - ขั้นที่ไม่มีผู้อนุมัติถูกข้าม เพื่อไม่ให้คำขอค้าง และตรวจใหม่ทุกครั้ง (ปลดหัวหน้าหรือปิดบัญชีระหว่างรอก็ไม่ค้าง):
 *   lead ข้ามเมื่อไม่มีทีม ไม่มีหัวหน้าที่ยังทำงาน หรือผู้ยื่นเป็นหัวหน้าเอง
 *   hr ข้ามเมื่อบริษัทไม่มีบัญชี HR / Admin ที่ใช้งานได้ หรือผู้ยื่นเป็น HR, Admin, Super admin (กติกาเดียวกับคำขอออกก่อนเวลา)
 * - approval_step เป็น NULL = คำขอที่ยื่นก่อนมีขั้นอนุมัติ เริ่มที่ขั้น 1 เหมือนคำขอใหม่ · ถ้า HR อนุมัติไปแล้ว (hr_approved_at) ไปต่อที่ขั้น sa
 */
class TimeCorrectionFlow
{
    /** ขั้นแรกที่มีผู้อนุมัติ นับจากขั้นที่ระบุ */
    public static function resolve(string $step, Employee $requester): string
    {
        if ($step === TimeCorrection::STEP_LEAD) {
            if (InternLeaveFlow::teamLeadIdOf($requester) !== null) {
                return TimeCorrection::STEP_LEAD;
            }
            $step = TimeCorrection::STEP_HR;
        }

        return $step === TimeCorrection::STEP_HR && self::hasHrApprover($requester) ? TimeCorrection::STEP_HR : TimeCorrection::STEP_SA;
    }

    /** ขั้นที่คำขอรออยู่จริง ณ ตอนนี้ */
    public static function currentStep(TimeCorrection $correction): string
    {
        $step = $correction->approval_step ?? ($correction->hr_approved_at !== null ? TimeCorrection::STEP_SA : TimeCorrection::STEP_LEAD);

        return self::resolve($step, $correction->attendance->employee);
    }

    /** ผู้ใช้คนนี้ตัดสินคำขอในขั้นปัจจุบันได้หรือไม่ (ไม่รวมกติกาห้ามตัดสินคำขอของตนเอง ซึ่งตรวจใน ApprovalService) */
    public static function canDecide(TimeCorrection $correction, User $actor): bool
    {
        $requester = $correction->attendance->employee;

        return match (self::currentStep($correction)) {
            TimeCorrection::STEP_LEAD => $actor->employee_id !== null && (int) $actor->employee_id === InternLeaveFlow::teamLeadIdOf($requester),
            TimeCorrection::STEP_HR => $actor->hasRole(Role::ADMIN, Role::HR) && $actor->companyId() !== null
                && (int) $actor->companyId() === (int) $requester->org?->company_id,
            default => $actor->isSuperAdmin(),
        };
    }

    private static function hasHrApprover(Employee $requester): bool
    {
        $role = $requester->user?->roleCode();
        $companyId = $requester->org?->company_id;
        if ($companyId === null || ($role !== null && ! in_array($role, RoleCatalog::GENERAL_ROLES, true))) {
            return false;
        }

        return Notifier::usersWithRoles($companyId, [Role::ADMIN, Role::HR])->isNotEmpty();
    }
}
