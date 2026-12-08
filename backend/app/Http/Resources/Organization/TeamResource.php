<?php

namespace App\Http\Resources\Organization;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * ทีมและ Lead (Feature 2)
 * lead_name แสดงเป็น "รหัสพนักงาน อีเมล" จนกว่า Feature 3 จะมี EMPLOYEE_PROFILE (เหมือนหน้าบัญชีผู้ใช้)
 */
class TeamResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $lead = $this->lead;

        return [
            'id' => $this->id,
            'company_id' => $this->company_id,
            'company_label' => $this->companyLabel(),
            'name' => $this->name,
            'lead_employee_id' => $this->lead_employee_id,
            'lead_name' => $lead ? trim($lead->employee_code.' '.($lead->user?->email ?? '')) : null,
            'members_count' => (int) ($this->members_count ?? $this->members()->count()),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
