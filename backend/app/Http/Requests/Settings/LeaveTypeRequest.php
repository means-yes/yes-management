<?php

namespace App\Http\Requests\Settings;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** เพิ่มและแก้ประเภทลา (Feature 14) · ชื่อห้ามซ้ำ เพราะประเภทลาใช้ร่วมกันทุกบริษัท */
class LeaveTypeRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:100', Rule::unique('leave_types', 'name')->ignore($this->route('leave_type'))],
            'default_days' => ['required', 'numeric', 'between:0,365', 'multiple_of:0.5'],
            'cert_required_days' => ['nullable', 'integer', 'between:1,365'],
            'team_overlap_ok' => ['required', 'boolean'],
            'probation_exempt' => ['required', 'boolean'],
            'counts_holidays' => ['required', 'boolean'],
        ];
    }

    public function messages(): array
    {
        return [
            'name.required' => 'กรุณาระบุชื่อประเภทลา',
            'name.unique' => 'ชื่อประเภทลานี้มีอยู่แล้ว',
            'name.max' => 'ชื่อประเภทลายาวได้ไม่เกิน 100 ตัวอักษร',
            'default_days.*' => 'กรุณาระบุโควตาต่อปีระหว่าง 0 ถึง 365 วัน ทีละครึ่งวัน',
            'cert_required_days.*' => 'กรุณาระบุจำนวนวันเป็นจำนวนเต็มระหว่าง 1 ถึง 365 หรือเว้นว่างหากไม่ต้องแนบใบรับรองแพทย์',
            '*.required' => 'กรุณาระบุค่านี้',
            '*.boolean' => 'กรุณาเลือก ใช่ หรือ ไม่ใช่',
        ];
    }
}
