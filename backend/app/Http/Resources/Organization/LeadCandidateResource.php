<?php

namespace App\Http\Resources\Organization;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * พนักงานที่เลือกเป็น Lead ของทีมได้ (Feature 2)
 * full_name ใช้ชื่อจาก EMPLOYEE_PROFILE (Feature 3) และใช้อีเมลแทนถ้ายังไม่มี
 * role_code ส่งไปเพื่อให้หน้าจอเตือนได้ว่าผู้ที่เลือกยังไม่มี role Lead (เปลี่ยน role ที่หน้าบัญชีผู้ใช้ Feature 1)
 */
class LeadCandidateResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'company_id' => $this->org?->company_id,
            // หน้าองค์กรแสดงเฉพาะสมาชิกของทีมนั้นให้เลือก (ผู้ใช้สั่ง 23 ธ.ค. 2569 · test-plan TL7)
            'team_id' => $this->org?->team_id,
            'employee_code' => $this->employee_code,
            'full_name' => $this->labelName() ?: $this->employee_code,
            'email' => $this->user?->email,
            'role_code' => $this->user?->role?->code,
        ];
    }
}
