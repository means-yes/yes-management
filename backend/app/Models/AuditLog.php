<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use LogicException;

// ER: AUDIT_LOG · บันทึกได้อย่างเดียว แก้หรือลบไม่ได้
class AuditLog extends Model
{
    public const CREATED_AT = 'acted_at';

    public const UPDATED_AT = null;

    protected $fillable = ['user_id', 'company_id', 'action', 'target_table', 'target_id', 'old_values', 'new_values', 'reason'];

    protected function casts(): array
    {
        return [
            'old_values' => 'array',
            'new_values' => 'array',
            'acted_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::updating(fn () => throw new LogicException('AUDIT_LOG แก้ไขไม่ได้'));
        static::deleting(fn () => throw new LogicException('AUDIT_LOG ลบไม่ได้'));
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }
}
