<?php

namespace App\Http\Resources\Settings;

use App\Models\Company;
use App\Models\SystemSetting;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * กติกาของ 1 บริษัท · resource หลักคือ Company เพื่อให้บริษัทที่ยังไม่ตั้งค่าแสดงในหน้าจอได้ (configured = false)
 *
 * @mixin Company
 */
class SystemSettingResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        /** @var SystemSetting|null $setting */
        $setting = $this->systemSetting;
        $rules = [];
        foreach (SystemSetting::RULE_FIELDS as $field) {
            $value = $setting?->{$field};
            // เวลาเก็บเป็น HH:MM:SS ในฐานข้อมูล แต่หน้าจอและ validation ใช้ HH:MM
            $rules[$field] = is_string($value) ? substr($value, 0, 5) : $value;
        }

        return [
            'company_id' => $this->id,
            'company_label' => $this->label(),
            'configured' => $setting !== null,
            ...$rules,
            'updated_at' => $setting?->updated_at?->toIso8601String(),
        ];
    }
}
