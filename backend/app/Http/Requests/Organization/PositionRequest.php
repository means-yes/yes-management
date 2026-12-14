<?php

namespace App\Http\Requests\Organization;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** เพิ่มและแก้ตำแหน่งงาน (Feature 2) · ชื่อห้ามซ้ำภายในบริษัทเดียวกัน */
class PositionRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'company_id' => ['required', 'integer', 'exists:companies,id'],
            'name' => [
                'required', 'string', 'max:255',
                Rule::unique('positions', 'name')
                    ->where('company_id', (int) $this->input('company_id'))
                    ->ignore($this->route('position')),
            ],
        ];
    }

    public function messages(): array
    {
        return [
            'company_id.required' => 'กรุณาเลือกบริษัท',
            'company_id.exists' => 'ไม่พบบริษัทที่เลือก',
            'name.required' => 'กรุณาระบุชื่อตำแหน่งงาน',
            'name.unique' => 'ชื่อตำแหน่งงานนี้มีอยู่แล้วในบริษัทเดียวกัน',
            'name.max' => 'ชื่อตำแหน่งงานยาวได้ไม่เกิน 255 ตัวอักษร',
        ];
    }
}
