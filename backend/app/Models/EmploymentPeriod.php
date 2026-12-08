<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** ER: EMPLOYMENT_PERIOD · ประวัติการจ้างแต่ละรอบ · end_date NULL = รอบปัจจุบัน */
class EmploymentPeriod extends Model
{
    public const END_REASONS = ['resigned', 'contract_end', 'probation_failed', 'terminated'];

    protected $fillable = ['employee_id', 'company_id', 'start_date', 'end_date', 'end_reason'];

    protected function casts(): array
    {
        return [
            'start_date' => 'date:Y-m-d',
            'end_date' => 'date:Y-m-d',
        ];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }
}
