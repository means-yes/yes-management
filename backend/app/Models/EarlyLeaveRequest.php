<?php

namespace App\Models;

use App\Models\Concerns\HasApprovalSteps;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * ER: EARLY_LEAVE_REQUEST · คำขอออกก่อนเวลา (Feature 4 · ผู้ดูแลโครงการตัดสิน 16 ธ.ค. 2569)
 * ยื่นล่วงหน้าหรือย้อนหลังได้ · ผู้อนุมัติตาม APPROVAL_FLOW · ไม่มีผลต่อสถานะสายหรือขาดและไม่ตัดวันลา
 */
class EarlyLeaveRequest extends Model
{
    use HasApprovalSteps;

    public const PENDING = 'pending';

    public const APPROVED = 'approved';

    public const REJECTED = 'rejected';

    /** สถานะที่กันการยื่นซ้ำในวันเดียวกัน (ไม่อนุมัติแล้วยื่นใหม่ได้) */
    public const ACTIVE = [self::PENDING, self::APPROVED];

    protected $fillable = ['employee_id', 'work_date', 'leave_time', 'reason', 'status', 'approver_id', 'edited_at'];

    protected function casts(): array
    {
        return ['work_date' => 'date:Y-m-d', 'edited_at' => 'datetime'];
    }

    /** ผู้ยื่นแก้หรือยกเลิกคำขอเองได้ก่อนอนุมัติขั้นแรก (25 ธ.ค. 2569) · หน้าจอใช้ค่าเดียวกันนี้ (can_edit, can_cancel) */
    public function canBeEdited(): bool
    {
        return $this->status === self::PENDING && ! $this->hasPassedStep();
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approver_id');
    }

    /** รูปประกอบคำขอ (ไม่บังคับ · 25 ธ.ค. 2569) */
    public function attachments(): HasMany
    {
        return $this->hasMany(Attachment::class);
    }

    /** ADR-0006 ชั้นที่ 2: เห็นเฉพาะคำขอของพนักงานที่ผู้ใช้มองเห็น (Admin และ HR บริษัทตน · Super admin ทุกบริษัท) */
    public function scopeVisibleTo(Builder $query, User $actor): Builder
    {
        return $query->whereHas('employee', fn (Builder $e) => $e->visibleTo($actor));
    }

    /** คำขอออกก่อนเวลาที่อนุมัติแล้วของวันนั้น (ใช้ติดป้าย "ออกก่อนเวลา (อนุมัติแล้ว)") · ไม่มี = null */
    public static function approvedFor(int $employeeId, string $workDate): ?self
    {
        return static::query()
            ->where('employee_id', $employeeId)
            ->whereDate('work_date', $workDate)
            ->where('status', self::APPROVED)
            ->latest('id')
            ->first();
    }
}
