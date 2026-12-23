<?php

namespace App\Http\Resources\Attendance;

use App\Models\ApprovalLog;
use App\Models\Attachment;
use App\Models\TimeCorrection;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin TimeCorrection */
class TimeCorrectionResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'attendance_id' => $this->attendance_id,
            'work_date' => $this->whenLoaded('attendance', fn () => $this->attendance->work_date?->format('Y-m-d')),
            // เวลาเดิมอ่านจาก ATTENDANCE ปัจจุบัน (old_check_in ยังเป็นข้อเสนอ er-diagram.md จ.1 ข้อ A2)
            'current_check_in' => $this->whenLoaded('attendance', fn () => $this->attendance->check_in?->toIso8601String()),
            'current_check_out' => $this->whenLoaded('attendance', fn () => $this->attendance->check_out?->toIso8601String()),
            'new_check_in' => $this->new_check_in?->toIso8601String(),
            'new_check_out' => $this->new_check_out?->toIso8601String(),
            'reason' => $this->reason,
            // ผู้ยื่นเห็นเฉพาะชื่อไฟล์ เนื้อไฟล์เปิดได้เฉพาะผู้อนุมัติ (GET /approvals/attachments/{id})
            'attachments' => $this->whenLoaded('attachments', fn () => $this->attachments
                ->map(fn (Attachment $a) => ['id' => $a->id, 'name' => $a->original_name])->all()),
            'status' => $this->status,
            'approver_id' => $this->approver_id,
            // เหตุผลที่ผู้อนุมัติปฏิเสธ (Feature 7 · APPROVAL_LOG)
            'approver_comment' => ApprovalLog::latestComment(ApprovalLog::TYPE_TIME_CORRECTION, $this->id),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
