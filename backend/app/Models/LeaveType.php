<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** ประเภทลาและกติกาของแต่ละประเภท (Feature 14) · ใช้ร่วมกันทุกบริษัท */
class LeaveType extends Model
{
    public const FIELDS = ['name', 'team_overlap_ok', 'cert_required_days', 'default_days', 'probation_exempt', 'counts_holidays'];

    protected $fillable = self::FIELDS;

    protected function casts(): array
    {
        return [
            'team_overlap_ok' => 'boolean',
            'cert_required_days' => 'integer',
            'default_days' => 'float',
            'probation_exempt' => 'boolean',
            'counts_holidays' => 'boolean',
        ];
    }
}
