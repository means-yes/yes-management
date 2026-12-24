<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * ER: PATCH_NOTE · รายการอัปเดตระบบ (Feature 16 · ผู้ใช้สั่งเพิ่ม 18 ธ.ค. 2569)
 * ใช้ร่วมกันทั้ง 2 บริษัท จึงไม่มี scope แยกบริษัท (ข้อยกเว้นของ ADR-0006 ชั้นที่ 2)
 */
class PatchNote extends Model
{
    /** อัปเดตที่ทุก role เห็น */
    public const PERSONAL = 'personal';

    /** อัปเดตที่เฉพาะ Super admin, Admin และ HR เห็น */
    public const ADMIN = 'admin';

    public const AUDIENCES = [self::PERSONAL, self::ADMIN];

    public const TYPES = ['feature', 'improvement', 'fix'];

    /** เมนูที่เกี่ยวข้อง อิงเลข Feature ในเอกสารสรุป Feature (general = ทั้งระบบ) */
    public const MENUS = [
        'general',
        'accounts',      // F1
        'organization',  // F2
        'employees',     // F3
        'attendance',    // F4
        'leave',         // F5
        'leave_quota',   // F6
        'approvals',     // F7
        'probation',     // F8
        'holidays',      // F9
        'assets',        // F10
        'notifications', // F11
        'dashboard',     // F12
        'reports',       // F13
        'settings',      // F14
        'feedback',      // F15
        'patch_notes',   // F16
    ];

    /** ค่าที่บันทึกเมื่อไม่ระบุประเภทหรือเมนู (หน้าจอไม่จำแนกแล้ว · ผู้ใช้สั่ง 24 ธ.ค. 2569) */
    public const DEFAULT_TYPE = 'improvement';

    public const DEFAULT_MENU = 'general';

    /** ขอบเขตการดู: personal = เฉพาะอัปเดตส่วนตัว · all = ทั้งส่วนตัวและผู้ดูแล */
    public const SCOPE_PERSONAL = 'personal';

    public const SCOPE_ALL = 'all';

    public const SCOPES = [self::SCOPE_PERSONAL, self::SCOPE_ALL];

    /** role ที่ดูอัปเดตของผู้ดูแลได้ (ผู้ใช้เลือก 18 ธ.ค. 2569 · Lead ไม่รวม) */
    public const STAFF_ROLES = [Role::SUPER_ADMIN, Role::ADMIN, Role::HR];

    /** role ที่เพิ่ม แก้ และลบอัปเดตได้ */
    public const MANAGER_ROLES = [Role::SUPER_ADMIN];

    protected $fillable = ['slug', 'audience', 'type', 'menu', 'title', 'body', 'published_at', 'author_id'];

    protected function casts(): array
    {
        return ['published_at' => 'datetime'];
    }

    public function author(): BelongsTo
    {
        return $this->belongsTo(User::class, 'author_id');
    }

    public function reads(): HasMany
    {
        return $this->hasMany(PatchNoteRead::class);
    }

    public static function isStaff(User $user): bool
    {
        return $user->hasRole(...self::STAFF_ROLES);
    }

    public static function isManager(User $user): bool
    {
        return $user->hasRole(...self::MANAGER_ROLES);
    }

    /**
     * รายการที่อยู่ในขอบเขตการดู
     * - scope personal: เฉพาะ audience personal
     * - scope all: ทุก audience (ผู้เรียกต้องตรวจก่อนว่าเป็น STAFF_ROLES)
     * - $includeScheduled = false ตัดรายการที่ตั้งเวลาไว้ในอนาคตออก
     */
    public function scopeInScope(Builder $query, string $scope, bool $includeScheduled = false): Builder
    {
        return $query
            ->when($scope === self::SCOPE_PERSONAL, fn (Builder $q) => $q->where('audience', self::PERSONAL))
            ->when(! $includeScheduled, fn (Builder $q) => $q->where('published_at', '<=', now()));
    }

    /** รายการที่บัญชีนี้ยังไม่ได้อ่าน */
    public function scopeUnreadBy(Builder $query, User $user): Builder
    {
        return $query->whereDoesntHave('reads', fn (Builder $q) => $q->where('user_id', $user->id));
    }
}
