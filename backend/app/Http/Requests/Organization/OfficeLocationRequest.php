<?php

namespace App\Http\Requests\Organization;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * เพิ่มและแก้จุด check in (Feature 2)
 * radius_m ไม่บังคับตอนเพิ่ม ถ้าไม่ส่งมาใช้ค่าเริ่มต้นของคอลัมน์ในฐานข้อมูล (ER: DEFAULT 100) เพื่อไม่ hard-code ค่าในโค้ด
 * ขอบเขต 10–5,000 เมตรเป็นการกันค่าที่พิมพ์ผิด ไม่ใช่ค่ากติกา และตรงกับที่หน้าจอตรวจ
 */
class OfficeLocationRequest extends FormRequest
{
    public function rules(): array
    {
        $isCreate = $this->isMethod('post');

        return [
            'company_id' => ['required', 'integer', 'exists:companies,id'],
            'name' => [
                'required', 'string', 'max:255',
                Rule::unique('office_locations', 'name')
                    ->where('company_id', (int) $this->input('company_id'))
                    ->ignore($this->route('office_location')),
            ],
            'wifi_name' => ['nullable', 'string', 'max:255'],
            'wifi_ip' => ['required', 'ip'],
            'latitude' => ['required', 'numeric', 'between:-90,90'],
            'longitude' => ['required', 'numeric', 'between:-180,180'],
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
            'wifi_ip.required' => 'กรุณาระบุ IP สาธารณะของ Wi-Fi บริษัท',
            'wifi_ip.ip' => 'รูปแบบ IP Address ไม่ถูกต้อง (เช่น 203.0.113.10)',
            'latitude.*' => 'กรุณาระบุค่า Latitude ให้ถูกต้อง (-90 ถึง 90)',
            'longitude.*' => 'กรุณาระบุค่า Longitude ให้ถูกต้อง (-180 ถึง 180)',
            'radius_m.*' => 'กรุณาระบุรัศมีเป็นจำนวนเต็มระหว่าง 10 ถึง 5,000 เมตร',
            '*.max' => 'ข้อความยาวเกินกำหนด',
        ];
    }
}
