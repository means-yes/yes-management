<?php

namespace App\Http\Resources;

use App\Models\UserAvatar;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** ข้อมูลผู้ใช้ที่เข้าสู่ระบบอยู่ ใช้ให้ React ตัดสินใจเมนูและตัวสลับมุมมอง (การตรวจสิทธิ์จริงอยู่ที่ Backend) */
class AuthUserResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'email' => $this->email,
            'avatar_url' => UserAvatar::urlFor($this->id),
            'role' => [
                'code' => $this->role?->code,
                'name' => $this->role?->name,
            ],
            'employee' => [
                'id' => $this->employee?->id,
                'employee_code' => $this->employee?->employee_code,
            ],
            'company' => [
                'id' => $this->employee?->org?->company?->id,
                'name' => $this->employee?->org?->company?->name,
            ],
            'email_verified_at' => $this->email_verified_at?->toIso8601String(),
        ];
    }
}
