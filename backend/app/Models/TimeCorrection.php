<?php

namespace App\Models;

use App\Models\Concerns\HasApprovalSteps;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** ER: TIME_CORRECTION · Feature 4 ยื่นคำขอ ส่วนการอนุมัติตามลำดับขั้น (ApprovalSteps) อยู่ใน Feature 7 */
class TimeCorrection extends Model
{
    use HasApprovalSteps;

    public const PENDING = 'pending';

    /** ผู้อนุมัติขอเหตุผลเพิ่ม รอผู้ยื่นแก้เหตุผล (24 ธ.ค. 2569) */
    public const NEED_REASON = 'need_reason';

    public const APPROVED = 'approved';

    public const REJECTED = 'rejected';

    /** สถานะที่คำขอยังไม่จบ */
    public const OPEN_STATUSES = [self::PENDING, self::NEED_REASON];

    /** ชื่อย่อของขั้นอนุมัติที่รออยู่ (ApprovalSteps::keyOf): หัวหน้าทีม · HR / Admin · Super admin */
    public const STEP_LEAD = 'lead';

    public const STEP_HR = 'hr';

    public const STEP_SA = 'sa';

    protected $fillable = [
        'attendance_id', 'approver_id', 'new_check_in', 'new_check_out', 'reason', 'reason_edit_count', 'status',
        'approval_step', 'lead_approver_id', 'lead_approved_at', 'hr_approver_id', 'hr_approved_at', 'edited_at',
    ];

    protected function casts(): array
    {
        return [
            'new_check_in' => 'datetime',
            'new_check_out' => 'datetime',
            'reason_edit_count' => 'integer',
            'lead_approved_at' => 'datetime',
            'hr_approved_at' => 'datetime',
            'edited_at' => 'datetime',
        ];
    }

    /** ผู้ยื่นแก้เวลา เหตุผล และรูปเองได้ก่อนอนุมัติขั้นแรก (25 ธ.ค. 2569) · หน้าจอใช้ค่าเดียวกันนี้ (can_edit) */
    public function canBeEdited(): bool
    {
        return $this->status === self::PENDING && ! $this->hasPassedStep();
    }

    /**
     * ผู้ยื่นถอนคำขอได้เฉพาะก่อนมีผู้พิจารณา · การถอนลบแถวทิ้ง จึงต้องไม่มีประวัติใน APPROVAL_LOG ที่ต้องเก็บ
     * หน้าจอใช้ค่าเดียวกันนี้ (can_cancel) ตัดสินการแสดงปุ่ม
     */
    public function canBeWithdrawn(): bool
    {
        return $this->status === self::PENDING && ! ApprovalLog::for(ApprovalLog::TYPE_TIME_CORRECTION, $this->id)->exists();
    }

    public function leadApprover(): BelongsTo
    {
        return $this->belongsTo(User::class, 'lead_approver_id');
    }

    public function hrApprover(): BelongsTo
    {
        return $this->belongsTo(User::class, 'hr_approver_id');
    }

    public function attendance(): BelongsTo
    {
        return $this->belongsTo(Attendance::class);
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approver_id');
    }

    /** รูปหลักฐานประกอบคำขอ (บังคับแนบตั้งแต่ 24 ธ.ค. 2569 · คำขอเดิมอาจไม่มีรูป) */
    public function attachments(): HasMany
    {
        return $this->hasMany(Attachment::class);
    }
}
