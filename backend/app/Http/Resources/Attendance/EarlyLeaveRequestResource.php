<?php

namespace App\Http\Resources\Attendance;

use App\Models\ApprovalLog;
use App\Models\Attachment;
use App\Models\Attendance;
use App\Support\Approvals\ApprovalSteps;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** คำขอออกก่อนเวลา (Feature 4 · 16 ธ.ค. 2569) · ใช้ทั้งรายการของตนเองและฝั่งผู้อนุมัติ */
class EarlyLeaveRequestResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        // เวลาออกจริงของวันนั้น (ยื่นล่วงหน้าแล้วยังไม่ check out = null) ให้ผู้อนุมัติและพนักงานเทียบกับเวลาที่ขอ
        $attendance = Attendance::query()
            ->where('employee_id', $this->employee_id)
            ->whereDate('work_date', $this->work_date->format('Y-m-d'))
            ->first(['check_out', 'is_early_leave']);

        return [
            'id' => $this->id,
            'work_date' => $this->work_date->format('Y-m-d'),
            'leave_time' => substr((string) $this->leave_time, 0, 5),
            'reason' => $this->reason,
            // ผู้ยื่นเปิดไฟล์ที่ GET /me/attachments/{id} · ผู้อนุมัติเปิดที่ GET /approvals/early-leave/attachments/{id}
            'attachments' => $this->whenLoaded('attachments', fn () => $this->attachments
                ->map(fn (Attachment $a) => ['id' => $a->id, 'name' => $a->original_name])->all()),
            'status' => $this->status,
            'approval' => ApprovalSteps::present($this->resource, $request->user()),
            'can_edit' => $this->resource->canBeEdited(),
            'can_cancel' => $this->resource->canBeEdited(),
            'edited_at' => $this->edited_at?->toIso8601String(),
            'approver_id' => $this->approver_id,
            'approver_comment' => ApprovalLog::latestComment(ApprovalLog::TYPE_EARLY_LEAVE, $this->id),
            'actual_check_out' => $attendance?->check_out?->toIso8601String(),
            'actual_is_early_leave' => (bool) $attendance?->is_early_leave,
            'created_at' => $this->created_at?->toIso8601String(),
            'employee' => $this->whenLoaded('employee', fn () => [
                'id' => $this->employee->id,
                'is_own' => $this->employee->id === $request->user()?->employee_id,
                'employee_code' => $this->employee->employee_code,
                'name' => $this->employee->labelName(),
                'search_names' => $this->employee->searchNames(),
                'role' => $this->employee->user?->roleCode(),
                'team' => $this->employee->org?->team?->name,
                'company' => $this->employee->org?->company?->name,
            ]),
        ];
    }
}
