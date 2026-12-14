<?php

namespace App\Http\Resources\Holidays;

use App\Models\HolidayCalendar;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * ปฏิทินวันหยุด (Feature 9) · holidays ส่งเมื่อโหลดมาเท่านั้น (หน้ารายละเอียด)
 *
 * @mixin HolidayCalendar
 */
class HolidayCalendarResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'company_id' => $this->company_id,
            'company_label' => $this->companyLabel(),
            'name' => $this->name,
            'year' => $this->year,
            'status' => $this->status,
            'holidays_count' => (int) ($this->holidays_count ?? $this->holidays()->count()),
            'employees_count' => (int) ($this->employments_count ?? $this->employments()->count()),
            'holidays' => $this->whenLoaded('holidays', fn () => $this->holidays->map(fn ($h) => [
                'id' => $h->id,
                'holiday_date' => $h->holiday_date->format('Y-m-d'),
                'name' => $h->name,
                'type' => $h->type,
                'source' => $h->source,
            ])->values()),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
