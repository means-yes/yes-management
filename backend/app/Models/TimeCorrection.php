<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** ER: TIME_CORRECTION · Feature 4 ยื่นคำขอ ส่วนการอนุมัติ (เฉพาะ Super admin) อยู่ใน Feature 7 */
class TimeCorrection extends Model
{
    public const PENDING = 'pending';

    public const APPROVED = 'approved';

    public const REJECTED = 'rejected';

    protected $fillable = ['attendance_id', 'approver_id', 'new_check_in', 'new_check_out', 'reason', 'status'];

    protected function casts(): array
    {
        return [
            'new_check_in' => 'datetime',
            'new_check_out' => 'datetime',
        ];
    }

    public function attendance(): BelongsTo
    {
        return $this->belongsTo(Attendance::class);
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approver_id');
    }

    /** รูปหลักฐานประกอบคำขอ (ไม่บังคับ) */
    public function attachments(): HasMany
    {
        return $this->hasMany(Attachment::class);
    }
}
