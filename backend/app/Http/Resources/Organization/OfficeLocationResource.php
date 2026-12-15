<?php

namespace App\Http\Resources\Organization;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** จุด check in (Feature 2) */
class OfficeLocationResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'company_id' => $this->company_id,
            'company_label' => $this->companyLabel(),
            'name' => $this->name,
            'wifi_name' => $this->wifi_name,
            'wifi_ip' => $this->wifi_ip,
            'require_ip' => (bool) $this->require_ip,
            'latitude' => $this->latitude,
            'longitude' => $this->longitude,
            'require_gps' => (bool) $this->require_gps,
            'radius_m' => $this->radius_m,
            'employees_count' => (int) ($this->employee_orgs_count ?? $this->employeeOrgs()->count()),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
