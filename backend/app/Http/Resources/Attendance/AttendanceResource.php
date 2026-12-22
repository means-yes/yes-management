<?php

namespace App\Http\Resources\Attendance;

use App\Models\Attendance;
use App\Models\EarlyLeaveRequest;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Attendance */
class AttendanceResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        // ค้นคำขอที่อนุมัติเฉพาะแถวที่ออกก่อนเวลา (มีไม่มาก) จึงไม่ต้อง query ทุกแถว
        $approved = $this->is_early_leave && $this->work_date !== null
            ? EarlyLeaveRequest::approvedFor($this->employee_id, $this->work_date->format('Y-m-d'))
            : null;

        return [
            'id' => $this->id,
            'employee' => $this->whenLoaded('employee', fn () => [
                'id' => $this->employee->id,
                'employee_code' => $this->employee->employee_code,
                'name' => $this->employee->displayName(),
                'team' => $this->employee->org?->team?->name,
                // ใช้แสดงคำว่า "นักศึกษาฝึกงาน" กำกับชื่อในหน้าลงเวลาพนักงาน (ผู้ใช้สั่ง 22 ธ.ค. 2569)
                'is_intern' => $this->employee->hasInternLabel(),
            ]),
            'work_date' => $this->work_date?->format('Y-m-d'),
            'check_in' => $this->check_in?->toIso8601String(),
            'check_out' => $this->check_out?->toIso8601String(),
            // ออกก่อนเวลาเลิกงานของบริษัท (บันทึกตอน check out · 16 ธ.ค. 2569) ไม่มีผลต่อสถานะสายหรือขาด
            'is_early_leave' => (bool) $this->is_early_leave,
            // มีคำขอออกก่อนเวลาของวันนั้นที่อนุมัติแล้ว · เหตุผลใช้ของตอน check out ก่อน ไม่มีจึงใช้เหตุผลในคำขอ
            'early_leave_approved' => $approved !== null,
            'early_leave_reason' => $this->early_leave_reason ?? $approved?->reason,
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
