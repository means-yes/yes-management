<?php

namespace App\Http\Requests\Organization;

use App\Models\OfficeLocation;
use App\Support\Attendance\WifiAddressMatcher;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * เพิ่มและแก้จุด check in (Feature 2)
 * radius_m ไม่บังคับตอนเพิ่ม ถ้าไม่ส่งมาใช้ค่าเริ่มต้นของคอลัมน์ในฐานข้อมูล (ER: DEFAULT 100) เพื่อไม่ hard-code ค่าในโค้ด
 * ขอบเขต 10–5,000 เมตรเป็นการกันค่าที่พิมพ์ผิด ไม่ใช่ค่ากติกา และตรงกับที่หน้าจอตรวจ
 */
class OfficeLocationRequest extends FormRequest
{
    /** wifi_ip ที่เป็นชื่อโดเมนเก็บเป็นตัวพิมพ์เล็กไม่มีจุดท้าย เพื่อให้คีย์ cache ของ DNS ตรงกันเสมอ */
    protected function prepareForValidation(): void
    {
        $value = $this->input('wifi_ip');
        if (is_string($value)) {
            $value = trim($value);
            $this->merge([
                'wifi_ip' => $value === '' ? null
                    : (filter_var($value, FILTER_VALIDATE_IP) !== false ? $value : WifiAddressMatcher::normalizeHost($value)),
            ]);
        }
    }

    public function rules(): array
    {
        $isCreate = $this->isMethod('post');
        // สวิตช์ตรวจ IP / GPS รายจุด (15 ธ.ค. 2569) · ไม่ส่งมาใช้ค่าเดิมของจุด หรือค่าเริ่มต้นของคอลัมน์ (true) ตอนเพิ่ม
        $existing = $isCreate ? null : OfficeLocation::find($this->route('office_location'));
        $requireIp = $this->has('require_ip') ? $this->boolean('require_ip') : ($existing->require_ip ?? true);
        $requireGps = $this->has('require_gps') ? $this->boolean('require_gps') : ($existing->require_gps ?? true);

        return [
            'company_id' => ['required', 'integer', 'exists:companies,id'],
            'name' => [
                'required', 'string', 'max:255',
                Rule::unique('office_locations', 'name')
                    ->where('company_id', (int) $this->input('company_id'))
                    ->ignore($this->route('office_location')),
            ],
            'wifi_name' => ['nullable', 'string', 'max:255'],
            'require_ip' => ['sometimes', 'boolean'],
            'require_gps' => ['sometimes', 'boolean'],
            // IP หรือชื่อโดเมน (22 ธ.ค. 2569) · ยาวไม่เกิน 45 ตัวอักษรตามขนาดคอลัมน์ office_locations.wifi_ip
            'wifi_ip' => [
                $requireIp ? 'required' : 'nullable', 'string', 'max:45',
                function (string $attribute, mixed $value, \Closure $fail) {
                    if (is_string($value) && ! WifiAddressMatcher::isValidAddress($value)) {
                        $fail('รูปแบบ IP หรือชื่อโดเมนไม่ถูกต้อง (เช่น 203.0.113.10 หรือ office.example.com)');
                    }
                },
            ],
            'latitude' => [$requireGps ? 'required' : 'nullable', 'numeric', 'between:-90,90'],
            'longitude' => [$requireGps ? 'required' : 'nullable', 'numeric', 'between:-180,180'],
            'radius_m' => [$isCreate ? 'sometimes' : 'required', 'integer', 'between:10,5000'],
        ];
    }

    public function messages(): array
    {
        return [
            'company_id.required' => 'กรุณาเลือกบริษัท / สาขา',
            'company_id.exists' => 'ไม่พบบริษัทที่เลือก',
            'name.required' => 'กรุณาระบุชื่อจุด Check-in',
            'name.unique' => 'ชื่อจุด Check-in นี้มีอยู่แล้วในบริษัทเดียวกัน',
            'require_ip.boolean' => 'ค่าการตรวจ IP ต้องเป็นเปิดหรือปิด',
            'require_gps.boolean' => 'ค่าการตรวจ GPS ต้องเป็นเปิดหรือปิด',
            'wifi_ip.required' => 'กรุณาระบุ IP สาธารณะหรือชื่อโดเมนของ Wi-Fi บริษัท (หรือปิดการตรวจ IP ของจุดนี้)',
            'wifi_ip.string' => 'รูปแบบ IP หรือชื่อโดเมนไม่ถูกต้อง (เช่น 203.0.113.10 หรือ office.example.com)',
            'wifi_ip.max' => 'IP หรือชื่อโดเมนยาวได้ไม่เกิน 45 ตัวอักษร',
            'latitude.*' => 'กรุณาระบุค่า Latitude ให้ถูกต้อง (-90 ถึง 90)',
            'longitude.*' => 'กรุณาระบุค่า Longitude ให้ถูกต้อง (-180 ถึง 180)',
            'radius_m.*' => 'กรุณาระบุรัศมีเป็นจำนวนเต็มระหว่าง 10 ถึง 5,000 เมตร',
            '*.max' => 'ข้อความยาวเกินกำหนด',
        ];
    }
}
