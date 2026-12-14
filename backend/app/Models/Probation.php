<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * ER: PROBATION (Feature 8) · นับทุกวันรวมวันหยุด โดยนับวันเริ่มเป็นวันที่ 1 · ไม่มีการขยายเวลาทดลองงาน
 * days เก็บจำนวนวันที่ใช้ตอนสร้าง เพื่อให้รอบที่เริ่มไปแล้วไม่เปลี่ยนเมื่อ Super admin แก้ค่าในหน้าตั้งค่า
 */
class Probation extends Model
{
    public const STAGE_PRE = 'pre_probation';

    public const STAGE_MAIN = 'probation';

    public const STATUS_IN = 'in_probation';

    public const STATUS_PASSED = 'passed';

    public const STATUS_FAILED = 'failed';

    protected $fillable = [
        'employee_id', 'period_id', 'stage', 'status', 'days', 'start_date', 'end_date', 'alert_date', 'result', 'alerted_at',
    ];

    protected function casts(): array
    {
        return [
            'days' => 'integer',
            'start_date' => 'date:Y-m-d',
            'end_date' => 'date:Y-m-d',
            'alert_date' => 'date:Y-m-d',
            'alerted_at' => 'datetime',
        ];
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function period(): BelongsTo
    {
        return $this->belongsTo(EmploymentPeriod::class, 'period_id');
    }

    /** ADR-0006 ชั้นที่ 2: เห็นเฉพาะทดลองงานของพนักงานที่ผู้ใช้มองเห็น */
    public function scopeVisibleTo(Builder $query, User $actor): Builder
    {
        return $query->whereHas('employee', fn (Builder $e) => $e->visibleTo($actor));
    }
}
