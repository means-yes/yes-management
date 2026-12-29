<?php

namespace App\Models;

use App\Models\Concerns\BelongsToCompany;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * ER: ASSET (Feature 10) · holder_id NULL = อยู่คลัง
 * สถานะในฐานข้อมูลใช้ค่าตาม ER (in_use) ส่วน API ใช้ชื่อตามหน้าจอ (borrowed) แปลงที่ API_STATUSES ที่เดียว
 */
class Asset extends Model
{
    use BelongsToCompany;

    public const AVAILABLE = 'available';

    public const IN_USE = 'in_use';

    public const REPAIR = 'repair';

    public const RETIRED = 'retired';

    public const STATUSES = [self::AVAILABLE, self::IN_USE, self::REPAIR, self::RETIRED];

    /** ชื่อสถานะของ API (frontend/src/api/assets.js) → ค่าในฐานข้อมูล */
    public const API_STATUSES = ['available' => self::AVAILABLE, 'borrowed' => self::IN_USE, 'repair' => self::REPAIR, 'retired' => self::RETIRED];

    /** ประเภทตาม er-diagram.md จ.1 ข้อ A7 พร้อมชื่อที่หน้าจอแสดง */
    public const TYPES = ['laptop' => 'คอมพิวเตอร์พกพา', 'monitor' => 'จอมอนิเตอร์', 'tablet' => 'แท็บเล็ต', 'accessory' => 'อุปกรณ์เสริม'];

    /**
     * ช่วงแสดงป้าย "ประกันใกล้หมด" (วัน) · เป็นช่วงแสดงผล ไม่ใช่กติกาคิดสิทธิ์
     * ย้ายไปอ่านจากการตั้งค่าการแจ้งเตือนเมื่อทำ Feature 11 (NOTIFICATION_SETTING)
     */
    public const WARRANTY_SOON_DAYS = 30;

    protected $fillable = ['asset_code', 'serial_number', 'company_id', 'holder_id', 'name', 'type', 'status', 'condition', 'warranty_end', 'assigned_at'];

    protected function casts(): array
    {
        return [
            'company_id' => 'integer',
            'holder_id' => 'integer',
            'warranty_end' => 'date:Y-m-d',
            'assigned_at' => 'date:Y-m-d',
        ];
    }

    public function holder(): BelongsTo
    {
        return $this->belongsTo(Employee::class, 'holder_id');
    }

    public function requests(): HasMany
    {
        return $this->hasMany(AssetRequest::class);
    }

    /** ไม่มีคำขอรออนุมัติ ทั้งเป็นชิ้นหลักและชิ้นที่ขอเปลี่ยนเป็น (กติกาเดียวกับ AssetService::ensureNoPending · test-plan AC2) */
    public function scopeWithoutPendingRequest(Builder $query): Builder
    {
        return $query->whereNotExists(fn ($q) => $q->selectRaw('1')->from((new AssetRequest)->getTable(), 'pending_req')
            ->where('pending_req.status', AssetRequest::PENDING)
            ->where(fn ($w) => $w->whereColumn('pending_req.asset_id', $this->qualifyColumn('id'))
                ->orWhereColumn('pending_req.replacement_asset_id', $this->qualifyColumn('id'))));
    }

    public function apiStatus(): string
    {
        return array_search($this->status, self::API_STATUSES, true) ?: $this->status;
    }

    public function warrantyExpiringSoon(): bool
    {
        if ($this->warranty_end === null || $this->status === self::RETIRED) {
            return false;
        }
        $today = now()->startOfDay();

        return $this->warranty_end->betweenIncluded($today, $today->copy()->addDays(self::WARRANTY_SOON_DAYS));
    }
}
