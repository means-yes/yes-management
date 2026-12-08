<?php

namespace App\Http\Resources\Organization;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * พนักงานที่เลือกเป็น Lead ของทีมได้ (Feature 2)
 * full_name ยังใช้อีเมลแทนจนกว่า Feature 3 จะมี EMPLOYEE_PROFILE
 * role_code ส่งไปเพื่อให้หน้าจอเตือนได้ว่าผู้ที่เลือกยังไม่มี role Lead (เปลี่ยน role ที่หน้าบัญชีผู้ใช้ Feature 1)
 */
class LeadCandidateResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'company_id' => $this->org?->company_id,
            'employee_code' => $this->employee_code,
            'full_name' => $this->user?->email ?? $this->employee_code,
            'email' => $this->user?->email,
            'role_code' => $this->user?->role?->code,
        ];
    }
}
