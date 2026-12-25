<?php

namespace App\Http\Resources\Employees;

use App\Models\ApprovalLog;
use App\Support\Approvals\ApprovalSteps;
use App\Support\Employees\EmployeeOptions;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** คำขอลาออก (Feature 3 · 18 ธ.ค. 2569) · ใช้ทั้งผลการยื่นและรายการของผู้อนุมัติ */
class ResignationRequestResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'end_date' => $this->end_date->format('Y-m-d'),
            'end_reason' => $this->end_reason,
            'end_reason_label' => EmployeeOptions::label(EmployeeOptions::END_REASONS, $this->end_reason),
            'note' => $this->note,
            'status' => $this->status,
            'approval' => ApprovalSteps::present($this->resource, $request->user()),
            'completed_at' => $this->completed_at?->toIso8601String(),
            'approver_id' => $this->approver_id,
            'approver_comment' => ApprovalLog::latestComment(ApprovalLog::TYPE_RESIGNATION, $this->id),
            'requested_by' => $this->whenLoaded('requester', fn () => $this->requester ? [
                'id' => $this->requester->id,
                'employee_id' => $this->requester->employee_id,
                'name' => $this->requester->employee?->labelName() ?? $this->requester->email,
            ] : null),
            'created_at' => $this->created_at?->toIso8601String(),
            'employee' => $this->whenLoaded('employee', fn () => [
                'id' => $this->employee->id,
                'employee_code' => $this->employee->employee_code,
                'name' => $this->employee->labelName(),
                'search_names' => $this->employee->searchNames(),
                'role' => $this->employee->user?->roleCode(),
                'team' => $this->employee->org?->team?->name,
                'company' => $this->employee->org?->company?->name,
                'company_id' => $this->employee->org?->company_id,
            ]),
        ];
    }
}
