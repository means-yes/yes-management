<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * ER: APPROVAL_FLOW · ลำดับขั้นอนุมัติของคำขอแต่ละประเภท (Feature 7 และ 14 · ผู้ใช้สั่ง 25 ธ.ค. 2569 · ADR-0009)
 * ใช้ชุดเดียวกันทุกบริษัท · Super admin แก้ที่หน้าตั้งค่าระบบ แท็บสิทธิ์ตาม Role และลำดับอนุมัติ
 * อ่านจากฐานข้อมูลทุกครั้งและห้าม cache เพื่อให้ค่าที่แก้มีผลกับคำขอที่รออยู่ทันที
 */
class ApprovalFlow extends Model
{
    /** ใบลาของนักศึกษาฝึกงาน แยกจากใบลาทั่วไป (LEAVE_REQUEST.approval_step ไม่เป็น NULL) */
    public const TYPE_INTERN_LEAVE = 'intern_leave';

    public const TYPES = [
        ApprovalLog::TYPE_LEAVE,
        self::TYPE_INTERN_LEAVE,
        ApprovalLog::TYPE_TIME_CORRECTION,
        ApprovalLog::TYPE_EARLY_LEAVE,
        ApprovalLog::TYPE_ASSET,
        ApprovalLog::TYPE_RESIGNATION,
    ];

    public const TYPE_LABELS = [
        ApprovalLog::TYPE_LEAVE => 'ใบลา',
        self::TYPE_INTERN_LEAVE => 'ใบลาของ Intern',
        ApprovalLog::TYPE_TIME_CORRECTION => 'คำขอแก้เวลา',
        ApprovalLog::TYPE_EARLY_LEAVE => 'คำขอออกก่อนเวลา',
        ApprovalLog::TYPE_ASSET => 'คำขอทรัพย์สิน',
        ApprovalLog::TYPE_RESIGNATION => 'คำขอลาออก',
    ];

    /** ผู้อนุมัติที่เลือกได้ · LEAD = หัวหน้าทีมของผู้ยื่น (TEAM.lead_employee_id) ไม่ว่าหัวหน้าจะมี role ใด */
    public const APPROVERS = [Role::LEAD, Role::HR, Role::ADMIN, Role::SUPER_ADMIN];

    public const MAX_STEPS = 3;

    protected $fillable = ['request_type', 'steps'];

    protected function casts(): array
    {
        return ['steps' => 'array'];
    }

    /** @return list<list<string>> ลำดับขั้นปัจจุบัน · ไม่มีแถว = ว่าง ซึ่ง ApprovalSteps ส่งให้ Super admin */
    public static function stepsFor(string $type): array
    {
        return static::query()->where('request_type', $type)->first()?->steps ?? [];
    }

    /** ผู้อนุมัติคนนี้อยู่ในขั้นใดขั้นหนึ่งของประเภทนี้หรือไม่ */
    public static function includes(string $type, string $approver): bool
    {
        return in_array($approver, array_merge(...self::stepsFor($type)), true);
    }

    /** @return array<string, list<list<string>>> ลำดับขั้นของทุกประเภท เรียงตาม TYPES */
    public static function allSteps(): array
    {
        $rows = static::query()->pluck('steps', 'request_type');

        return collect(self::TYPES)->mapWithKeys(fn (string $type) => [$type => $rows[$type] ?? []])->all();
    }
}
