<?php

namespace App\Models;

use App\Models\Concerns\HasApprovalSteps;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * ER: LEAVE_REQUEST (Feature 5) · ยื่นแล้วส่งไปอนุมัติที่ Feature 7 (ผู้อนุมัติและลำดับขั้นตาม APPROVAL_FLOW · approval_step ไม่เป็น NULL เฉพาะใบลาของ Intern)
 * period: full (1 วันขึ้นไป) / am (เข้างาน–half_day_split) / pm (half_day_split–เลิกงาน) / hourly (start_time–end_time ทีละชั่วโมง) · status: pending / need_reason / approved / rejected
 */
class LeaveRequest extends Model
{
    use HasApprovalSteps;

    public const PENDING = 'pending';

    public const NEED_REASON = 'need_reason';

    public const APPROVED = 'approved';

    public const REJECTED = 'rejected';

    /** พนักงานยกเลิกเอง หรือระบบยกเลิกเมื่อยื่นเต็มวันแทนใบครึ่งวัน (er-diagram.md A3 · ตกลง 10 ธ.ค. 2569) */
    public const CANCELLED = 'cancelled';

    public const STATUSES = [self::PENDING, self::NEED_REASON, self::APPROVED, self::REJECTED, self::CANCELLED];

    /** สถานะที่พนักงานยกเลิกเองได้ (ใบที่อนุมัติแล้วยกเลิกได้เฉพาะผ่านการยื่นเต็มวันแทน) */
    public const CANCELLABLE_STATUSES = [self::PENDING, self::NEED_REASON];

    /** สถานะของใบครึ่งวันที่ยื่นเต็มวันแทนได้ */
    public const REPLACEABLE_STATUSES = [self::PENDING, self::NEED_REASON, self::APPROVED];

    /** สถานะที่ยังกันโควตาและนับเป็นการลาซ้อน */
    public const ACTIVE_STATUSES = [self::PENDING, self::NEED_REASON, self::APPROVED];

    public const PERIODS = ['full', 'am', 'pm', 'hourly'];

    /** ช่วงเวลาที่ลาไม่ถึงวัน (อยู่ในวันเดียว) */
    public const PARTIAL_PERIODS = ['am', 'pm', 'hourly'];

    /**
     * แก้เหตุผลได้สูงสุด 1 ครั้ง ตาม er-diagram.md LEAVE_REQUEST.reason_edit_count
     * ย้ายไปอ่านจาก SYSTEM_SETTING.reason_edit_limit เมื่อทีมรับข้อเสนอ จ.1 ข้อ A5
     */
    public const REASON_EDIT_LIMIT = 1;

    /** ชื่อย่อของขั้นอนุมัติใบลา Intern (21 ธ.ค. 2569) · คำนวณที่ ApprovalSteps::keyOf และเป็น sa ได้เมื่อขั้นนั้นมีเฉพาะ Super admin */
    public const STEP_LEAD = 'lead';

    public const STEP_HR = 'hr';

    protected $fillable = [
        'employee_id', 'leave_type_id', 'approver_id', 'start_date', 'end_date', 'period', 'start_time', 'end_time', 'hours', 'days', 'paid_days', 'unpaid_days',
        'original_period', 'period_change_reason', 'reason', 'reason_edit_count', 'status',
        'approval_step', 'lead_approver_id', 'lead_approved_at', 'edited_at',
    ];

    protected function casts(): array
    {
        return [
            'start_date' => 'date:Y-m-d',
            'end_date' => 'date:Y-m-d',
            'days' => 'float',
            'paid_days' => 'float',
            'unpaid_days' => 'float',
            'hours' => 'float',
            'reason_edit_count' => 'integer',
            'lead_approved_at' => 'datetime',
            'edited_at' => 'datetime',
        ];
    }

    /** ผู้ยื่นแก้เหตุผลและไฟล์แนบเองได้ก่อนอนุมัติขั้นแรก (25 ธ.ค. 2569) · หน้าจอใช้ค่าเดียวกันนี้ (can_edit) */
    public function canBeEdited(): bool
    {
        return $this->status === self::PENDING && ! $this->hasPassedStep();
    }

    /** ประเภทลาที่ใช้ใบรับรองแพทย์: ลาป่วย หรือประเภทที่กำหนดจำนวนวันต้องแนบใบรับรอง */
    public function usesMedicalCertificate(): bool
    {
        return preg_match('/ป่วย|sick/iu', (string) $this->leaveType?->name) === 1 || (int) $this->leaveType?->cert_required_days > 0;
    }

    /**
     * แนบไฟล์ภายหลังได้เมื่อยังไม่มีไฟล์ (25 ธ.ค. 2569) · หน้าจอใช้ค่าเดียวกันนี้ (can_attach)
     * ก่อนอนุมัติขั้นแรกแนบได้ทุกประเภท · หลังจากนั้นเฉพาะประเภทที่ใช้ใบรับรองแพทย์ (test-plan MC1–MC3)
     */
    public function canAttachFile(): bool
    {
        if (! in_array($this->status, self::ACTIVE_STATUSES, true) || $this->attachments->isNotEmpty()) {
            return false;
        }

        return ($this->status !== self::APPROVED && ! $this->hasPassedStep()) || $this->usesMedicalCertificate();
    }

    /** ผู้อนุมัติขั้น Lead ของใบลา Intern */
    public function leadApprover(): BelongsTo
    {
        return $this->belongsTo(User::class, 'lead_approver_id');
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function leaveType(): BelongsTo
    {
        return $this->belongsTo(LeaveType::class);
    }

    public function attachments(): HasMany
    {
        return $this->hasMany(Attachment::class);
    }
}
