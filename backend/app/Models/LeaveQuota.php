<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * ER: LEAVE_QUOTA (Feature 6) · source = auto (ระบบคำนวณ) / manual (HR ปรับยอดเอง)
 * แถว auto ของปีปัจจุบันคำนวณใหม่จาก LEAVE_TYPE ทุกครั้งที่อ่าน ส่วนแถว manual คงค่าที่ HR ตั้งไว้
 */
class LeaveQuota extends Model
{
    public const AUTO = 'auto';

    public const MANUAL = 'manual';

    protected $fillable = ['employee_id', 'leave_type_id', 'year', 'entitled_days', 'used_days', 'carried_days', 'source'];

    protected function casts(): array
    {
        return [
            'year' => 'integer',
            'entitled_days' => 'float',
            'used_days' => 'float',
            'carried_days' => 'float',
        ];
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function leaveType(): BelongsTo
    {
        return $this->belongsTo(LeaveType::class);
    }

    public function remaining(): float
    {
        return $this->entitled_days + $this->carried_days - $this->used_days;
    }
}
