<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * ER: ATTENDANCE_PURGE_RANGE · ช่วงที่ล้างข้อมูลการลงเวลา (Feature 4 · ผู้ใช้สั่ง 22 ธ.ค. 2569 · test-plan AP8–AP10)
 * วันในช่วงนี้ไม่นับขาดงานทั้งวัน · company_id NULL = ทุกบริษัท · employee_ids NULL = ทุกคน · date_from NULL = ตั้งแต่แรก
 */
class AttendancePurgeRange extends Model
{
    public $timestamps = false;

    protected $fillable = ['company_id', 'employee_ids', 'date_from', 'date_to', 'purged_by', 'purged_at'];

    protected function casts(): array
    {
        return [
            'employee_ids' => 'array',
            'date_from' => 'date',
            'date_to' => 'date',
            'purged_at' => 'datetime',
        ];
    }

    /** วันที่ $date (Y-m-d) ของพนักงานคนนี้อยู่ในช่วงที่ล้างหรือไม่ */
    public function covers(int $employeeId, ?int $companyId, string $date): bool
    {
        return ($this->date_from === null || $date >= $this->date_from->toDateString())
            && $date <= $this->date_to->toDateString()
            && ($this->company_id === null || $this->company_id === $companyId)
            && ($this->employee_ids === null || in_array($employeeId, $this->employee_ids, true));
    }
}
