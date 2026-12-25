<?php

namespace App\Http\Resources\Probation;

use App\Models\Probation;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * รายการทดลองงาน (Feature 8) · ไม่มีข้อมูลส่วนบุคคลนอกจากชื่อ เพราะใช้ในหน้ารายการ
 *
 * @mixin Probation
 */
class ProbationResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $employee = $this->employee;
        $today = now()->startOfDay();

        return [
            'id' => $this->id,
            'employee' => [
                'id' => $employee->id,
                'employee_code' => $employee->employee_code,
                'name' => $employee->labelName(),
                // ช่องค้นหาหน้าทดลองงาน (กรองที่หน้าจอ) ค้นได้ทั้งชื่อไทยและอังกฤษ (test-plan NS2)
                'search_names' => $employee->searchNames(),
                'nationality_type' => $employee->profile?->nationality_type,
                'company_id' => $employee->org?->company_id,
                'company' => $employee->org?->company?->label(),
                'team' => $employee->org?->team?->name,
                'position' => $employee->org?->position?->name,
                // ทรัพย์สินที่ต้องรับคืนเมื่อไม่ผ่านทดลองงาน
                'held_assets' => $employee->heldAssetList(),
            ],
            'period_id' => $this->period_id,
            'stage' => $this->stage,
            'status' => $this->status,
            'days' => $this->days,
            'start_date' => $this->start_date->format('Y-m-d'),
            'end_date' => $this->end_date->format('Y-m-d'),
            'alert_date' => $this->alert_date->format('Y-m-d'),
            'alert_days' => (int) $this->alert_date->diffInDays($this->end_date, true),
            // จำนวนวันจนครบกำหนด ติดลบ = เลยกำหนดแล้วยังไม่บันทึกผล
            'days_remaining' => (int) $today->diffInDays($this->end_date, false),
            'result' => $this->result,
            'alerted_at' => $this->alerted_at?->toIso8601String(),
            // วันที่บันทึกผล = เวลาแก้ไขล่าสุดของรอบที่ปิดแล้ว (ผู้บันทึกดูได้ที่ AUDIT_LOG)
            'decided_at' => $this->status === Probation::STATUS_IN ? null : $this->updated_at?->toIso8601String(),
        ];
    }
}
