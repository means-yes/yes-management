<?php

namespace App\Models;

use App\Models\Concerns\HasApprovalSteps;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * ER: ASSET_REQUEST (Feature 10) · ผู้อนุมัติตาม APPROVAL_FLOW ค่าเริ่มต้น HR, Admin และ Super admin (test-plan A2)
 * ประเภทในฐานข้อมูลใช้ค่าตาม ER (change) ส่วน API ใช้ชื่อตามหน้าจอ (replace) แปลงที่ API_TYPES ที่เดียว
 */
class AssetRequest extends Model
{
    use HasApprovalSteps;

    public const BORROW = 'borrow';

    public const RETURN = 'return';

    public const CHANGE = 'change';

    /** ชื่อประเภทของ API → ค่าในฐานข้อมูล */
    public const API_TYPES = ['borrow' => self::BORROW, 'return' => self::RETURN, 'replace' => self::CHANGE];

    public const TYPE_LABELS = [self::BORROW => 'ขอยืม', self::RETURN => 'ขอคืน', self::CHANGE => 'ขอเปลี่ยน'];

    public const PENDING = 'pending';

    public const APPROVED = 'approved';

    public const REJECTED = 'rejected';

    /** ผู้ยื่นยกเลิกเองก่อนพิจารณา (บัค 22 ธ.ค. 2569 หน้าจอมีปุ่มยกเลิกแต่ไม่มี endpoint · test-plan AC1) */
    public const CANCELLED = 'cancelled';

    public const STATUSES = [self::PENDING, self::APPROVED, self::REJECTED, self::CANCELLED];

    protected $fillable = [
        'asset_id', 'employee_id', 'approver_id', 'type', 'reason', 'status',
        'replacement_asset_id', 'returned_status', 'returned_condition',
    ];

    protected function casts(): array
    {
        return ['asset_id' => 'integer', 'employee_id' => 'integer', 'replacement_asset_id' => 'integer'];
    }

    public function asset(): BelongsTo
    {
        return $this->belongsTo(Asset::class);
    }

    public function replacementAsset(): BelongsTo
    {
        return $this->belongsTo(Asset::class, 'replacement_asset_id');
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approver_id');
    }

    public function apiType(): string
    {
        return array_search($this->type, self::API_TYPES, true) ?: $this->type;
    }

    /** ADR-0006 ชั้นที่ 2: เห็นคำขอของทรัพย์สินในบริษัทที่ผู้ใช้มองเห็น (Super admin ทุกบริษัท) */
    public function scopeVisibleTo(Builder $query, User $actor): Builder
    {
        return $query->whereHas('asset', fn (Builder $a) => $a->visibleTo($actor));
    }
}
