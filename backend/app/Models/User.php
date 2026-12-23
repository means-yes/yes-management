<?php

namespace App\Models;

use App\Notifications\ResetPasswordNotification;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

// ER: USER_ACCOUNT · บัญชี login 1 บัญชีต่อพนักงาน 1 คน ใช้อีเมลบริษัทเป็นชื่อผู้ใช้
class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, Notifiable;

    protected $fillable = ['employee_id', 'role_id', 'email', 'password', 'is_active'];

    protected $hidden = ['password', 'remember_token'];

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'is_active' => 'boolean',
        ];
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function role(): BelongsTo
    {
        return $this->belongsTo(Role::class);
    }

    /** รูปโปรไฟล์ ไม่โหลดตัวรูป (content) เพราะใช้สร้าง URL ในรายการเท่านั้น */
    public function avatar(): HasOne
    {
        return $this->hasOne(UserAvatar::class)->select(['id', 'user_id', 'version']);
    }

    public function roleCode(): ?string
    {
        return $this->role?->code;
    }

    public function hasRole(string ...$codes): bool
    {
        return in_array($this->roleCode(), $codes, true);
    }

    public function isSuperAdmin(): bool
    {
        return $this->hasRole(Role::SUPER_ADMIN);
    }

    /** บริษัทที่บัญชีนี้สังกัด (EMPLOYEE_ORG.company_id) ใช้แยกข้อมูลตามบริษัท (ADR-0006 ชั้นที่ 2) */
    public function companyId(): ?int
    {
        return $this->employee?->org?->company_id;
    }

    /**
     * ADR-0006 ชั้นที่ 2: บัญชีที่ผู้ใช้คนนี้มองเห็นได้
     * Super admin เห็นทั้ง 2 บริษัท คนอื่นเห็นเฉพาะบริษัทของตน
     * ผลที่หาไม่เจอจาก scope นี้ต้องตอบ 404 ไม่ใช่ 403 เพื่อไม่บอกว่ามีข้อมูลอยู่
     */
    public function scopeVisibleTo(Builder $query, User $actor): Builder
    {
        if ($actor->isSuperAdmin()) {
            return $query;
        }

        $companyId = $actor->companyId();

        return $query->whereHas('employee.org', fn (Builder $org) => $org->where('company_id', $companyId ?? 0));
    }

    /** บัญชีที่ login ได้ต้องเปิดอยู่ ยืนยันอีเมลแล้ว และตั้งรหัสผ่านแล้ว */
    public function canSignIn(): bool
    {
        return $this->is_active && $this->email_verified_at !== null && $this->password !== null;
    }

    public function hasPendingSetup(): bool
    {
        return $this->password === null;
    }

    public function sendPasswordResetNotification($token): void
    {
        $this->notify(new ResetPasswordNotification($token));
    }
}
