<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * ER: ATTENDANCE (Feature 4) · 1 แถวต่อคนต่อวัน · ทุกเวลาบันทึกตามเวลาเซิร์ฟเวอร์ (test-plan L9)
 * การยกเว้นสายดูจาก exception_note ที่ไม่ว่าง (คอลัมน์ is_exempt ยังเป็นข้อเสนอ er-diagram.md จ.1 ข้อ A1)
 */
class Attendance extends Model
{
    public const ON_TIME = 'on_time';

    public const LATE = 'late';

    public const ABSENT_HALF_MORNING = 'absent_half_morning';

    /** เข้าหลังเวลาในวันที่มีใบลาครึ่งเช้า (หรือเต็มวัน) อนุมัติแล้ว ไม่นับสายและไม่นับขาด (ผู้ใช้กำหนด 24 ธ.ค. 2569 · test-plan ML3) */
    public const LEAVE_HALF_MORNING = 'leave_half_morning';

    public const STATUSES = [self::ON_TIME, self::LATE, self::ABSENT_HALF_MORNING, self::LEAVE_HALF_MORNING];

    protected $fillable = ['employee_id', 'location_id', 'work_date', 'check_in', 'check_out', 'is_early_leave', 'early_leave_reason', 'ip_address', 'status', 'exception_note'];

    protected function casts(): array
    {
        return [
            'work_date' => 'date:Y-m-d',
            'check_in' => 'datetime',
            'check_out' => 'datetime',
            'is_early_leave' => 'boolean',
        ];
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function location(): BelongsTo
    {
        return $this->belongsTo(OfficeLocation::class, 'location_id');
    }

    public function corrections(): HasMany
    {
        return $this->hasMany(TimeCorrection::class)->orderByDesc('id');
    }

    public function isExempt(): bool
    {
        return $this->exception_note !== null && trim($this->exception_note) !== '';
    }

    /** ADR-0006 ชั้นที่ 2: เห็นเฉพาะการลงเวลาของพนักงานที่ผู้ใช้มองเห็น (Lead เห็นเฉพาะทีมตน · test-plan R6, R7) */
    public function scopeVisibleTo(Builder $query, User $actor): Builder
    {
        return $query->whereHas('employee', fn (Builder $e) => $e->visibleTo($actor));
    }
}
