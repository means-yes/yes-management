<?php

namespace App\Models\Concerns;

use App\Models\Role;

/**
 * ขั้นอนุมัติที่คำขอผ่านแล้ว (step_approvals · 25 ธ.ค. 2569) · ขั้นที่รออยู่คำนวณใน ApprovalSteps
 * แต่ละรายการ: as = อนุมัติในฐานะใด · by = USER_ACCOUNT.id · at = เวลา · skipped = ขั้นที่ข้ามเพราะไม่มีผู้อนุมัติ (by และ at เป็น null)
 */
trait HasApprovalSteps
{
    public function initializeHasApprovalSteps(): void
    {
        $this->mergeFillable(['step_approvals']);
        $this->mergeCasts(['step_approvals' => 'array']);
    }

    /** @return list<array{as: list<string>, by: ?int, at: ?string, skipped?: bool}> */
    public function passedSteps(): array
    {
        $stored = $this->step_approvals;
        if (! empty($stored)) {
            return $stored;
        }

        // คำขอที่ยื่นก่อนมี step_approvals (null) อ่านจากช่องเดิม · ขั้นก่อนหน้า approval_step ที่ไม่มีผู้อนุมัติคือขั้นที่ข้ามไปแล้ว
        // คำขอที่ยื่นหลังจากนั้นและยังไม่ผ่านขั้นใดเป็นรายการว่าง จึงไม่เดาขั้นที่ข้ามจาก approval_step
        $raw = $this->attributes;
        $step = ($stored === null ? $raw['approval_step'] ?? null : null) ?? (isset($raw['hr_approved_at']) ? 'sa' : 'lead');
        $passed = [];
        foreach (['lead' => [Role::LEAD], 'hr' => [Role::HR, Role::ADMIN]] as $key => $as) {
            if (isset($raw["{$key}_approved_at"])) {
                $passed[] = ['as' => $as, 'by' => $raw["{$key}_approver_id"] ?? null, 'at' => (string) $raw["{$key}_approved_at"]];
            } elseif ($key !== $step && ! ($key === 'hr' && $step === 'lead')) {
                $passed[] = ['as' => $as, 'by' => null, 'at' => null, 'skipped' => true];
            }
        }

        return $passed;
    }

    /** มีผู้อนุมัติอย่างน้อย 1 ขั้นแล้วหรือไม่ · ใช้กันการแก้ไขและถอนคำขอหลังอนุมัติขั้นแรก */
    public function hasPassedStep(): bool
    {
        return collect($this->passedSteps())->contains(fn (array $step) => empty($step['skipped']));
    }
}
