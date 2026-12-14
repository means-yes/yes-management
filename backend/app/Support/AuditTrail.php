<?php

namespace App\Support;

use App\Models\AuditLog;
use App\Models\User;

/**
 * บันทึกการเปลี่ยนแปลงข้อมูลสำคัญลง AUDIT_LOG (หน้าประวัติระบบของ CEO)
 * target_table ใช้ชื่อตาม ER (เช่น USER_ACCOUNT) เพื่อให้ตรงกับตัวกรองในหน้าจอ
 */
class AuditTrail
{
    public const CREATE = 'create';

    public const UPDATE = 'update';

    public const DELETE = 'delete';

    /**
     * @param  array<string, mixed>|null  $old
     * @param  array<string, mixed>|null  $new
     */
    public static function record(
        ?User $actor,
        string $action,
        string $targetTable,
        int $targetId,
        ?array $old,
        ?array $new,
        ?int $companyId = null,
        ?string $reason = null,
    ): AuditLog {
        return AuditLog::create([
            'user_id' => $actor?->id,
            'company_id' => $companyId,
            'action' => $action,
            'target_table' => $targetTable,
            'target_id' => $targetId,
            'old_values' => $old,
            'new_values' => $new,
            'reason' => $reason !== null && trim($reason) !== '' ? trim($reason) : null,
        ]);
    }
}
