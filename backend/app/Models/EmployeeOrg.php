<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

// ER: EMPLOYEE_ORG · 1 ต่อ 1 กับ EMPLOYEE
class EmployeeOrg extends Model
{
    /** สถานที่ทำงาน · office = บริษัทที่สังกัด (ค่าเริ่มต้น), wfh = Work From Home (check in ไม่ตรวจจุดลงเวลา) */
    public const WORK_PLACE_OFFICE = 'office';

    public const WORK_PLACE_WFH = 'wfh';

    protected $fillable = ['employee_id', 'company_id', 'team_id', 'position_id', 'location_id', 'work_place', 'require_attendance', 'job_level', 'start_date'];

    protected function casts(): array
    {
        return ['start_date' => 'date:Y-m-d', 'require_attendance' => 'boolean'];
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function team(): BelongsTo
    {
        return $this->belongsTo(Team::class);
    }

    public function position(): BelongsTo
    {
        return $this->belongsTo(Position::class);
    }

    public function location(): BelongsTo
    {
        return $this->belongsTo(OfficeLocation::class, 'location_id');
    }

    public function isWorkFromHome(): bool
    {
        return $this->work_place === self::WORK_PLACE_WFH;
    }

    /**
     * ต้องลงเวลาเข้า-ออกงานหรือไม่ (ผู้ดูแลโครงการตัดสิน 17 ธ.ค. 2569)
     * Work From Home ไม่ต้องลงเวลาเสมอ · นอกนั้นตาม require_attendance (ค่าเริ่มต้น true)
     * ไม่ต้องลงเวลา = check in ไม่ได้ ไม่นับสายหรือขาด และ Dashboard ไม่นับเป็นยังไม่ check in
     */
    public function requiresAttendance(): bool
    {
        return ! $this->isWorkFromHome() && $this->require_attendance !== false;
    }
}
