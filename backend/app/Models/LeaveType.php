<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * ประเภทลาและกติกาของแต่ละประเภท (Feature 14) · ใช้ร่วมกันทุกบริษัท
 * default_days = วันลาที่ได้รับค่าจ้างต่อปี (โควตา) · max_days = วันลาสูงสุดต่อปีรวมลาไม่รับค่าจ้าง (NULL = ไม่จำกัด)
 * วันที่เกิน default_days แต่ไม่เกิน max_days เป็นลาไม่รับค่าจ้าง (ทีมตกลง 11 ธ.ค. 2569)
 * intern_only = ประเภทสำหรับนักศึกษาฝึกงาน: Intern ยื่นได้เฉพาะประเภทนี้ และพนักงานอื่นยื่นไม่ได้ (21 ธ.ค. 2569)
 */
class LeaveType extends Model
{
    public const FIELDS = ['name', 'name_en', 'team_overlap_ok', 'cert_required_days', 'default_days', 'max_days', 'probation_exempt', 'counts_holidays', 'intern_only'];

    protected $fillable = self::FIELDS;

    protected function casts(): array
    {
        return [
            'team_overlap_ok' => 'boolean',
            'cert_required_days' => 'integer',
            'default_days' => 'float',
            'max_days' => 'float',
            'probation_exempt' => 'boolean',
            'counts_holidays' => 'boolean',
            'intern_only' => 'boolean',
        ];
    }
}
