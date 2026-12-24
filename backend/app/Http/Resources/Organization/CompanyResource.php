<?php

namespace App\Http\Resources\Organization;

use App\Support\Mail\EmailTheme;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** บริษัท / branch (Feature 2) · employees_count ใช้บอกหน้าจอว่าลบได้หรือไม่ */
class CompanyResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'branch' => $this->branch,
            'label' => $this->label(),
            'address' => $this->address,
            'phone' => $this->phone,
            'email' => $this->email,
            'email_primary_color' => $this->email_primary_color,
            ...$this->resource->only(EmailTheme::fields()),
            'logo_url' => $this->logo?->url(),
            'employees_count' => (int) ($this->employee_orgs_count ?? $this->employeeOrgs()->count()),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
