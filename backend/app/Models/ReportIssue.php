<?php

namespace App\Models;

use App\Models\Concerns\BelongsToCompany;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** ประวัติการออกรายงานรายเดือน (Feature 13) · 1 แถวต่อการส่งออก 1 ครั้ง ไม่เก็บไฟล์ PDF */
class ReportIssue extends Model
{
    use BelongsToCompany;

    /** ชุดข้อมูลที่เลือกใส่ในรายงานได้ ลำดับเดียวกับหน้าจอ */
    public const SECTIONS = [
        'summary', 'trend', 'teams',
        'people', 'calendar', 'avg_times', 'late_absent', 'exemptions',
        'performance', 'performance_people', 'performance_sheets',
        'leaves', 'quotas',
        'approvals', 'corrections', 'early_leaves',
        'staff', 'probation', 'holidays',
        'assets_held', 'asset_requests', 'warranty',
    ];

    /** ชุดข้อมูลที่เลือกพนักงานเป็นรายคนได้ (employee_ids) */
    public const PERSON_SECTIONS = ['performance_people', 'performance_sheets'];

    public $timestamps = false;

    protected $fillable = ['company_id', 'team_id', 'month', 'sections', 'employee_ids', 'is_draft', 'issued_by', 'issued_at'];

    protected function casts(): array
    {
        return ['sections' => 'array', 'employee_ids' => 'array', 'is_draft' => 'boolean', 'issued_at' => 'datetime'];
    }

    public function issuer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'issued_by');
    }
}
