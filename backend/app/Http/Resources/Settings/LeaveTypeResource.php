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
            'default_days' => $this->default_days,
            'cert_required_days' => $this->cert_required_days,
            'team_overlap_ok' => $this->team_overlap_ok,
            'probation_exempt' => $this->probation_exempt,
            'counts_holidays' => $this->counts_holidays,
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
