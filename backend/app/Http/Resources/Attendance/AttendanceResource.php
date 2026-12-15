<?php

namespace App\Http\Resources\Attendance;

use App\Models\Attendance;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Attendance */
class AttendanceResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'employee' => $this->whenLoaded('employee', fn () => [
                'id' => $this->employee->id,
                'employee_code' => $this->employee->employee_code,
                'name' => $this->employee->displayName(),
                'team' => $this->employee->org?->team?->name,
            ]),
            'work_date' => $this->work_date?->format('Y-m-d'),
            'check_in' => $this->check_in?->toIso8601String(),
            'check_out' => $this->check_out?->toIso8601String(),
            // ออกก่อนเวลาเลิกงานของบริษัท (15 ธ.ค. 2569) · มีเหตุผล = ออกก่อนเวลา ไม่มีผลต่อสถานะสายหรือขาด
            'is_early_leave' => $this->early_leave_reason !== null,
            'early_leave_reason' => $this->early_leave_reason,
            'status' => $this->status,
            'is_exempt' => $this->isExempt(),
            'exception_note' => $this->exception_note,
            'location' => $this->whenLoaded('location', fn () => $this->location ? [
                'id' => $this->location->id,
                'name' => $this->location->name,
                'wifi_name' => $this->location->wifi_name,
            ] : null),
            'ip_address' => $this->ip_address,
            'corrections' => TimeCorrectionResource::collection($this->whenLoaded('corrections')),
        ];
    }
}
