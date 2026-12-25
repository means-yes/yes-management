<?php

namespace App\Models;

use App\Models\Concerns\HasApprovalSteps;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * ER: RESIGNATION_REQUEST · คำขอลาออก ผู้อนุมัติตาม APPROVAL_FLOW ค่าเริ่มต้น Super admin (Feature 3 · ผู้ใช้ยืนยันกติกา 18 ธ.ค. 2569)
 * pending = รออนุมัติ · approved = อนุมัติแล้ว (completed_at ว่าง = ยังไม่ถึงวันที่มีผล) · rejected = ไม่อนุมัติ
 */
class ResignationRequest extends Model
{
    use HasApprovalSteps;

    public const PENDING = 'pending';

    public const APPROVED = 'approved';

    public const REJECTED = 'rejected';

    protected $fillable = ['employee_id', 'end_date', 'end_reason', 'note', 'status', 'requested_by', 'approver_id', 'completed_at'];

    protected function casts(): array
    {
        return ['end_date' => 'date:Y-m-d', 'completed_at' => 'datetime'];
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function requester(): BelongsTo
    {
        return $this->belongsTo(User::class, 'requested_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approver_id');
    }

    /** คำขอที่ยังมีผลกับพนักงาน: รออนุมัติ หรืออนุมัติแล้วแต่ยังไม่ถึงวันที่มีผล (กันการยื่นซ้ำ และใช้ติดป้ายในรายชื่อพนักงาน) */
    public function scopeOpen(Builder $query): Builder
    {
        return $query->where(fn (Builder $q) => $q->where('status', self::PENDING)
            ->orWhere(fn (Builder $a) => $a->where('status', self::APPROVED)->whereNull('completed_at')));
    }

    /** ADR-0006 ชั้นที่ 2: เห็นเฉพาะคำขอของพนักงานที่ผู้ใช้มองเห็น */
    public function scopeVisibleTo(Builder $query, User $actor): Builder
    {
        return $query->whereHas('employee', fn (Builder $e) => $e->visibleTo($actor));
    }
}
