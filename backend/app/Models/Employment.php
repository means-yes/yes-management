<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * ER: EMPLOYMENT · ฟอร์มหน้า 3 · เก็บเฉพาะรอบการจ้างปัจจุบัน
 * work_in_time เป็นที่เดียวที่เก็บเวลาเข้างานรายคน (Feature 4 ใช้คิดสาย)
 */
class Employment extends Model
{
    public const PROBATIONARY = 'probationary';

    /** นักศึกษาฝึกงาน · ฟอร์มนักศึกษาฝึกงานตั้งค่านี้ให้เองคู่กับ role INTERN (21 ธ.ค. 2569) */
    public const INTERN = 'intern';

    protected $fillable = [
        'employee_id', 'supervisor_id', 'calendar_id', 'employee_type', 'employment_type', 'manpower_type',
        'contract_end_date', 'internship_start_date', 'internship_end_date', 'internship_alerted_at',
        'license_no', 'work_in_time', 'work_out_time',
    ];

    protected $hidden = ['license_no'];

    protected function casts(): array
    {
        return [
            'contract_end_date' => 'date:Y-m-d',
            'internship_start_date' => 'date:Y-m-d',
            'internship_end_date' => 'date:Y-m-d',
            'internship_alerted_at' => 'datetime',
            'license_no' => 'encrypted',
        ];
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function calendar(): BelongsTo
    {
        return $this->belongsTo(HolidayCalendar::class, 'calendar_id');
    }

    public function supervisor(): BelongsTo
    {
        return $this->belongsTo(Employee::class, 'supervisor_id');
    }
}
