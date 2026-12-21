<?php

namespace App\Http\Resources\Settings;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** ประเภทลา (Feature 14) */
class LeaveTypeResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'name_en' => $this->name_en,
            // วันลาที่ได้รับค่าจ้างต่อปี
            'default_days' => $this->default_days,
            // วันลาสูงสุดต่อปีรวมไม่รับค่าจ้าง · null = ไม่จำกัด
            'max_days' => $this->max_days,
            'cert_required_days' => $this->cert_required_days,
            'team_overlap_ok' => $this->team_overlap_ok,
            'probation_exempt' => $this->probation_exempt,
            'counts_holidays' => $this->counts_holidays,
            // ประเภทสำหรับนักศึกษาฝึกงาน: Intern ยื่นได้เฉพาะประเภทนี้ พนักงานอื่นยื่นไม่ได้
            'intern_only' => (bool) $this->intern_only,
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
